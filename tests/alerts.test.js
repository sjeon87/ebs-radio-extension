import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeUpcomingTriggers,
  createAlertRule,
  filterAlertsForSchedule,
  findCurrentTimeLineIndex,
  findMatchingSlotForRule,
  findMatchingSlotsForRule,
  findOverlappingAlerts,
  getAlertSortMinutes,
  isAlertRuleOnAir,
  pruneFiredAlerts,
  resolveAlertEndTime,
  shouldAutoSwitch,
  sortAlertRules,
  toggleAlertRule,
} from '../src/shared/alerts.js';
import { scheduleSlotToEpochMs } from '../src/shared/time-utils.js';

test('toggleAlertRule adds new rule and removes existing rule on second toggle', () => {
  const input = {
    channelId: 'radio',
    programKey: 'powere',
    title: 'Power English',
    startTime: '07:40',
  };

  const first = toggleAlertRule([], input);
  assert.equal(first.added, true);
  assert.equal(first.alerts.length, 1);
  assert.equal(first.rule.notify, true);
  assert.equal(first.rule.autoSwitch, false);

  const second = toggleAlertRule(first.alerts, input);
  assert.equal(second.added, false);
  assert.equal(second.alerts.length, 0);
});

test('computeUpcomingTriggers honors leadMinutes, firedAlerts, and specific vs any startTime', () => {
  const broadcastDateKey = '2026-12-15';
  const nowMs = scheduleSlotToEpochMs(broadcastDateKey, '07:30');

  const rules = [
    createAlertRule({
      channelId: 'radio',
      programKey: 'powere',
      title: 'Power English',
      startTime: '07:40',
      notify: true,
      autoSwitch: true,
    }),
    createAlertRule({
      channelId: 'iradio',
      programKey: 'easychina',
      title: '초급 중국어',
      startTime: null,
      notify: true,
    }),
  ];

  const schedulesByChannel = {
    radio: [
      { start: '07:00', programKey: 'startenglish', title: 'Start English' },
      { start: '07:40', programKey: 'powere', title: 'Power English' },
    ],
    iradio: [
      { start: '07:20', programKey: 'easychina', title: '초급 중국어' },
      { start: '19:20', programKey: 'easychina', title: '초급 중국어' },
    ],
  };

  const triggers = computeUpcomingTriggers({
    rules,
    schedulesByChannel,
    broadcastDateKey,
    leadMinutes: 3,
    firedAlerts: {},
    nowMs,
  });

  // 07:20 slot already passed at 07:30 -> skipped; 07:40 (trigger 07:37) and 19:20 (trigger 19:17) remain
  assert.equal(triggers.length, 2);
  assert.equal(triggers[0].slot.start, '07:40');
  assert.equal(triggers[0].when, scheduleSlotToEpochMs(broadcastDateKey, '07:37'));
  assert.equal(triggers[1].slot.start, '19:20');

  // If 07:40 already fired, only 19:20 remains
  const afterFired = computeUpcomingTriggers({
    rules,
    schedulesByChannel,
    broadcastDateKey,
    leadMinutes: 3,
    firedAlerts: { [triggers[0].firedKey]: nowMs },
    nowMs,
  });
  assert.equal(afterFired.length, 1);
  assert.equal(afterFired[0].slot.start, '19:20');
});

test('shouldAutoSwitch respects rule flags, active playback state, and autoSwitchMode', () => {
  const rule = createAlertRule({
    channelId: 'iradio',
    programKey: 'easyjapan',
    title: '야사시이 초급 일본어',
    autoSwitch: true,
  });

  assert.equal(
    shouldAutoSwitch({
      rule,
      alertSettings: { autoSwitchMode: 'playing_only' },
      isPlaying: true,
      currentChannelId: 'radio',
    }),
    true,
  );

  // Already playing the target channel -> no switch needed
  assert.equal(
    shouldAutoSwitch({
      rule,
      alertSettings: { autoSwitchMode: 'playing_only' },
      isPlaying: true,
      currentChannelId: 'iradio',
    }),
    false,
  );

  // Idle player: playing_only -> false, always -> true
  assert.equal(
    shouldAutoSwitch({
      rule,
      alertSettings: { autoSwitchMode: 'playing_only' },
      isPlaying: false,
      currentChannelId: null,
    }),
    false,
  );
  assert.equal(
    shouldAutoSwitch({
      rule,
      alertSettings: { autoSwitchMode: 'always' },
      isPlaying: false,
      currentChannelId: null,
    }),
    true,
  );
});

