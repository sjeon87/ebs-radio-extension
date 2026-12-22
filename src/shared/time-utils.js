const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const BROADCAST_DAY_START_HOUR = 5;
const KOREAN_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Return KST (UTC+9) calendar & clock components for a given UTC epoch ms.
 */
export function getKstParts(nowMs = Date.now()) {
  const d = new Date(nowMs + KST_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

/**
 * EBS broadcast day runs from 05:00 to 29:00 KST (next calendar day 05:00).
 * Returns YYYY-MM-DD for the active broadcast date.
 */
export function getBroadcastDateKey(nowMs = Date.now()) {
  const parts = getKstParts(nowMs);
  if (parts.hour < BROADCAST_DAY_START_HOUR) {
    const prev = getKstParts(nowMs - DAY_MS);
    return `${prev.year}-${pad2(prev.month)}-${pad2(prev.day)}`;
  }
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

/**
 * Return Korean single-character weekday ('일'..'토') for a broadcastDateKey ("YYYY-MM-DD").
 */
export function getKoreanWeekday(broadcastDateKey) {
  const dateMatch = String(broadcastDateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) return '';
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() + 1 !== month ||
    d.getUTCDate() !== day
  ) {
    return '';
  }
  return KOREAN_WEEKDAYS[d.getUTCDay()] || '';
}

/**
 * Parse "HH:MM" (including EBS late-night hours 24:00..28:59) into minutes since 00:00.
 */
export function parseHhmmToMinutes(hhmm) {
  if (typeof hhmm !== 'string') return null;
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (Number.isNaN(hour) || Number.isNaN(minute) || minute < 0 || minute > 59 || hour < 0 || hour > 35) {
    return null;
  }
  return hour * 60 + minute;
}

/**
 * Return current KST time expressed in broadcast-day minutes (05:00=300 .. 04:59=1739).
 */
export function getBroadcastMinutes(nowMs = Date.now()) {
  const { hour, minute } = getKstParts(nowMs);
  const effectiveHour = hour < BROADCAST_DAY_START_HOUR ? hour + 24 : hour;
  return effectiveHour * 60 + minute;
}

/**
 * Format KST clock time as "HH:MM" (e.g., "09:05", "01:20").
 */
export function formatKstTime(nowMs = Date.now()) {
  const { hour, minute } = getKstParts(nowMs);
  return `${pad2(hour)}:${pad2(minute)}`;
}

/**
 * Convert (broadcastDateKey "YYYY-MM-DD", slot "HH:MM") into UTC epoch milliseconds.
 * Hours >= 24 naturally roll forward into the next calendar day in KST.
 */
export function scheduleSlotToEpochMs(broadcastDateKey, hhmm) {
  const dateMatch = String(broadcastDateKey).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const totalMinutes = parseHhmmToMinutes(hhmm);
  if (!dateMatch || totalMinutes === null) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;

  const kstMidnightUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - KST_OFFSET_MS;
  return kstMidnightUtcMs + (hour * 60 + minute) * 60 * 1000;
}

/**
 * Format schedule slot time for compact UI display.
 * e.g., "07:40" -> { text: "07:40", isNextDay: false }
 *       "25:20" -> { text: "01:20", isNextDay: true }
 */
export function formatCompactTime(hhmm) {
  const minutes = parseHhmmToMinutes(hhmm);
  if (minutes === null) {
    return { text: String(hhmm || '--:--'), isNextDay: false };
  }
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  if (hour >= 24) {
    return {
      text: `${pad2(hour - 24)}:${pad2(minute)}`,
      isNextDay: true,
    };
  }
  return {
    text: `${pad2(hour)}:${pad2(minute)}`,
    isNextDay: false,
  };
}

export function formatDisplayTime(hhmm) {
  const { text, isNextDay } = formatCompactTime(hhmm);
  return isNextDay ? `익일 ${text}` : text;
}

/**
 * Format a broadcast time range for compact UI display.
 * e.g., ("07:40", "08:00") -> { startText: "07:40", endText: "08:00", text: "07:40 ~ 08:00", isNextDay: false }
 *       ("25:20", "28:00") -> { startText: "01:20", endText: "04:00", text: "01:20 ~ 04:00", isNextDay: true }
 *       ("28:00", null)    -> { startText: "04:00", endText: null, text: "04:00", isNextDay: true }
 */
export function formatCompactTimeRange(startHhmm, endHhmm = null) {
  const start = formatCompactTime(startHhmm);
  const endMinutes = parseHhmmToMinutes(endHhmm);
  if (endMinutes === null) {
    return {
      startText: start.text,
      endText: null,
      text: start.text,
      isNextDay: start.isNextDay,
    };
  }
  const end = formatCompactTime(endHhmm);
  return {
    startText: start.text,
    endText: end.text,
    text: `${start.text} ~ ${end.text}`,
    isNextDay: start.isNextDay,
  };
}

export function formatDisplayTimeRange(startHhmm, endHhmm = null) {
  const { text, isNextDay } = formatCompactTimeRange(startHhmm, endHhmm);
  return isNextDay ? `익일 ${text}` : text;
}

export function formatCountdown(remainingMs) {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

/**
 * Find current and next program in a parsed schedule list, plus progress & remaining time.
 */
export function findCurrentAndNextProgram(schedule, nowProgram = null, nowMs = Date.now()) {
  if (!Array.isArray(schedule) || schedule.length === 0) {
    return {
      currentIndex: -1,
      current: null,
      next: null,
      progressPercent: 0,
      remainingMs: 0,
    };
  }

  let currentIndex = -1;

  // 1. Prefer exact start-time match from cururentOnair.json when available
  if (nowProgram?.start) {
    const apiStartMin = parseHhmmToMinutes(nowProgram.start);
    const matches = [];
    for (let i = 0; i < schedule.length; i += 1) {
      const slot = schedule[i];
      if (slot.start === nowProgram.start || (apiStartMin !== null && slot.startMinutes % 1440 === apiStartMin % 1440)) {
        matches.push(i);
      }
    }
    if (matches.length === 1) {
      currentIndex = matches[0];
    } else if (matches.length > 1 && nowProgram.title) {
      const normTitle = nowProgram.title.trim().toLowerCase();
      const titleMatch = matches.find((idx) => schedule[idx].title.trim().toLowerCase() === normTitle);
      currentIndex = titleMatch ?? matches[0];
    }
  }

  // 2. Fallback to current KST broadcast-minute range
  const nowBroadcastMin = getBroadcastMinutes(nowMs);
  if (currentIndex === -1) {
    for (let i = 0; i < schedule.length; i += 1) {
      const slot = schedule[i];
      const startMin = slot.startMinutes;
      const endMin = slot.endMinutes ?? (startMin + 60);
      if (startMin !== null && nowBroadcastMin >= startMin && nowBroadcastMin < endMin) {
        currentIndex = i;
        break;
      }
    }
  }

  // 3. Fallback if after last slot start
  if (currentIndex === -1) {
    for (let i = schedule.length - 1; i >= 0; i -= 1) {
      if (schedule[i].startMinutes !== null && nowBroadcastMin >= schedule[i].startMinutes) {
        currentIndex = i;
        break;
      }
    }
  }

  const current = currentIndex >= 0 ? schedule[currentIndex] : null;
  const next = currentIndex >= 0 && currentIndex + 1 < schedule.length ? schedule[currentIndex + 1] : null;

  const broadcastDateKey = getBroadcastDateKey(nowMs);
  const startStr = nowProgram?.start || current?.start;
  const endStr = nowProgram?.end || current?.end || next?.start;

  let startMs = startStr ? scheduleSlotToEpochMs(broadcastDateKey, startStr) : null;
  let endMs = endStr ? scheduleSlotToEpochMs(broadcastDateKey, endStr) : null;

  // Handle cururentOnair.json returning "00:20" for late-night slots while broadcast day is previous date
  if (startMs !== null && startMs < nowMs - 18 * 60 * 60 * 1000) {
    startMs += DAY_MS;
  }
  if (endMs !== null && startMs !== null && endMs <= startMs) {
    endMs += DAY_MS;
  }

  let progressPercent = 0;
  let remainingMs = 0;
  if (startMs !== null && endMs !== null && endMs > startMs) {
    const duration = endMs - startMs;
    const elapsed = Math.max(0, Math.min(duration, nowMs - startMs));
    progressPercent = Math.round((elapsed / duration) * 1000) / 10;
    remainingMs = Math.max(0, endMs - nowMs);
  }

  return {
    currentIndex,
    current,
    next,
    progressPercent,
    remainingMs,
    startMs,
    endMs,
  };
}
