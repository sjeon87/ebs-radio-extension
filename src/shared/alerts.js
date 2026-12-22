import { ALARM_NAMES, CHANNEL_ORDER, DEFAULT_ALERT_SETTINGS } from './constants.js';
import { getBroadcastMinutes, getKstParts, parseHhmmToMinutes, scheduleSlotToEpochMs } from './time-utils.js';

const BROADCAST_DAY_START_MINUTES = 5 * 60;
const MINUTES_PER_DAY = 24 * 60;

function normalizeBroadcastMinutes(minutes) {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return null;
  return minutes < BROADCAST_DAY_START_MINUTES ? minutes + MINUTES_PER_DAY : minutes;
}

export function getAlertSortMinutes(startTime) {
  const mins = parseHhmmToMinutes(startTime);
  if (mins === null) return Number.POSITIVE_INFINITY;
  return normalizeBroadcastMinutes(mins);
}

export function sortAlertRules(alerts) {
  if (!Array.isArray(alerts)) return [];
  return [...alerts].sort((a, b) => {
    const timeDiff = getAlertSortMinutes(a?.startTime) - getAlertSortMinutes(b?.startTime);
    if (timeDiff !== 0) return timeDiff;

    const chA = CHANNEL_ORDER.indexOf(a?.channelId);
    const chB = CHANNEL_ORDER.indexOf(b?.channelId);
    const normChA = chA === -1 ? Number.MAX_SAFE_INTEGER : chA;
    const normChB = chB === -1 ? Number.MAX_SAFE_INTEGER : chB;
    if (normChA !== normChB) return normChA - normChB;

    const titleDiff = String(a?.title || '').localeCompare(String(b?.title || ''), 'ko');
    if (titleDiff !== 0) return titleDiff;

    return (Number(a?.createdAt) || 0) - (Number(b?.createdAt) || 0);
  });
}

export function buildAlertId(channelId, programKey, startTime = null) {
  return `${channelId}::${programKey}::${startTime || 'any'}`;
}

export function createAlertRule({
  channelId,
  programKey,
  title,
  startTime = null,
  endTime = null,
  homepageUrl = null,
  notify = true,
  autoSwitch = false,
  enabled = true,
}) {
  return {
    id: buildAlertId(channelId, programKey, startTime),
    channelId,
    programKey,
    title: String(title || '').trim() || programKey,
    startTime: startTime ? String(startTime).trim() : null,
    endTime: endTime ? String(endTime).trim() : null,
    homepageUrl: homepageUrl || null,
    notify: Boolean(notify),
    autoSwitch: Boolean(autoSwitch),
    enabled: Boolean(enabled),
    createdAt: Date.now(),
  };
}

export function toggleAlertRule(alerts, input) {
  const list = Array.isArray(alerts) ? [...alerts] : [];
  const id = buildAlertId(input.channelId, input.programKey, input.startTime);
  const idx = list.findIndex((item) => item.id === id);

  if (idx !== -1) {
    const [removed] = list.splice(idx, 1);
    return { alerts: sortAlertRules(list), added: false, rule: removed };
  }

  const rule = createAlertRule(input);
  list.push(rule);
  return { alerts: sortAlertRules(list), added: true, rule };
}

export function findMatchingRule(alerts, channelId, programKey, startTime = null) {
  if (!Array.isArray(alerts)) return null;
  if (startTime) {
    const exactId = buildAlertId(channelId, programKey, startTime);
    const exact = alerts.find((r) => r.id === exactId);
    if (exact) return exact;
  }
  const anyId = buildAlertId(channelId, programKey, null);
  return alerts.find((r) => r.id === anyId || (r.channelId === channelId && r.programKey === programKey && !r.startTime)) || null;
}

function doesSlotMatchRuleTime(slot, startTime) {
  if (!startTime) return true;
  if (!slot) return false;
  if (slot.start === startTime) return true;

  const ruleMin = parseHhmmToMinutes(startTime);
  if (ruleMin === null) return false;
  const slotMin =
    typeof slot.startMinutes === 'number'
      ? slot.startMinutes
      : parseHhmmToMinutes(slot.start);
  return slotMin !== null && slotMin % MINUTES_PER_DAY === ruleMin % MINUTES_PER_DAY;
}

export function findMatchingSlotsForRule(rule, schedulesByChannel = null) {
  if (!rule || !rule.channelId || !rule.programKey) return [];
  const schedule = schedulesByChannel?.[rule.channelId];
  if (!Array.isArray(schedule) || schedule.length === 0) return [];

  if (rule.startTime) {
    const exactSlot = schedule.find(
      (slot) => slot && slot.programKey === rule.programKey && slot.start === rule.startTime,
    );
    if (exactSlot) return [exactSlot];
  }

  return schedule.filter(
    (slot) => slot && slot.programKey === rule.programKey && doesSlotMatchRuleTime(slot, rule.startTime),
  );
}

