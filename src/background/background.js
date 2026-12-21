import {
  ALARM_NAMES,
  CHANNEL_ORDER,
  CHANNELS,
  DEFAULT_ALERT_SETTINGS,
  DEFAULT_SETTINGS,
  MESSAGE_TYPES,
  POPOUT_WINDOW_SIZE,
  SESSION_KEYS,
  STORAGE_KEYS,
  TARGETS,
} from '../shared/constants.js';
import {
  actionSetBadgeBackgroundColor,
  actionSetBadgeText,
  actionSetTitle,
  alarmsClear,
  alarmsCreate,
  getApi,
  getExtensionUrl,
  notificationsClear,
  sendMessageSafe,
  storageLocalGet,
  storageLocalSet,
  storageSessionGet,
  storageSessionSet,
  windowsCreate,
  windowsGet,
  windowsUpdate,
} from '../shared/browser-api.js';
import { fetchNowPlaying, fetchSchedule } from '../shared/ebs-api.js';
import { toggleAlertRule } from '../shared/alerts.js';
import { findCurrentAndNextProgram, getBroadcastDateKey } from '../shared/time-utils.js';
import { createAudioBridge } from './audio-bridge.js';
import {
  getAlertStorageState,
  handleProgramAlertAlarm,
  sendTestNotification,
  syncProgramAlarms,
} from './alert-scheduler.js';

const NOW_PLAYING_TTL_MS = 20_000;
const SCHEDULE_TTL_MS = 30 * 60_000;

let runtimeNowPlaying = {};
let runtimeLastBadgeKey = '';

const audioBridge = createAudioBridge({
  onStateChange: (audioState) => {
    handleAudioStateChange(audioState);
  },
  onMediaAction: (action) => {
    handleMediaSessionAction(action);
  },
});

async function getPrefs() {
  const stored = await storageLocalGet({
    [STORAGE_KEYS.volume]: DEFAULT_SETTINGS.volume,
    [STORAGE_KEYS.muted]: DEFAULT_SETTINGS.muted,
    [STORAGE_KEYS.lastChannel]: DEFAULT_SETTINGS.lastChannel,
    [STORAGE_KEYS.theme]: DEFAULT_SETTINGS.theme,
    [STORAGE_KEYS.hideCampaigns]: DEFAULT_SETTINGS.hideCampaigns,
    [STORAGE_KEYS.sleepTimerEnd]: null,
    [STORAGE_KEYS.sleepTimerMode]: null,
    [STORAGE_KEYS.nowPlayingCache]: {},
  });

  const lastChannel = CHANNELS[stored[STORAGE_KEYS.lastChannel]]
    ? stored[STORAGE_KEYS.lastChannel]
    : DEFAULT_SETTINGS.lastChannel;

  return {
    volume: Number(stored[STORAGE_KEYS.volume] ?? DEFAULT_SETTINGS.volume),
    muted: Boolean(stored[STORAGE_KEYS.muted] ?? DEFAULT_SETTINGS.muted),
    lastChannel,
    theme: stored[STORAGE_KEYS.theme] || DEFAULT_SETTINGS.theme,
    hideCampaigns: Boolean(stored[STORAGE_KEYS.hideCampaigns]),
    sleepTimerEnd: stored[STORAGE_KEYS.sleepTimerEnd] || null,
    sleepTimerMode: stored[STORAGE_KEYS.sleepTimerMode] || null,
    nowPlayingCache: stored[STORAGE_KEYS.nowPlayingCache] || {},
  };
}