test('pruneFiredAlerts retains yesterday and today only', () => {
  const pruned = pruneFiredAlerts(
    {
      '2026-12-12::a::07:00': 1,
      '2026-12-14::b::07:00': 2,
      '2026-12-15::c::07:00': 3,
    },
    '2026-12-15',
  );
  assert.deepEqual(Object.keys(pruned), ['2026-12-14::b::07:00', '2026-12-15::c::07:00']);
});

test('sortAlertRules orders by EBS broadcast day time (05:00..28:59), then channel, then title, with any-time last', () => {
  assert.equal(getAlertSortMinutes('05:00'), 300);
  assert.equal(getAlertSortMinutes('23:50'), 1430);
  assert.equal(getAlertSortMinutes('00:20'), 1460);
  assert.equal(getAlertSortMinutes('25:20'), 1520);
  assert.equal(getAlertSortMinutes(null), Number.POSITIVE_INFINITY);

  const input = [
    createAlertRule({ channelId: 'iradio', programKey: 'anyprog', title: '모든 시간 방송', startTime: null }),
    createAlertRule({ channelId: 'radio', programKey: 'late', title: '심야 방송', startTime: '25:20' }),
    createAlertRule({ channelId: 'iradio', programKey: 'evening', title: '저녁 중국어', startTime: '19:20' }),
    createAlertRule({ channelId: 'iradio', programKey: 'jp', title: '초급 일본어', startTime: '07:40' }),
    createAlertRule({ channelId: 'radio', programKey: 'midnight', title: '자정 영어', startTime: '00:20' }),
    createAlertRule({ channelId: 'radio', programKey: 'powere', title: 'Power English', startTime: '07:40' }),
    createAlertRule({ channelId: 'radio', programKey: 'early', title: 'Start English', startTime: '05:00' }),
  ];
  const snapshotBefore = input.map((r) => r.id);

  const sorted = sortAlertRules(input);

  // Original input array is not mutated
  assert.deepEqual(input.map((r) => r.id), snapshotBefore);

  assert.deepEqual(
    sorted.map((r) => `${r.channelId}:${r.startTime || 'any'}:${r.programKey}`),
    [
      'radio:05:00:early',
      'radio:07:40:powere',
      'iradio:07:40:jp',
      'iradio:19:20:evening',
      'radio:00:20:midnight',
      'radio:25:20:late',
      'iradio:any:anyprog',
    ],
  );
});

test('toggleAlertRule keeps alerts sorted by broadcast time when adding out of order', () => {
  let alerts = [];
  alerts = toggleAlertRule(alerts, {
    channelId: 'radio',
    programKey: 'morning',
    title: '모닝 스페셜',
    startTime: '08:00',
  }).alerts;
  alerts = toggleAlertRule(alerts, {
    channelId: 'iradio',
    programKey: 'night',
    title: '심야 어학',
    startTime: '24:20',
  }).alerts;
  alerts = toggleAlertRule(alerts, {
    channelId: 'radio',
    programKey: 'start',
    title: 'Start English',
    startTime: '07:00',
  }).alerts;

  assert.deepEqual(
    alerts.map((r) => r.startTime),
    ['07:00', '08:00', '24:20'],
  );
});

test('createAlertRule and toggleAlertRule preserve endTime without changing rule IDs', () => {
  const withEnd = toggleAlertRule([], {
    channelId: 'radio',
    programKey: 'powere',
    title: 'Power English',
    startTime: '07:40',
    endTime: '08:00',
  });
  assert.equal(withEnd.added, true);
  assert.equal(withEnd.rule.endTime, '08:00');
  assert.equal(withEnd.rule.id, 'radio::powere::07:40');

  // Toggling off matches legacy ID even if endTime is omitted
  const removed = toggleAlertRule(withEnd.alerts, {
    channelId: 'radio',
    programKey: 'powere',
    title: 'Power English',
    startTime: '07:40',
  });
  assert.equal(removed.added, false);
  assert.equal(removed.alerts.length, 0);
});

