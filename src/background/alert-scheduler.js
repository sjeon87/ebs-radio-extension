import {
  ALARM_NAMES,
  CHANNELS,
  DEFAULT_ALERT_SETTINGS,
  STORAGE_KEYS,
} from '../shared/constants.js';
import {
  alarmsClear,
  alarmsCreate,
  alarmsGetAll,
  getExtensionUrl,
  isChromiumOffscreenSupported,
  notificationsCreate,
  storageLocalGet,
  storageLocalSet,
} from '../shared/browser-api.js';
import {
  computeUpcomingTriggers,
  pruneFiredAlerts,
  resolveAlertEndTime,
  shouldAutoSwitch,
  sortAlertRules,
} from '../shared/alerts.js';
import { formatDisplayTime, getBroadcastDateKey } from '../shared/time-utils.js';

const MAX_PROGRAM_ALARMS = 100;
const MAX_NOTIFICATION_MAP_ENTRIES = 30;

export async function getAlertStorageState() {
  const stored = await storageLocalGet({
    [STORAGE_KEYS.alerts]: [],
    [STORAGE_KEYS.alertSettings]: DEFAULT_ALERT_SETTINGS,
    [STORAGE_KEYS.firedAlerts]: {},
    [STORAGE_KEYS.scheduledAlertPayloads]: {},
    [STORAGE_KEYS.notificationChannelMap]: {},
  });

  return {
    alerts: Array.isArray(stored[STORAGE_KEYS.alerts])
      ? sortAlertRules(stored[STORAGE_KEYS.alerts])
      : [],
    alertSettings: {
      ...DEFAULT_ALERT_SETTINGS,
      ...(stored[STORAGE_KEYS.alertSettings] || {}),
    },
    firedAlerts: stored[STORAGE_KEYS.firedAlerts] || {},
    scheduledAlertPayloads: stored[STORAGE_KEYS.scheduledAlertPayloads] || {},
    notificationChannelMap: stored[STORAGE_KEYS.notificationChannelMap] || {},
  };
}

export async function syncProgramAlarms({ getScheduleFn, nowMs = Date.now() }) {
  const { alerts, alertSettings, firedAlerts } = await getAlertStorageState();
  const broadcastDateKey = getBroadcastDateKey(nowMs);
  const prunedFired = pruneFiredAlerts(firedAlerts, broadcastDateKey);

  // Remove old program alert alarms before registering fresh ones
  const existingAlarms = await alarmsGetAll();
  await Promise.all(
    existingAlarms
      .filter((a) => a.name.startsWith(ALARM_NAMES.PROGRAM_ALERT_PREFIX))
      .map((a) => alarmsClear(a.name)),
  );

  const activeChannels = new Set(
    alerts
      .filter((r) => r && r.enabled !== false && (r.notify || r.autoSwitch))
      .map((r) => r.channelId),
  );

  if (activeChannels.size === 0) {
    await storageLocalSet({
      [STORAGE_KEYS.firedAlerts]: prunedFired,
      [STORAGE_KEYS.scheduledAlertPayloads]: {},
    });
    return [];
  }

  const schedulesByChannel = {};
  await Promise.all(
    Array.from(activeChannels).map(async (channelId) => {
      try {
        const result = await getScheduleFn(channelId);
        schedulesByChannel[channelId] = result?.items || [];
      } catch {
        schedulesByChannel[channelId] = [];
      }
    }),
  );

  let alertsChanged = false;
  const nextAlerts = alerts.map((rule) => {
    if (!rule || !rule.startTime || rule.endTime) return rule;
    const resolvedEnd = resolveAlertEndTime(rule, schedulesByChannel);
    if (!resolvedEnd) return rule;
    alertsChanged = true;
    return { ...rule, endTime: resolvedEnd };
  });

  const triggers = computeUpcomingTriggers({
    rules: nextAlerts,
    schedulesByChannel,
    broadcastDateKey,
    leadMinutes: alertSettings.leadMinutes,
    firedAlerts: prunedFired,
    nowMs,
  }).slice(0, MAX_PROGRAM_ALARMS);

  const payloadMap = {};
  for (const trigger of triggers) {
    payloadMap[trigger.alarmName] = {
      firedKey: trigger.firedKey,
      startEpochMs: trigger.startEpochMs,
      leadMinutes: trigger.leadMinutes,
      rule: trigger.rule,
      slot: trigger.slot,
    };
    await alarmsCreate(trigger.alarmName, { when: trigger.when });
  }

  const storagePatch = {
    [STORAGE_KEYS.firedAlerts]: prunedFired,
    [STORAGE_KEYS.scheduledAlertPayloads]: payloadMap,
  };
  if (alertsChanged) {
    storagePatch[STORAGE_KEYS.alerts] = nextAlerts;
  }
  await storageLocalSet(storagePatch);

  return triggers;
}