async function getScheduleCached(channelId, { force = false } = {}) {
  const channel = CHANNELS[channelId];
  if (!channel) throw new Error(`Unknown channel: ${channelId}`);

  const broadcastDateKey = getBroadcastDateKey(Date.now());
  const stored = await storageLocalGet({ [STORAGE_KEYS.scheduleCache]: {} });
  const cache = stored[STORAGE_KEYS.scheduleCache] || {};
  const entry = cache[channelId];
  const hasSameDayCache =
    Boolean(entry) &&
    entry.dateKey === broadcastDateKey &&
    Array.isArray(entry.items) &&
    entry.items.length > 0;

  if (!force && hasSameDayCache && Date.now() - (entry.fetchedAt || 0) < SCHEDULE_TTL_MS) {
    return { items: entry.items, dateKey: entry.dateKey, fetchedAt: entry.fetchedAt, fromCache: true };
  }

  let items;
  try {
    items = await fetchSchedule(channelId);
  } catch (error) {
    if (!force && hasSameDayCache) {
      return { items: entry.items, dateKey: entry.dateKey, fetchedAt: entry.fetchedAt, fromCache: true };
    }
    throw error;
  }

  const nextEntry = {
    dateKey: broadcastDateKey,
    fetchedAt: Date.now(),
    items,
  };
  const latestStored = await storageLocalGet({ [STORAGE_KEYS.scheduleCache]: {} });
  const nextCache = { ...(latestStored[STORAGE_KEYS.scheduleCache] || {}), [channelId]: nextEntry };
  await storageLocalSet({ [STORAGE_KEYS.scheduleCache]: nextCache });
  return { ...nextEntry, fromCache: false };
}

async function refreshNowPlaying(channelIds = CHANNEL_ORDER, { force = false } = {}) {
  const prefs = await getPrefs();
  const cachedMap = { ...prefs.nowPlayingCache, ...runtimeNowPlaying };
  const now = Date.now();
  let updated = false;

  await Promise.allSettled(
    channelIds.map(async (channelId) => {
      const existing = cachedMap[channelId];
      if (!force && existing && now - (existing.fetchedAt || 0) < NOW_PLAYING_TTL_MS) {
        return;
      }
      const data = await fetchNowPlaying(channelId);
      cachedMap[channelId] = data;
      updated = true;
    }),
  );

  runtimeNowPlaying = cachedMap;
  if (updated) {
    await storageLocalSet({ [STORAGE_KEYS.nowPlayingCache]: cachedMap });
  }
  return cachedMap;
}

async function updateBadgeAndTitle(audioState, nowPlayingMap) {
  const status = audioState?.status || 'idle';
  const ch = CHANNELS[audioState?.channelId];
  const np = audioState?.channelId ? nowPlayingMap?.[audioState.channelId] : null;
  const key = `${status}|${audioState?.channelId || ''}|${np?.title || ''}|${audioState?.errorMessage || ''}`;
  if (key === runtimeLastBadgeKey) return;
  runtimeLastBadgeKey = key;

  if (status === 'playing' && ch) {
    await actionSetBadgeText({ text: ch.badgeText });
    await actionSetBadgeBackgroundColor({ color: ch.badgeColor });
    await actionSetTitle({
      title: `[${ch.name}] 재생 중${np?.title ? ` - ${np.title}` : ''}`,
    });
  } else if (status === 'loading' || status === 'reconnecting') {
    await actionSetBadgeText({ text: '...' });
    await actionSetBadgeBackgroundColor({ color: '#d97706' });
    await actionSetTitle({
      title: `${ch ? `[${ch.name}] ` : 'EBS 라디오 '}연결 중...`,
    });
  } else if (status === 'error') {
    await actionSetBadgeText({ text: '!' });
    await actionSetBadgeBackgroundColor({ color: '#dc2626' });
    await actionSetTitle({
      title: `EBS 라디오 - ${audioState?.errorMessage || '연결 오류'}`,
    });
  } else {
    await actionSetBadgeText({ text: '' });
    await actionSetTitle({ title: 'EBS 라디오 (EBS FM · 반디 외국어 전문)' });
  }
}