export function findMatchingSlotForRule(rule, schedulesByChannel = null) {
  return findMatchingSlotsForRule(rule, schedulesByChannel)[0] || null;
}

function getSlotBroadcastRange(slot, schedule = null, fallbackEndTime = null) {
  if (!slot) return null;
  const rawStart =
    typeof slot.startMinutes === 'number'
      ? slot.startMinutes
      : parseHhmmToMinutes(slot.start);
  const startMin = normalizeBroadcastMinutes(rawStart);
  if (startMin === null) return null;

  let rawEnd =
    typeof slot.endMinutes === 'number'
      ? slot.endMinutes
      : parseHhmmToMinutes(slot.end);

  if (rawEnd === null && Array.isArray(schedule)) {
    const idx = schedule.indexOf(slot);
    if (idx !== -1 && idx + 1 < schedule.length) {
      const nextSlot = schedule[idx + 1];
      rawEnd =
        typeof nextSlot?.startMinutes === 'number'
          ? nextSlot.startMinutes
          : parseHhmmToMinutes(nextSlot?.start);
    }
  }

  if (rawEnd === null && fallbackEndTime) {
    rawEnd = parseHhmmToMinutes(fallbackEndTime);
  }

  let endMin = normalizeBroadcastMinutes(rawEnd);
  if (endMin === null) {
    endMin = Math.max(startMin + 60, BROADCAST_DAY_START_MINUTES + MINUTES_PER_DAY);
  } else if (endMin <= startMin) {
    endMin += MINUTES_PER_DAY;
  }

  return { startMin, endMin };
}

export function isAlertRuleOnAir(rule, schedulesByChannel = null, nowMs = Date.now()) {
  if (!rule || !rule.channelId || !rule.programKey) return false;
  const schedule = schedulesByChannel?.[rule.channelId];
  if (!Array.isArray(schedule) || schedule.length === 0) return false;

  const matchedSlots = findMatchingSlotsForRule(rule, schedulesByChannel);
  if (matchedSlots.length === 0) return false;

  const nowBroadcastMin = getBroadcastMinutes(nowMs);
  return matchedSlots.some((slot) => {
    const range = getSlotBroadcastRange(slot, schedule, rule.endTime);
    return Boolean(range && nowBroadcastMin >= range.startMin && nowBroadcastMin < range.endMin);
  });
}

function getRuleBroadcastRanges(rule, schedulesByChannel = null) {
  if (!rule || !rule.channelId || !rule.programKey) return [];
  const schedule = schedulesByChannel?.[rule.channelId];
  if (Array.isArray(schedule) && schedule.length > 0) {
    const matchedSlots = findMatchingSlotsForRule(rule, schedulesByChannel);
    return matchedSlots
      .map((slot) => getSlotBroadcastRange(slot, schedule, rule.endTime))
      .filter(Boolean);
  }
  if (rule.startTime && rule.endTime) {
    const fallbackRange = getSlotBroadcastRange(
      { start: rule.startTime, end: rule.endTime },
      null,
      rule.endTime,
    );
    return fallbackRange ? [fallbackRange] : [];
  }
  return [];
}

function doBroadcastRangesOverlap(rangeA, rangeB) {
  return Boolean(
    rangeA &&
      rangeB &&
      rangeA.startMin < rangeB.endMin &&
      rangeB.startMin < rangeA.endMin,
  );
}

export function findOverlappingAlerts(alerts, schedulesByChannel = null) {
  const conflictsById = new Map();
  if (!Array.isArray(alerts) || alerts.length < 2) return conflictsById;

  const entries = alerts.map((rule) => ({
    rule,
    ranges: getRuleBroadcastRanges(rule, schedulesByChannel),
  }));

  for (let i = 0; i < entries.length; i += 1) {
    const a = entries[i];
    if (!a.rule?.id || a.ranges.length === 0) continue;

    for (let j = i + 1; j < entries.length; j += 1) {
      const b = entries[j];
      if (!b.rule?.id || a.rule.id === b.rule.id || b.ranges.length === 0) continue;

      const overlaps = a.ranges.some((ra) => b.ranges.some((rb) => doBroadcastRangesOverlap(ra, rb)));
      if (!overlaps) continue;

      if (!conflictsById.has(a.rule.id)) conflictsById.set(a.rule.id, []);
      if (!conflictsById.has(b.rule.id)) conflictsById.set(b.rule.id, []);
      conflictsById.get(a.rule.id).push(b.rule);
      conflictsById.get(b.rule.id).push(a.rule);
    }
  }

  return conflictsById;
}

