import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeUpcomingTriggers,
  createAlertRule,
  pruneFiredAlerts,
  shouldAutoSwitch,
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