async function buildFullState({ refreshInfo = false } = {}) {
  const [prefs, alertState, nowPlayingMap] = await Promise.all([
    getPrefs(),
    getAlertStorageState(),
    refreshNowPlaying(CHANNEL_ORDER, { force: refreshInfo }),
  ]);

  let sleepTimerEnd = prefs.sleepTimerEnd;
  let sleepTimerMode = prefs.sleepTimerMode;
  if (sleepTimerEnd && sleepTimerEnd <= Date.now()) {
    sleepTimerEnd = null;
    sleepTimerMode = null;
    await storageLocalSet({
      [STORAGE_KEYS.sleepTimerEnd]: null,
      [STORAGE_KEYS.sleepTimerMode]: null,
    });
  }

  const audio = await audioBridge.getLiveAudioState({
    volume: prefs.volume,
    muted: prefs.muted,
  });

  // Ensure audio state reflects persisted preferences even while idle
  const normalizedAudio = {
    ...audio,
    volume: prefs.volume,
    muted: prefs.muted,
    activeChannelId: audio.channelId || prefs.lastChannel,
  };

  await updateBadgeAndTitle(normalizedAudio, nowPlayingMap);

  return {
    audio: normalizedAudio,
    lastChannel: prefs.lastChannel,
    theme: prefs.theme,
    hideCampaigns: prefs.hideCampaigns,
    sleepTimerEnd,
    sleepTimerMode,
    nowPlaying: nowPlayingMap,
    alerts: alertState.alerts,
    alertSettings: alertState.alertSettings,
    broadcastDateKey: getBroadcastDateKey(Date.now()),
  };
}

async function broadcastStateToPopup(fullState = null) {
  const state = fullState || (await buildFullState());
  await sendMessageSafe({
    target: TARGETS.POPUP,
    type: MESSAGE_TYPES.STATE_UPDATED,
    payload: state,
  });
}

async function handleAudioStateChange(audioState) {
  const prefs = await getPrefs();
  const nowPlayingMap = await refreshNowPlaying(CHANNEL_ORDER, { force: false });
  await updateBadgeAndTitle(audioState, nowPlayingMap);

  if (audioState?.status === 'playing') {
    await alarmsCreate(ALARM_NAMES.NOW_PLAYING_TICK, { periodInMinutes: 1 });
  } else if (audioState?.status === 'idle') {
    await alarmsClear(ALARM_NAMES.NOW_PLAYING_TICK);
  }

  const fullState = await buildFullState();
  await broadcastStateToPopup({
    ...fullState,
    audio: {
      ...fullState.audio,
      ...audioState,
      volume: prefs.volume,
      muted: prefs.muted,
      activeChannelId: audioState?.channelId || prefs.lastChannel,
    },
  });
}

async function playChannel(channelId) {
  const targetId = CHANNELS[channelId] ? channelId : DEFAULT_SETTINGS.lastChannel;
  const prefs = await getPrefs();
  await storageLocalSet({ [STORAGE_KEYS.lastChannel]: targetId });

  const cachedNowPlaying = { ...prefs.nowPlayingCache, ...runtimeNowPlaying };
  const initialMetadata = cachedNowPlaying[targetId] || null;

  const audioState = await audioBridge.play(targetId, {
    volume: prefs.volume,
    muted: prefs.muted,
    metadata: initialMetadata,
  });

  await alarmsCreate(ALARM_NAMES.NOW_PLAYING_TICK, { periodInMinutes: 1 });

  // Refresh metadata in the background so playback starts immediately
  refreshNowPlaying([targetId], { force: true })
    .then(async (freshMap) => {
      await audioBridge.updateMetadata(freshMap[targetId]);
      await broadcastStateToPopup();
    })
    .catch(() => {});

  return audioState;
}

async function stopPlayback({ fade = false } = {}) {
  await storageLocalSet({
    [STORAGE_KEYS.sleepTimerEnd]: null,
    [STORAGE_KEYS.sleepTimerMode]: null,
  });
  await alarmsClear(ALARM_NAMES.SLEEP_TIMER);
  await alarmsClear(ALARM_NAMES.NOW_PLAYING_TICK);

  const audioState = fade
    ? await audioBridge.fadeOutAndStop(1500)
    : await audioBridge.stop();

  const fullState = await buildFullState();
  await broadcastStateToPopup(fullState);
  return audioState;
}

async function togglePlay(requestedChannelId = null) {
  const prefs = await getPrefs();
  const audio = await audioBridge.getLiveAudioState({
    volume: prefs.volume,
    muted: prefs.muted,
  });

  const targetChannel = CHANNELS[requestedChannelId] ? requestedChannelId : prefs.lastChannel;
  const isActive =
    audio.status === 'playing' ||
    audio.status === 'loading' ||
    audio.status === 'reconnecting';

  if (isActive && (!requestedChannelId || audio.channelId === targetChannel)) {
    await stopPlayback();
    return;
  }
  await playChannel(targetChannel);
}