test('resolveAlertEndTime uses live schedule match and falls back to saved endTime', () => {
  const schedulesByChannel = {
    radio: [
      { start: '07:40', end: '08:00', startMinutes: 460, programKey: 'powere', title: 'Power English' },
      { start: '25:20', end: '28:00', startMinutes: 1520, programKey: 'night', title: '심야 영어' },
    ],
  };

  // Legacy rule without endTime resolves from today's schedule
  const legacyRule = createAlertRule({
    channelId: 'radio',
    programKey: 'powere',
    title: 'Power English',
    startTime: '07:40',
  });
  assert.equal(legacyRule.endTime, null);
  assert.equal(resolveAlertEndTime(legacyRule, schedulesByChannel), '08:00');

  // Wrapped late-night startTime from API ("01:20") resolves against "25:20" slot
  const wrappedRule = createAlertRule({
    channelId: 'radio',
    programKey: 'night',
    title: '심야 영어',
    startTime: '01:20',
  });
  assert.equal(resolveAlertEndTime(wrappedRule, schedulesByChannel), '28:00');

  // Live schedule takes precedence over stored endTime if broadcast duration changed
  const updatedRule = createAlertRule({
    channelId: 'radio',
    programKey: 'powere',
    title: 'Power English',
    startTime: '07:40',
    endTime: '07:55',
  });
  assert.equal(resolveAlertEndTime(updatedRule, schedulesByChannel), '08:00');

  // Falls back to stored endTime when program is not in today's schedule (e.g., weekend)
  const weekdayOnlyRule = createAlertRule({
    channelId: 'iradio',
    programKey: 'easychina',
    title: '초급 중국어',
    startTime: '07:20',
    endTime: '07:38',
  });
  assert.equal(resolveAlertEndTime(weekdayOnlyRule, schedulesByChannel), '07:38');

  // Any-time rule (startTime: null) never displays an endTime
  const anyTimeRule = createAlertRule({
    channelId: 'radio',
    programKey: 'powere',
    title: 'Power English',
    startTime: null,
    endTime: '08:00',
  });
  assert.equal(resolveAlertEndTime(anyTimeRule, schedulesByChannel), null);
});

test('filterAlertsForSchedule shows only alerts scheduled in today schedules across channels', () => {
  const weekdaySchedules = {
    radio: [
      { start: '07:40', end: '08:00', startMinutes: 460, programKey: 'powere', title: 'Power English' },
      { start: '25:20', end: '28:00', startMinutes: 1520, programKey: 'night', title: '심야 영어' },
    ],
    iradio: [
      { start: '07:20', end: '07:38', startMinutes: 440, programKey: 'easychina', title: '초급 중국어' },
      { start: '19:20', end: '19:38', startMinutes: 1160, programKey: 'easyjapan', title: '초급 일본어' },
    ],
  };

  const weekendSchedules = {
    radio: [
      { start: '08:00', end: '09:00', startMinutes: 480, programKey: 'weekendspecial', title: '주말 특집 영어' },
    ],
    iradio: [
      { start: '19:20', end: '19:38', startMinutes: 1160, programKey: 'easyjapan', title: '초급 일본어' },
    ],
  };

  const rules = [
    createAlertRule({
      channelId: 'radio',
      programKey: 'night',
      title: '심야 영어',
      startTime: '01:20', // wrapped late-night startTime from nowPlaying API
      notify: true,
    }),
    createAlertRule({
      channelId: 'radio',
      programKey: 'weekendspecial',
      title: '주말 특집 영어',
      startTime: '08:00',
      notify: true,
    }),
    createAlertRule({
      channelId: 'radio',
      programKey: 'powere',
      title: 'Power English',
      startTime: '07:40',
      notify: false, // disabled toggles still stay visible if scheduled today
      autoSwitch: false,
      enabled: false,
    }),
    createAlertRule({
      channelId: 'iradio',
      programKey: 'easychina',
      title: '초급 중국어',
      startTime: '07:20',
      notify: true,
    }),
    createAlertRule({
      channelId: 'iradio',
      programKey: 'easyjapan',
      title: '초급 일본어',
      startTime: null, // any-time rule
      notify: true,
    }),
    createAlertRule({
      channelId: 'iradio',
      programKey: 'powere',
      title: '다른 시간 Power English',
      startTime: '10:00',
      notify: true,
    }),
  ];

  // Weekday: easychina (07:20), powere (07:40, even though toggles off), night (01:20 -> 25:20), easyjapan (any)
  const weekdayFiltered = filterAlertsForSchedule(rules, weekdaySchedules);
  assert.deepEqual(
    weekdayFiltered.map((r) => `${r.channelId}:${r.programKey}:${r.startTime || 'any'}`),
    [
      'iradio:easychina:07:20',
      'radio:powere:07:40',
      'radio:night:01:20',
      'iradio:easyjapan:any',
    ],
  );

  // Weekend: weekendspecial (08:00) and easyjapan (any) only
  const weekendFiltered = filterAlertsForSchedule(rules, weekendSchedules);
  assert.deepEqual(
    weekendFiltered.map((r) => `${r.channelId}:${r.programKey}:${r.startTime || 'any'}`),
    [
      'radio:weekendspecial:08:00',
      'iradio:easyjapan:any',
    ],
  );

  // Missing or empty schedules filter out rules cleanly
  assert.deepEqual(filterAlertsForSchedule(rules, {}), []);
  assert.deepEqual(filterAlertsForSchedule([], weekdaySchedules), []);
  assert.equal(findMatchingSlotForRule(rules[0], weekdaySchedules)?.start, '25:20');
  assert.equal(findMatchingSlotForRule(rules[1], weekdaySchedules), null);
});