async function saveNotificationChannelMapping(notificationId, channelId) {
  if (!notificationId || !channelId) return;
  const stored = await storageLocalGet({ [STORAGE_KEYS.notificationChannelMap]: {} });
  const map = { ...(stored[STORAGE_KEYS.notificationChannelMap] || {}) };
  map[notificationId] = { channelId, createdAt: Date.now() };

  const entries = Object.entries(map).sort((a, b) => (b[1]?.createdAt || 0) - (a[1]?.createdAt || 0));
  const trimmed = Object.fromEntries(entries.slice(0, MAX_NOTIFICATION_MAP_ENTRIES));
  await storageLocalSet({ [STORAGE_KEYS.notificationChannelMap]: trimmed });
}

export async function handleProgramAlertAlarm(alarmName, { getLiveStateFn, playChannelFn }) {
  const state = await getAlertStorageState();
  const payload = state.scheduledAlertPayloads[alarmName];
  if (!payload) return null;

  const nextPayloads = { ...state.scheduledAlertPayloads };
  delete nextPayloads[alarmName];

  if (state.firedAlerts[payload.firedKey]) {
    await storageLocalSet({ [STORAGE_KEYS.scheduledAlertPayloads]: nextPayloads });
    return null;
  }

  const broadcastDateKey = getBroadcastDateKey(Date.now());
  const nextFired = pruneFiredAlerts(
    { ...state.firedAlerts, [payload.firedKey]: Date.now() },
    broadcastDateKey,
  );

  await storageLocalSet({
    [STORAGE_KEYS.firedAlerts]: nextFired,
    [STORAGE_KEYS.scheduledAlertPayloads]: nextPayloads,
  });

  const latestRule = state.alerts.find((r) => r.id === payload.rule?.id);
  if (!latestRule || latestRule.enabled === false) {
    return null;
  }

  const liveState = await getLiveStateFn();
  const isPlaying =
    liveState.status === 'playing' ||
    liveState.status === 'loading' ||
    liveState.status === 'reconnecting';

  const willAutoSwitch = shouldAutoSwitch({
    rule: latestRule,
    alertSettings: state.alertSettings,
    isPlaying,
    currentChannelId: liveState.channelId,
  });

  let switchError = null;
  if (willAutoSwitch) {
    try {
      const resultState = await playChannelFn(latestRule.channelId, { reason: 'auto_switch' });
      if (resultState?.status === 'error') {
        switchError = resultState.errorMessage || '자동 전환 재생 실패';
      }
    } catch (error) {
      switchError = error?.message || '자동 전환 실패';
    }
  }

  if (latestRule.notify) {
    const channel = CHANNELS[latestRule.channelId] || CHANNELS.radio;
    const timeLabel = formatDisplayTime(payload.slot?.start || latestRule.startTime || '');
    const leadMin = payload.leadMinutes ?? state.alertSettings.leadMinutes ?? 0;
    const leadText = leadMin > 0 ? `${leadMin}분 후 시작 (${timeLabel})` : `지금 방송 시작 (${timeLabel})`;
    const switchBadge = willAutoSwitch
      ? switchError
        ? ' · 자동 전환 차단됨(클릭하여 재생)'
        : ' · 자동 전환됨'
      : '';

    const subLine = payload.slot?.subTitle ? `\n${payload.slot.subTitle}` : '';
    const title = `[${channel.name}] ${latestRule.title}`;
    const message = `${leadText}${switchBadge}${subLine}\n알림을 클릭하면 바로 청취합니다.`;

    const options = {
      type: 'basic',
      iconUrl: getExtensionUrl('icons/icon128.png'),
      title,
      message,
      priority: 2,
    };

    if (isChromiumOffscreenSupported()) {
      options.buttons = [{ title: '지금 듣기' }];
    }

    const notifId = await notificationsCreate('', options);
    await saveNotificationChannelMapping(notifId, latestRule.channelId);
  }

  return { rule: latestRule, switched: willAutoSwitch && !switchError };
}

export async function sendTestNotification(channelId = 'radio') {
  const channel = CHANNELS[channelId] || CHANNELS.radio;
  const options = {
    type: 'basic',
    iconUrl: getExtensionUrl('icons/icon128.png'),
    title: `[${channel.name}] EBS 라디오 알림 테스트`,
    message: '관심 방송 시작 알림이 정상적으로 동작합니다.\n이 알림을 클릭하면 해당 채널을 바로 재생합니다.',
    priority: 2,
  };

  if (isChromiumOffscreenSupported()) {
    options.buttons = [{ title: '지금 듣기' }];
  }

  const notifId = await notificationsCreate('', options);
  await saveNotificationChannelMapping(notifId, channel.id);
  return notifId;
}