async function switchChannel(channelId) {
  if (!CHANNELS[channelId]) return;
  const prefs = await getPrefs();
  const audio = await audioBridge.getLiveAudioState({
    volume: prefs.volume,
    muted: prefs.muted,
  });
  await storageLocalSet({ [STORAGE_KEYS.lastChannel]: channelId });

  const isActive =
    audio.status === 'playing' ||
    audio.status === 'loading' ||
    audio.status === 'reconnecting';

  if (isActive) {
    await playChannel(channelId);
  } else {
    await refreshNowPlaying([channelId], { force: false });
    await broadcastStateToPopup();
  }
}

async function handleMediaSessionAction(action) {
  const prefs = await getPrefs();
  const audio = await audioBridge.getLiveAudioState({
    volume: prefs.volume,
    muted: prefs.muted,
  });
  const currentId = audio.channelId || prefs.lastChannel;
  const nextId = currentId === 'radio' ? 'iradio' : 'radio';

  if (action === 'play') {
    await playChannel(currentId);
  } else if (action === 'pause' || action === 'stop') {
    await stopPlayback();
  } else if (action === 'previoustrack' || action === 'nexttrack') {
    await playChannel(nextId);
  }
}

async function setSleepTimer({ minutes = null, untilProgramEnd = false }) {
  const prefs = await getPrefs();
  const audio = await audioBridge.getLiveAudioState({
    volume: prefs.volume,
    muted: prefs.muted,
  });
  const activeId = audio.channelId || prefs.lastChannel;

  let targetMs = null;
  let mode = null;

  if (untilProgramEnd) {
    const [nowPlayingMap, scheduleResult] = await Promise.all([
      refreshNowPlaying([activeId], { force: true }),
      getScheduleCached(activeId),
    ]);
    const info = findCurrentAndNextProgram(
      scheduleResult.items,
      nowPlayingMap[activeId],
      Date.now(),
    );
    if (!info.endMs || info.endMs <= Date.now() + 2000) {
      throw new Error('현재 방송의 종료 시각을 계산할 수 없습니다.');
    }
    targetMs = info.endMs;
    mode = 'program_end';
  } else {
    const mins = Number(minutes);
    if (!Number.isFinite(mins) || mins <= 0) {
      throw new Error('유효한 취침 타이머 시간을 선택해 주세요.');
    }
    targetMs = Date.now() + mins * 60 * 1000;
    mode = `${mins}m`;
  }

  await storageLocalSet({
    [STORAGE_KEYS.sleepTimerEnd]: targetMs,
    [STORAGE_KEYS.sleepTimerMode]: mode,
  });
  await alarmsCreate(ALARM_NAMES.SLEEP_TIMER, { when: targetMs });
  await broadcastStateToPopup();
  return { sleepTimerEnd: targetMs, sleepTimerMode: mode };
}

async function clearSleepTimer() {
  await storageLocalSet({
    [STORAGE_KEYS.sleepTimerEnd]: null,
    [STORAGE_KEYS.sleepTimerMode]: null,
  });
  await alarmsClear(ALARM_NAMES.SLEEP_TIMER);
  await broadcastStateToPopup();
}

async function ensurePeriodicScheduleRefresh() {
  await alarmsCreate(ALARM_NAMES.SCHEDULE_REFRESH, { periodInMinutes: 60 });
}

function buildPopoutRelativeUrl({ channelId = null, tab = null } = {}) {
  const params = new URLSearchParams({ mode: 'window' });
  if (channelId && CHANNELS[channelId]) {
    params.set('channel', channelId);
  }
  if (tab === 'schedule' || tab === 'alerts') {
    params.set('tab', tab);
  }
  return `popup/popup.html?${params.toString()}`;
}