test('computeUpcomingTriggers matches wrapped late-night rule startTime against >=24:00 schedule slot', () => {
  const broadcastDateKey = '2026-12-21';
  const nowMs = scheduleSlotToEpochMs(broadcastDateKey, '25:00');
  const rules = [
    createAlertRule({
      channelId: 'radio',
      programKey: 'night',
      title: '심야 영어',
      startTime: '01:20',
      notify: true,
    }),
  ];
  const schedulesByChannel = {
    radio: [{ start: '25:20', end: '28:00', startMinutes: 1520, programKey: 'night', title: '심야 영어' }],
  };

  const triggers = computeUpcomingTriggers({
    rules,
    schedulesByChannel,
    broadcastDateKey,
    leadMinutes: 5,
    firedAlerts: {},
    nowMs,
  });

  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].slot.start, '25:20');
  assert.equal(triggers[0].when, scheduleSlotToEpochMs(broadcastDateKey, '25:15'));
});

test('isAlertRuleOnAir detects currently airing programs across channels, wrapped late-night slots, and any-time rules', () => {
  const broadcastDateKey = '2026-12-22';
  const schedulesByChannel = {
    radio: [
      { start: '07:40', end: '08:00', startMinutes: 460, endMinutes: 480, programKey: 'powere', title: 'Power English' },
      { start: '08:00', end: '09:00', startMinutes: 480, endMinutes: 540, programKey: 'morning', title: '모닝 스페셜' },
      { start: '23:40', end: '24:00', startMinutes: 1420, endMinutes: 1440, programKey: 'midnight', title: '자정 전 영어' },
      { start: '25:20', end: '28:00', startMinutes: 1520, endMinutes: 1680, programKey: 'night', title: '심야 영어' },
      { start: '28:00', end: null, startMinutes: 1680, endMinutes: 1740, programKey: 'offair', title: '정파3' },
    ],
    iradio: [
      { start: '07:20', end: '07:38', startMinutes: 440, endMinutes: 458, programKey: 'easychina', title: '초급 중국어' },
      { start: '08:00', end: '08:18', startMinutes: 480, endMinutes: 498, programKey: 'easywriting', title: 'Easy Writing' },
      { start: '08:20', end: '08:38', startMinutes: 500, endMinutes: 518, programKey: 'mouth', title: '입이 트이는 영어' },
      { start: '19:20', end: '19:38', startMinutes: 1160, endMinutes: 1178, programKey: 'easychina', title: '초급 중국어' },
    ],
  };

  const fmPowere = createAlertRule({ channelId: 'radio', programKey: 'powere', title: 'Power English', startTime: '07:40' });
  const fmMorning = createAlertRule({ channelId: 'radio', programKey: 'morning', title: '모닝 스페셜', startTime: '08:00', notify: false, enabled: false });
  const fmMidnight = createAlertRule({ channelId: 'radio', programKey: 'midnight', title: '자정 전 영어', startTime: '23:40' });
  const fmNightWrapped = createAlertRule({ channelId: 'radio', programKey: 'night', title: '심야 영어', startTime: '01:20' });
  const fmLastSlot = createAlertRule({ channelId: 'radio', programKey: 'offair', title: '정파3', startTime: '28:00' });
  const irWriting = createAlertRule({ channelId: 'iradio', programKey: 'easywriting', title: 'Easy Writing', startTime: '08:00' });
  const irMouth = createAlertRule({ channelId: 'iradio', programKey: 'mouth', title: '입이 트이는 영어', startTime: '08:20' });
  const irAnyChina = createAlertRule({ channelId: 'iradio', programKey: 'easychina', title: '초급 중국어', startTime: null });

  // Boundary: 07:39 -> neither Power English nor morning
  const t0739 = scheduleSlotToEpochMs(broadcastDateKey, '07:39');
  assert.equal(isAlertRuleOnAir(fmPowere, schedulesByChannel, t0739), false);

  // Exact start 07:40 -> Power English is on air
  const t0740 = scheduleSlotToEpochMs(broadcastDateKey, '07:40');
  assert.equal(isAlertRuleOnAir(fmPowere, schedulesByChannel, t0740), true);
  assert.equal(isAlertRuleOnAir(fmMorning, schedulesByChannel, t0740), false);

  // Exact end 08:00 -> Power English ended; BOTH FM 모닝 스페셜 (even if toggles disabled) and 반디 Easy Writing are on air
  const t0800 = scheduleSlotToEpochMs(broadcastDateKey, '08:00');
  assert.equal(isAlertRuleOnAir(fmPowere, schedulesByChannel, t0800), false);
  assert.equal(isAlertRuleOnAir(fmMorning, schedulesByChannel, t0800), true);
  assert.equal(isAlertRuleOnAir(irWriting, schedulesByChannel, t0800), true);

  // 08:18 (campaign gap on Bandi) -> Easy Writing ended, 입이 트이는 영어 not started, FM 모닝 스페셜 still on air
  const t0818 = scheduleSlotToEpochMs(broadcastDateKey, '08:18');
  assert.equal(isAlertRuleOnAir(fmMorning, schedulesByChannel, t0818), true);
  assert.equal(isAlertRuleOnAir(irWriting, schedulesByChannel, t0818), false);
  assert.equal(isAlertRuleOnAir(irMouth, schedulesByChannel, t0818), false);

  // 08:25 -> BOTH FM 모닝 스페셜 and 반디 입이 트이는 영어 are on air
  const t0825 = scheduleSlotToEpochMs(broadcastDateKey, '08:25');
  assert.equal(isAlertRuleOnAir(fmMorning, schedulesByChannel, t0825), true);
  assert.equal(isAlertRuleOnAir(irMouth, schedulesByChannel, t0825), true);

  // Any-time rule matches BOTH morning (07:20) and evening rebroadcast (19:20) slots
  assert.equal(findMatchingSlotsForRule(irAnyChina, schedulesByChannel).length, 2);
  assert.equal(isAlertRuleOnAir(irAnyChina, schedulesByChannel, scheduleSlotToEpochMs(broadcastDateKey, '07:25')), true);
  assert.equal(isAlertRuleOnAir(irAnyChina, schedulesByChannel, scheduleSlotToEpochMs(broadcastDateKey, '12:00')), false);
  assert.equal(isAlertRuleOnAir(irAnyChina, schedulesByChannel, scheduleSlotToEpochMs(broadcastDateKey, '19:25')), true);

  // Midnight boundary and late-night wrapped startTime ("01:20" matching "25:20")
  assert.equal(isAlertRuleOnAir(fmMidnight, schedulesByChannel, scheduleSlotToEpochMs(broadcastDateKey, '23:55')), true);
  assert.equal(isAlertRuleOnAir(fmMidnight, schedulesByChannel, scheduleSlotToEpochMs(broadcastDateKey, '24:00')), false);
  assert.equal(isAlertRuleOnAir(fmNightWrapped, schedulesByChannel, scheduleSlotToEpochMs(broadcastDateKey, '25:30')), true);
  assert.equal(isAlertRuleOnAir(fmNightWrapped, schedulesByChannel, scheduleSlotToEpochMs(broadcastDateKey, '28:00')), false);
  assert.equal(isAlertRuleOnAir(fmLastSlot, schedulesByChannel, scheduleSlotToEpochMs(broadcastDateKey, '28:30')), true);

  // Missing schedule returns false cleanly
  assert.equal(isAlertRuleOnAir(fmPowere, {}, t0740), false);
});

