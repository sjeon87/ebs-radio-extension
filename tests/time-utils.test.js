import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findCurrentAndNextProgram,
  formatCompactTime,
  formatCompactTimeRange,
  formatCountdown,
  formatDisplayTime,
  formatDisplayTimeRange,
  formatKstTime,
  getBroadcastDateKey,
  getBroadcastMinutes,
  getKoreanWeekday,
  parseHhmmToMinutes,
  scheduleSlotToEpochMs,
} from '../src/shared/time-utils.js';

test('getBroadcastDateKey treats KST 00:00~04:59 as previous broadcast day', () => {
  // 2026-12-15 04:59 KST = 2026-12-14 19:59 UTC
  const before5 = Date.UTC(2026, 11, 14, 19, 59, 0);
  assert.equal(getBroadcastDateKey(before5), '2026-12-14');
  assert.equal(getBroadcastMinutes(before5), 28 * 60 + 59);

  // 2026-12-15 05:00 KST = 2026-12-14 20:00 UTC
  const at5 = Date.UTC(2026, 11, 14, 20, 0, 0);
  assert.equal(getBroadcastDateKey(at5), '2026-12-15');
  assert.equal(getBroadcastMinutes(at5), 5 * 60);
});

test('scheduleSlotToEpochMs converts broadcast date and >=24:00 slots accurately', () => {
  // 2026-12-15 broadcast day 07:40 KST = 2026-12-14 22:40 UTC
  const slot0740 = scheduleSlotToEpochMs('2026-12-15', '07:40');
  assert.equal(slot0740, Date.UTC(2026, 11, 14, 22, 40, 0));

  // 2026-12-15 broadcast day 25:20 KST = 2026-12-16 01:20 KST = 2026-12-15 16:20 UTC
  const slot2520 = scheduleSlotToEpochMs('2026-12-15', '25:20');
  assert.equal(slot2520, Date.UTC(2026, 11, 15, 16, 20, 0));
});

test('time formatting and parsing helpers handle normal and late-night slots', () => {
  assert.equal(parseHhmmToMinutes('28:00'), 1680);
  assert.equal(parseHhmmToMinutes('bad'), null);
  assert.deepEqual(formatCompactTime('07:40'), { text: '07:40', isNextDay: false });
  assert.deepEqual(formatCompactTime('25:20'), { text: '01:20', isNextDay: true });
  assert.equal(formatDisplayTime('25:20'), '익일 01:20');
  assert.equal(formatCountdown(125_000), '02:05');
  assert.equal(formatCountdown(3665_000), '1:01:05');
});

test('time range formatting handles daytime, midnight crossing, late-night, and missing end times', () => {
  assert.deepEqual(formatCompactTimeRange('07:40', '08:00'), {
    startText: '07:40',
    endText: '08:00',
    text: '07:40 ~ 08:00',
    isNextDay: false,
  });
  assert.equal(formatDisplayTimeRange('07:40', '08:00'), '07:40 ~ 08:00');

  // Midnight crossing keeps single range without redundant next-day tag
  assert.deepEqual(formatCompactTimeRange('23:40', '24:00'), {
    startText: '23:40',
    endText: '00:00',
    text: '23:40 ~ 00:00',
    isNextDay: false,
  });
  assert.equal(formatDisplayTimeRange('23:40', '24:20'), '23:40 ~ 00:20');

  // Late-night slot (>= 24:00) applies a single 익일 prefix
  assert.deepEqual(formatCompactTimeRange('25:20', '28:00'), {
    startText: '01:20',
    endText: '04:00',
    text: '01:20 ~ 04:00',
    isNextDay: true,
  });
  assert.equal(formatDisplayTimeRange('25:20', '28:00'), '익일 01:20 ~ 04:00');

  // Missing or invalid end time falls back cleanly to start time only
  assert.deepEqual(formatCompactTimeRange('28:00', null), {
    startText: '04:00',
    endText: null,
    text: '04:00',
    isNextDay: true,
  });
  assert.equal(formatDisplayTimeRange('28:00', null), '익일 04:00');
  assert.equal(formatDisplayTimeRange('07:40', ''), '07:40');
});

test('findCurrentAndNextProgram calculates active program, next program, and progress', () => {
  const schedule = [
    { start: '07:20', end: '07:40', startMinutes: 440, endMinutes: 460, title: 'Easy English' },
    { start: '07:40', end: '08:00', startMinutes: 460, endMinutes: 480, title: 'Power English' },
    { start: '08:00', end: '09:00', startMinutes: 480, endMinutes: 540, title: '모닝 스페셜' },
  ];

  // 2026-12-15 07:50:00 KST = 2026-12-14 22:50:00 UTC (halfway through 07:40~08:00)
  const nowMs = Date.UTC(2026, 11, 14, 22, 50, 0);
  const res = findCurrentAndNextProgram(
    schedule,
    { start: '07:40', end: '08:00', title: 'Power English' },
    nowMs,
  );

  assert.equal(res.currentIndex, 1);
  assert.equal(res.current.title, 'Power English');
  assert.equal(res.next.title, '모닝 스페셜');
  assert.equal(res.progressPercent, 50);
  assert.equal(res.remainingMs, 10 * 60 * 1000);
});

test('getKoreanWeekday returns Korean weekday label for valid broadcastDateKey values', () => {
  assert.equal(getKoreanWeekday('2026-12-20'), '일');
  assert.equal(getKoreanWeekday('2026-12-21'), '월');
  assert.equal(getKoreanWeekday('2026-12-22'), '화');
  assert.equal(getKoreanWeekday('2026-12-23'), '수');
  assert.equal(getKoreanWeekday('2026-12-24'), '목');
  assert.equal(getKoreanWeekday('2026-12-25'), '금');
  assert.equal(getKoreanWeekday('2026-12-26'), '토');

  assert.equal(getKoreanWeekday('2026-02-31'), '');
  assert.equal(getKoreanWeekday('invalid'), '');
  assert.equal(getKoreanWeekday(''), '');
  assert.equal(getKoreanWeekday(null), '');
});

test('formatKstTime formats UTC timestamps as HH:MM in KST', () => {
  // 2026-12-22 09:05 KST = 2026-12-22 00:05 UTC
  assert.equal(formatKstTime(Date.UTC(2026, 11, 22, 0, 5, 30)), '09:05');
  // 2026-12-22 00:00 KST = 2026-12-21 15:00 UTC
  assert.equal(formatKstTime(Date.UTC(2026, 11, 21, 15, 0, 0)), '00:00');
  // 2026-12-22 01:25 KST = 2026-12-21 16:25 UTC
  assert.equal(formatKstTime(Date.UTC(2026, 11, 21, 16, 25, 0)), '01:25');
  // 2026-12-22 23:59 KST = 2026-12-22 14:59 UTC
  assert.equal(formatKstTime(Date.UTC(2026, 11, 22, 14, 59, 0)), '23:59');
});