async function openPopoutWindow({ channelId = null, tab = null } = {}) {
  const stored = await storageSessionGet({ [SESSION_KEYS.popoutWindowId]: null });
  const existingId = stored[SESSION_KEYS.popoutWindowId];

  if (typeof existingId === 'number') {
    try {
      const existingWin = await windowsGet(existingId);
      if (existingWin?.id) {
        const updateInfo = { focused: true };
        if (existingWin.state === 'minimized') {
          updateInfo.state = 'normal';
        }
        await windowsUpdate(existingWin.id, updateInfo);
        await sendMessageSafe({
          target: TARGETS.POPUP,
          type: MESSAGE_TYPES.SYNC_POPOUT_VIEW,
          payload: { channelId, tab },
        });
        return { windowId: existingWin.id, reused: true };
      }
    } catch {
      await storageSessionSet({ [SESSION_KEYS.popoutWindowId]: null });
    }
  }

  const url = getExtensionUrl(buildPopoutRelativeUrl({ channelId, tab }));
  const created = await windowsCreate({
    url,
    type: 'popup',
    width: POPOUT_WINDOW_SIZE.width,
    height: POPOUT_WINDOW_SIZE.height,
  });

  const windowId = created?.id ?? null;
  if (typeof windowId === 'number') {
    await storageSessionSet({ [SESSION_KEYS.popoutWindowId]: windowId });
  }
  return { windowId, reused: false };
}

// Register all listeners synchronously at top level (required for MV3 Service Worker)
const api = getApi();

api.runtime.onInstalled.addListener(() => {
  ensurePeriodicScheduleRefresh()
    .then(() => syncProgramAlarms({ getScheduleFn: (id) => getScheduleCached(id, { force: true }) }))
    .then(() => buildFullState({ refreshInfo: true }))
    .catch(() => {});
});

api.runtime.onStartup.addListener(() => {
  ensurePeriodicScheduleRefresh()
    .then(() => syncProgramAlarms({ getScheduleFn: (id) => getScheduleCached(id, { force: true }) }))
    .then(() => buildFullState({ refreshInfo: true }))
    .catch(() => {});
});

api.alarms.onAlarm.addListener((alarm) => {
  const name = alarm?.name || '';

  if (name === ALARM_NAMES.SLEEP_TIMER) {
    stopPlayback({ fade: true }).catch(() => {});
    return;
  }

  if (name === ALARM_NAMES.NOW_PLAYING_TICK) {
    (async () => {
      const prefs = await getPrefs();
      if (prefs.sleepTimerEnd && prefs.sleepTimerEnd <= Date.now()) {
        await stopPlayback({ fade: true });
        return;
      }

      const audio = await audioBridge.getLiveAudioState({
        volume: prefs.volume,
        muted: prefs.muted,
      });
      if (audio.status === 'idle') {
        await alarmsClear(ALARM_NAMES.NOW_PLAYING_TICK);
        return;
      }
      const prevTitle = runtimeNowPlaying[audio.channelId]?.title;
      const freshMap = await refreshNowPlaying(CHANNEL_ORDER, { force: true });
      const newMeta = freshMap[audio.channelId];
      if (newMeta && newMeta.title !== prevTitle) {
        await audioBridge.updateMetadata(newMeta);
      }
      await broadcastStateToPopup();
    })().catch(() => {});
    return;
  }

  if (name === ALARM_NAMES.SCHEDULE_REFRESH) {
    (async () => {
      await getScheduleCached('radio', { force: true }).catch(() => {});
      await getScheduleCached('iradio', { force: true }).catch(() => {});
      await syncProgramAlarms({ getScheduleFn: (id) => getScheduleCached(id) });
    })().catch(() => {});
    return;
  }

  if (name.startsWith(ALARM_NAMES.PROGRAM_ALERT_PREFIX)) {
    handleProgramAlertAlarm(name, {
      getLiveStateFn: async () => {
        const prefs = await getPrefs();
        return audioBridge.getLiveAudioState({ volume: prefs.volume, muted: prefs.muted });
      },
      playChannelFn: async (channelId) => playChannel(channelId),
    })
      .then(() => broadcastStateToPopup())
      .catch(() => {});
  }
});