export function findCurrentTimeLineIndex(alerts, nowMs = Date.now()) {
  if (!Array.isArray(alerts) || alerts.length === 0) return -1;
  const nowBroadcastMin = getBroadcastMinutes(nowMs);
  const idx = alerts.findIndex((rule) => getAlertSortMinutes(rule?.startTime) > nowBroadcastMin);
  return idx === -1 ? alerts.length : idx;
}

export function filterAlertsForSchedule(alerts, schedulesByChannel = null) {
  if (!Array.isArray(alerts) || alerts.length === 0) return [];
  return sortAlertRules(alerts).filter((rule) =>
    Boolean(findMatchingSlotForRule(rule, schedulesByChannel)),
  );
}

export function matchRuleToSlot(rule, slot, channelId) {
  if (!rule || rule.enabled === false) return false;
  if (rule.channelId !== channelId) return false;
  if (!slot || slot.programKey !== rule.programKey) return false;
  if (rule.startTime && !doesSlotMatchRuleTime(slot, rule.startTime)) return false;
  return true;
}

export function resolveAlertEndTime(rule, schedulesByChannel = null) {
  if (!rule || !rule.startTime) return null;

  const matchedSlot = findMatchingSlotForRule(rule, schedulesByChannel);
  if (matchedSlot?.end) {
    return matchedSlot.end;
  }

  return rule.endTime ? String(rule.endTime).trim() : null;
}

export function computeUpcomingTriggers({
  rules,
  schedulesByChannel,
  broadcastDateKey,
  leadMinutes = 0,
  firedAlerts = {},
  nowMs = Date.now(),
}) {
  if (!Array.isArray(rules) || rules.length === 0) return [];

  const safeLeadMin = Math.max(0, Number(leadMinutes) || 0);
  const triggers = [];
  const seenFiredKeys = new Set();

  for (const rule of rules) {
    if (!rule || rule.enabled === false) continue;
    if (!rule.notify && !rule.autoSwitch) continue;

    const schedule = schedulesByChannel?.[rule.channelId];
    if (!Array.isArray(schedule) || schedule.length === 0) continue;

    for (const slot of schedule) {
      if (!matchRuleToSlot(rule, slot, rule.channelId)) continue;

      const startEpochMs = scheduleSlotToEpochMs(broadcastDateKey, slot.start);
      if (startEpochMs === null) continue;

      const rawTriggerMs = startEpochMs - safeLeadMin * 60 * 1000;
      const firedKey = `${broadcastDateKey}::${rule.id}::${slot.start}`;

      if (firedAlerts[firedKey] || seenFiredKeys.has(firedKey)) continue;
      // Ignore triggers that already passed more than 30s ago (or program started > 60s ago)
      if (rawTriggerMs < nowMs - 30_000) continue;
      if (startEpochMs < nowMs - 60_000) continue;

      seenFiredKeys.add(firedKey);
      triggers.push({
        alarmName: `${ALARM_NAMES.PROGRAM_ALERT_PREFIX}${firedKey}`,
        firedKey,
        when: Math.max(nowMs + 500, rawTriggerMs),
        startEpochMs,
        leadMinutes: safeLeadMin,
        rule,
        slot,
      });
    }
  }

  triggers.sort((a, b) => a.when - b.when);
  return triggers;
}

export function shouldAutoSwitch({ rule, alertSettings = DEFAULT_ALERT_SETTINGS, isPlaying, currentChannelId }) {
  if (!rule || rule.enabled === false || !rule.autoSwitch) {
    return false;
  }
  if (isPlaying && currentChannelId === rule.channelId) {
    return false;
  }
  const mode = alertSettings?.autoSwitchMode || DEFAULT_ALERT_SETTINGS.autoSwitchMode;
  if (mode === 'always') {
    return true;
  }
  return Boolean(isPlaying);
}

export function pruneFiredAlerts(firedAlerts, currentBroadcastDateKey) {
  if (!firedAlerts || typeof firedAlerts !== 'object') return {};

  const match = String(currentBroadcastDateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return { ...firedAlerts };

  const curUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const minUtc = curUtc - 24 * 60 * 60 * 1000; // Keep yesterday + today
  const minParts = getKstParts(minUtc);
  const minKey = `${minParts.year}-${String(minParts.month).padStart(2, '0')}-${String(minParts.day).padStart(2, '0')}`;

  const next = {};
  for (const [key, ts] of Object.entries(firedAlerts)) {
    const datePart = key.split('::')[0];
    if (datePart >= minKey) {
      next[key] = ts;
    }
  }
  return next;
}