test('findCurrentTimeLineIndex positions current-time indicator chronologically across broadcast day', () => {
  const broadcastDateKey = '2026-12-22';
  const sortedAlerts = sortAlertRules([
    createAlertRule({ channelId: 'radio', programKey: 'powere', title: 'Power English', startTime: '07:40' }),
    createAlertRule({ channelId: 'radio', programKey: 'morning', title: '모닝 스페셜', startTime: '08:00' }),
    createAlertRule({ channelId: 'iradio', programKey: 'easywriting', title: 'Easy Writing', startTime: '08:00' }),
    createAlertRule({ channelId: 'iradio', programKey: 'mouth', title: '입이 트이는 영어', startTime: '08:20' }),
    createAlertRule({ channelId: 'radio', programKey: 'night', title: '심야 영어', startTime: '01:20' }),
    createAlertRule({ channelId: 'iradio', programKey: 'easychina', title: '초급 중국어', startTime: null }),
  ]);

  assert.equal(findCurrentTimeLineIndex([], scheduleSlotToEpochMs(broadcastDateKey, '08:00')), -1);

  // Before first alert -> top (index 0)
  assert.equal(findCurrentTimeLineIndex(sortedAlerts, scheduleSlotToEpochMs(broadcastDateKey, '06:30')), 0);
  assert.equal(findCurrentTimeLineIndex(sortedAlerts, scheduleSlotToEpochMs(broadcastDateKey, '07:39')), 0);

  // At 07:40 (start of first alert) and 07:50 -> between 07:40 (idx 0) and 08:00 (idx 1)
  assert.equal(findCurrentTimeLineIndex(sortedAlerts, scheduleSlotToEpochMs(broadcastDateKey, '07:40')), 1);
  assert.equal(findCurrentTimeLineIndex(sortedAlerts, scheduleSlotToEpochMs(broadcastDateKey, '07:50')), 1);

  // At 08:00 and 08:15 -> after BOTH 08:00 alerts (FM & Bandi), before 08:20 (idx 3)
  assert.equal(findCurrentTimeLineIndex(sortedAlerts, scheduleSlotToEpochMs(broadcastDateKey, '08:00')), 3);
  assert.equal(findCurrentTimeLineIndex(sortedAlerts, scheduleSlotToEpochMs(broadcastDateKey, '08:15')), 3);

  // At 08:25 -> after 08:20 (idx 3), before wrapped late-night 01:20 (idx 4)
  assert.equal(findCurrentTimeLineIndex(sortedAlerts, scheduleSlotToEpochMs(broadcastDateKey, '08:25')), 4);

  // At 23:55 -> still before wrapped late-night 01:20 (idx 4)
  assert.equal(findCurrentTimeLineIndex(sortedAlerts, scheduleSlotToEpochMs(broadcastDateKey, '23:55')), 4);

  // At 01:25 next calendar day (25:25 broadcast time) -> after 01:20 (idx 4), before any-time rule (idx 5)
  assert.equal(findCurrentTimeLineIndex(sortedAlerts, scheduleSlotToEpochMs(broadcastDateKey, '25:25')), 5);

  // Without any-time rules, after last timed alert -> alerts.length (bottom of list)
  const timedOnly = sortedAlerts.filter((r) => r.startTime !== null);
  assert.equal(findCurrentTimeLineIndex(timedOnly, scheduleSlotToEpochMs(broadcastDateKey, '26:00')), timedOnly.length);

  // Any-time-only list -> index 0
  const anyOnly = sortedAlerts.filter((r) => r.startTime === null);
  assert.equal(findCurrentTimeLineIndex(anyOnly, scheduleSlotToEpochMs(broadcastDateKey, '12:00')), 0);
});