if (api.commands?.onCommand) {
  api.commands.onCommand.addListener((command) => {
    if (command === 'toggle-play') {
      togglePlay().catch(() => {});
    } else if (command === 'switch-channel') {
      (async () => {
        const prefs = await getPrefs();
        const audio = await audioBridge.getLiveAudioState({
          volume: prefs.volume,
          muted: prefs.muted,
        });
        const current = audio.channelId || prefs.lastChannel;
        const next = current === 'radio' ? 'iradio' : 'radio';
        await switchChannel(next);
      })().catch(() => {});
    } else if (command === 'toggle-mute') {
      (async () => {
        const prefs = await getPrefs();
        const nextMuted = !prefs.muted;
        await storageLocalSet({ [STORAGE_KEYS.muted]: nextMuted });
        await audioBridge.setMuted(nextMuted);
        await broadcastStateToPopup();
      })().catch(() => {});
    }
  });
}

async function handleNotificationClick(notificationId) {
  const stored = await storageLocalGet({ [STORAGE_KEYS.notificationChannelMap]: {} });
  const map = stored[STORAGE_KEYS.notificationChannelMap] || {};
  const entry = map[notificationId];
  await notificationsClear(notificationId).catch(() => {});
  if (entry?.channelId && CHANNELS[entry.channelId]) {
    await playChannel(entry.channelId);
  }
}

if (api.notifications?.onClicked) {
  api.notifications.onClicked.addListener((notificationId) => {
    handleNotificationClick(notificationId).catch(() => {});
  });
}

if (api.notifications?.onButtonClicked) {
  api.notifications.onButtonClicked.addListener((notificationId) => {
    handleNotificationClick(notificationId).catch(() => {});
  });
}

if (api.windows?.onRemoved) {
  api.windows.onRemoved.addListener((removedWindowId) => {
    (async () => {
      const stored = await storageSessionGet({ [SESSION_KEYS.popoutWindowId]: null });
      if (stored[SESSION_KEYS.popoutWindowId] === removedWindowId) {
        await storageSessionSet({ [SESSION_KEYS.popoutWindowId]: null });
      }
    })().catch(() => {});
  });
}

api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== TARGETS.BACKGROUND) {
    return false;
  }

  const handle = async () => {
    const { type, payload = {} } = message;

    switch (type) {
      case MESSAGE_TYPES.GET_FULL_STATE: {
        return buildFullState({ refreshInfo: Boolean(payload.forceRefresh) });
      }

      case MESSAGE_TYPES.PLAY: {
        await playChannel(payload.channelId);
        return buildFullState();
      }

      case MESSAGE_TYPES.STOP: {
        await stopPlayback();
        return buildFullState();
      }

      case MESSAGE_TYPES.TOGGLE_PLAY: {
        await togglePlay(payload.channelId || null);
        return buildFullState();
      }

      case MESSAGE_TYPES.SWITCH_CHANNEL: {
        await switchChannel(payload.channelId);
        return buildFullState();
      }

      case MESSAGE_TYPES.SET_VOLUME: {
        const vol = Math.max(0, Math.min(1, Number(payload.volume)));
        await storageLocalSet({ [STORAGE_KEYS.volume]: vol });
        await audioBridge.setVolume(vol);
        const fullState = await buildFullState();
        await broadcastStateToPopup(fullState);
        return fullState;
      }

      case MESSAGE_TYPES.SET_MUTE: {
        const muted = Boolean(payload.muted);
        await storageLocalSet({ [STORAGE_KEYS.muted]: muted });
        await audioBridge.setMuted(muted);
        const fullState = await buildFullState();
        await broadcastStateToPopup(fullState);
        return fullState;
      }

      case MESSAGE_TYPES.REFRESH_INFO: {
        const state = await buildFullState({ refreshInfo: true });
        if (state.audio?.channelId) {
          await audioBridge.updateMetadata(state.nowPlaying[state.audio.channelId]);
        }
        await broadcastStateToPopup(state);
        return state;
      }

      case MESSAGE_TYPES.GET_SCHEDULE: {
        const result = await getScheduleCached(payload.channelId, {
          force: Boolean(payload.force),
        });
        return result;
      }

      case MESSAGE_TYPES.SET_SLEEP_TIMER: {
        await setSleepTimer(payload);
        return buildFullState();
      }

      case MESSAGE_TYPES.CLEAR_SLEEP_TIMER: {
        await clearSleepTimer();
        return buildFullState();
      }

      case MESSAGE_TYPES.TOGGLE_ALERT: {
        const alertState = await getAlertStorageState();
        const toggled = toggleAlertRule(alertState.alerts, payload);
        await storageLocalSet({ [STORAGE_KEYS.alerts]: toggled.alerts });
        await syncProgramAlarms({ getScheduleFn: (id) => getScheduleCached(id) });
        const fullState = await buildFullState();
        await broadcastStateToPopup(fullState);
        return { ...fullState, toggleResult: { added: toggled.added, rule: toggled.rule } };
      }

      case MESSAGE_TYPES.UPDATE_ALERT: {
        const alertState = await getAlertStorageState();
        const nextAlerts = alertState.alerts.map((r) =>
          r.id === payload.id ? { ...r, ...payload.patch } : r,
        );
        await storageLocalSet({ [STORAGE_KEYS.alerts]: nextAlerts });
        await syncProgramAlarms({ getScheduleFn: (id) => getScheduleCached(id) });
        const fullState = await buildFullState();
        await broadcastStateToPopup(fullState);
        return fullState;
      }

      case MESSAGE_TYPES.DELETE_ALERT: {
        const alertState = await getAlertStorageState();
        const nextAlerts = alertState.alerts.filter((r) => r.id !== payload.id);
        await storageLocalSet({ [STORAGE_KEYS.alerts]: nextAlerts });
        await syncProgramAlarms({ getScheduleFn: (id) => getScheduleCached(id) });
        const fullState = await buildFullState();
        await broadcastStateToPopup(fullState);
        return fullState;
      }

      case MESSAGE_TYPES.UPDATE_ALERT_SETTINGS: {
        const alertState = await getAlertStorageState();
        const nextSettings = {
          ...DEFAULT_ALERT_SETTINGS,
          ...alertState.alertSettings,
          ...payload,
        };
        await storageLocalSet({ [STORAGE_KEYS.alertSettings]: nextSettings });
        await syncProgramAlarms({ getScheduleFn: (id) => getScheduleCached(id) });
        const fullState = await buildFullState();
        await broadcastStateToPopup(fullState);
        return fullState;
      }

      case MESSAGE_TYPES.TEST_NOTIFICATION: {
        await sendTestNotification(payload.channelId || 'radio');
        return { notified: true };
      }

      case MESSAGE_TYPES.UPDATE_UI_PREFS: {
        const patch = {};
        if (payload.theme) patch[STORAGE_KEYS.theme] = payload.theme;
        if (payload.hideCampaigns !== undefined) {
          patch[STORAGE_KEYS.hideCampaigns] = Boolean(payload.hideCampaigns);
        }
        if (payload.lastChannel && CHANNELS[payload.lastChannel]) {
          const prefs = await getPrefs();
          const audio = await audioBridge.getLiveAudioState({
            volume: prefs.volume,
            muted: prefs.muted,
          });
          const isActive =
            audio.status === 'playing' ||
            audio.status === 'loading' ||
            audio.status === 'reconnecting';
          if (!isActive) {
            patch[STORAGE_KEYS.lastChannel] = payload.lastChannel;
          }
        }
        if (Object.keys(patch).length > 0) {
          await storageLocalSet(patch);
        }
        const fullState = await buildFullState();
        await broadcastStateToPopup(fullState);
        return fullState;
      }

      case MESSAGE_TYPES.OPEN_POPOUT_WINDOW: {
        return openPopoutWindow(payload);
      }

      case MESSAGE_TYPES.AUDIO_STATE_CHANGED: {
        await handleAudioStateChange(payload.state);
        return { received: true };
      }

      case MESSAGE_TYPES.MEDIA_SESSION_ACTION: {
        await handleMediaSessionAction(payload.action);
        return { received: true };
      }

      default:
        throw new Error(`Unsupported message type: ${type}`);
    }
  };

  handle()
    .then((data) => sendResponse({ ok: true, data }))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));

  return true;
});