test('findOverlappingAlerts flags cross-channel, partial, midnight-crossing, and any-time overlaps while ignoring back-to-back slots', () => {
  const schedulesByChannel = {
    radio: [
      { start: '07:40', end: '08:00', startMinutes: 460, endMinutes: 480, programKey: 'powere', title: 'Power English' },
      { start: '08:00', end: '09:00', startMinutes: 480, endMinutes: 540, programKey: 'morning', title: '모닝 스페셜' },
      { start: '19:00', end: '20:00', startMinutes: 1140, endMinutes: 1200, programKey: 'evening', title: '저녁 영어' },
      { start: '23:40', end: '24:20', startMinutes: 1420, endMinutes: 1460, programKey: 'latefm', title: '심야 FM' },
    ],
    iradio: [
      { start: '07:20', end: '07:38', startMinutes: 440, endMinutes: 458, programKey: 'easychina', title: '초급 중국어' },
      { start: '08:00', end: '08:18', startMinutes: 480, endMinutes: 498, programKey: 'easywriting', title: 'Easy Writing' },
      { start: '08:20', end: '08:38', startMinutes: 500, endMinutes: 518, programKey: 'mouth', title: '입이 트이는 영어' },
      { start: '19:20', end: '19:38', startMinutes: 1160, endMinutes: 1178, programKey: 'easychina', title: '초급 중국어' },
      { start: '24:00', end: '24:20', startMinutes: 1440, endMinutes: 1460, programKey: 'latebandi', title: '자정 반디' },
    ],
  };

  const fmPowere = createAlertRule({ channelId: 'radio', programKey: 'powere', title: 'Power English', startTime: '07:40' });
  const fmMorning = createAlertRule({ channelId: 'radio', programKey: 'morning', title: '모닝 스페셜', startTime: '08:00' });
  const irWriting = createAlertRule({ channelId: 'iradio', programKey: 'easywriting', title: 'Easy Writing', startTime: '08:00' });
  const irMouth = createAlertRule({ channelId: 'iradio', programKey: 'mouth', title: '입이 트이는 영어', startTime: '08:20' });
  const fmEvening = createAlertRule({ channelId: 'radio', programKey: 'evening', title: '저녁 영어', startTime: '19:00' });
  const irAnyChina = createAlertRule({ channelId: 'iradio', programKey: 'easychina', title: '초급 중국어', startTime: null });
  const fmLate = createAlertRule({ channelId: 'radio', programKey: 'latefm', title: '심야 FM', startTime: '23:40' });
  const irLateWrapped = createAlertRule({ channelId: 'iradio', programKey: 'latebandi', title: '자정 반디', startTime: '00:00' });

  const alerts = sortAlertRules([
    fmPowere,
    fmMorning,
    irWriting,
    irMouth,
    fmEvening,
    irAnyChina,
    fmLate,
    irLateWrapped,
  ]);

  const conflicts = findOverlappingAlerts(alerts, schedulesByChannel);

  // Back-to-back 07:40~08:00 and 08:00~09:00 do NOT overlap
  assert.equal(conflicts.has(fmPowere.id), false);

  // FM 08:00~09:00 overlaps BOTH 반디 08:00~08:18 and 반디 08:20~08:38
  assert.deepEqual(
    conflicts.get(fmMorning.id).map((r) => r.id),
    [irWriting.id, irMouth.id],
  );
  // Bandi 08:00~08:18 and 08:20~08:38 each overlap only FM 08:00~09:00 (not each other)
  assert.deepEqual(conflicts.get(irWriting.id).map((r) => r.id), [fmMorning.id]);
  assert.deepEqual(conflicts.get(irMouth.id).map((r) => r.id), [fmMorning.id]);

  // Any-time rule (07:20 & 19:20) overlaps FM 19:00~20:00 via its evening slot
  assert.deepEqual(conflicts.get(fmEvening.id).map((r) => r.id), [irAnyChina.id]);
  assert.deepEqual(conflicts.get(irAnyChina.id).map((r) => r.id), [fmEvening.id]);

  // Midnight-crossing FM 23:40~24:20 overlaps wrapped Bandi 00:00~00:20
  assert.deepEqual(conflicts.get(fmLate.id).map((r) => r.id), [irLateWrapped.id]);
  assert.deepEqual(conflicts.get(irLateWrapped.id).map((r) => r.id), [fmLate.id]);

  // Adjacent midnight boundary (23:40~24:00 vs 00:00~00:20) does NOT overlap
  const noMidnightOverlap = findOverlappingAlerts(
    [
      createAlertRule({ channelId: 'radio', programKey: 'a', title: 'A', startTime: '23:40', endTime: '24:00' }),
      createAlertRule({ channelId: 'iradio', programKey: 'b', title: 'B', startTime: '00:00', endTime: '00:20' }),
    ],
    null,
  );
  assert.equal(noMidnightOverlap.size, 0);

  // Empty / single-item lists return empty map
  assert.equal(findOverlappingAlerts([], schedulesByChannel).size, 0);
  assert.equal(findOverlappingAlerts([fmMorning], schedulesByChannel).size, 0);
});
