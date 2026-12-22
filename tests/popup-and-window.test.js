import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MESSAGE_TYPES, POPOUT_WINDOW_SIZE, SESSION_KEYS, STORAGE_KEYS, TARGETS } from '../src/shared/constants.js';
import { openTab, windowsCreate, windowsGet, windowsUpdate } from '../src/shared/browser-api.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

function createMockChrome({ initialLocal = {}, initialSession = {}, offscreenState = null } = {}) {
  const localStore = { ...initialLocal };
  const sessionStore = { ...initialSession };
  const listeners = {
    onMessage: [],
    onWindowRemoved: [],
  };
  const createdWindows = [];
  const updatedWindows = [];
  const openWindows = new Map();
  const sentMessages = [];
  let nextWinId = 100;

  const chromeMock = {
    runtime: {
      lastError: null,
      getURL: (path) => `chrome-extension://test-ext-id/${path}`,
      getContexts: async () => (offscreenState ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : []),
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: { addListener: (fn) => listeners.onMessage.push(fn) },
      sendMessage: (msg, cb) => {
        sentMessages.push(msg);
        if (msg?.target === TARGETS.OFFSCREEN && msg.type === MESSAGE_TYPES.OFFSCREEN_GET_STATE) {
          cb?.({ state: offscreenState });
          return;
        }
        cb?.({ ok: true });
      },
    },
    offscreen: {
      hasDocument: async () => Boolean(offscreenState),
      createDocument: async () => {},
    },
    storage: {
      local: {
        get: (keys, cb) => {
          const out = {};
          for (const [k, defVal] of Object.entries(keys)) {
            out[k] = k in localStore ? localStore[k] : defVal;
          }
          cb(out);
        },
        set: (items, cb) => {
          Object.assign(localStore, items);
          cb?.();
        },
      },
      session: {
        get: (keys, cb) => {
          const out = {};
          for (const [k, defVal] of Object.entries(keys)) {
            out[k] = k in sessionStore ? sessionStore[k] : defVal;
          }
          cb(out);
        },
        set: (items, cb) => {
          Object.assign(sessionStore, items);
          cb?.();
        },
      },
    },
    alarms: {
      create: () => {},
      clear: (_name, cb) => cb?.(true),
      getAll: (cb) => cb?.([]),
      onAlarm: { addListener: () => {} },
    },
    notifications: {
      create: (_id, _opts, cb) => cb?.('notif-1'),
      clear: (_id, cb) => cb?.(true),
      onClicked: { addListener: () => {} },
      onButtonClicked: { addListener: () => {} },
    },
    action: {
      setBadgeText: async () => {},
      setBadgeBackgroundColor: async () => {},
      setTitle: async () => {},
    },
    commands: {
      onCommand: { addListener: () => {} },
    },
    tabs: {
      create: (opts, cb) => {
        cb({ id: 55, windowId: 7, url: opts.url });
      },
    },
    windows: {
      create: (opts, cb) => {
        const win = { id: nextWinId++, state: 'normal', ...opts };
        openWindows.set(win.id, win);
        createdWindows.push(win);
        cb(win);
      },
      get: (id, cb) => {
        const win = openWindows.get(id);
        if (!win) {
          chromeMock.runtime.lastError = { message: `No window with id: ${id}.` };
          cb(undefined);
          chromeMock.runtime.lastError = null;
          return;
        }
        cb(win);
      },
      update: (id, info, cb) => {
        const win = openWindows.get(id);
        if (!win) {
          chromeMock.runtime.lastError = { message: `No window with id: ${id}.` };
          cb(undefined);
          chromeMock.runtime.lastError = null;
          return;
        }
        Object.assign(win, info);
        updatedWindows.push({ id, info });
        cb(win);
      },
      onRemoved: {
        addListener: (fn) => listeners.onWindowRemoved.push(fn),
      },
    },
  };

  function dispatchBgMessage(type, payload = {}) {
    return new Promise((resolveMsg) => {
      for (const listener of listeners.onMessage) {
        listener({ target: TARGETS.BACKGROUND, type, payload }, {}, (res) => resolveMsg(res));
      }
    });
  }

  return {
    chromeMock,
    localStore,
    sessionStore,
    listeners,
    createdWindows,
    updatedWindows,
    openWindows,
    sentMessages,
    dispatchBgMessage,
    setOffscreenState(next) {
      offscreenState = next;
    },
  };
}

test('popup markup, CSS layout, and script invariants hold', () => {
  const html = readFileSync(join(ROOT, 'src/popup/popup.html'), 'utf8');
  const css = readFileSync(join(ROOT, 'src/popup/popup.css'), 'utf8');
  const js = readFileSync(join(ROOT, 'src/popup/popup.js'), 'utf8');

  // Popout button exists and popup defaults to data-view="popup"
  assert.match(html, /data-view="popup"/);
  assert.match(html, /id="btn-popout"/);

  // [hidden] rule prevents flex elements (#error-banner, #campaign-filter-wrap, hidden tab panels) from leaking height
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;/);
  // Popup caps strictly at 600px with no outer scroll; window mode fills viewport
  assert.match(css, /html\[data-view='popup'\][\s\S]*?height:\s*600px;[\s\S]*?overflow:\s*hidden;/);
  assert.match(css, /html\[data-view='window'\][\s\S]*?width:\s*100%;[\s\S]*?height:\s*100%;/);

  // Channel tab clicks in popup.js must NOT call SWITCH_CHANNEL
  assert.equal(js.includes('MESSAGE_TYPES.SWITCH_CHANNEL'), false);
  assert.equal(js.includes('MESSAGE_TYPES.OPEN_POPOUT_WINDOW'), true);
  assert.equal(js.includes('scrollScheduleRowIntoView'), true);

  // Schedule, alerts, and hero next-program rows display end times
  assert.match(css, /\.schedule-time-end\s*\{/);
  assert.equal(js.includes('formatCompactTimeRange'), true);
  assert.equal(js.includes('formatDisplayTimeRange'), true);
  assert.equal(js.includes('resolveAlertEndTime'), true);
  assert.equal(js.includes('schedule-time-end'), true);

  // Alerts tab filters to today's schedule without a toggle and shows weekday hint
  assert.match(html, /id="alerts-setting-hint"/);
  assert.match(css, /\.alerts-notice\s*\{/);
  assert.equal(js.includes('filterAlertsForSchedule'), true);
  assert.equal(js.includes('getKoreanWeekday'), true);

  // Alerts tab highlights currently airing programs, overlapping times, and renders a current-time indicator line
  assert.match(css, /\.alert-row\.is-current\s*\{/);
  assert.match(css, /\.alert-row\.is-overlap\s*\{/);
  assert.match(css, /\.alert-onair-tag\s*\{/);
  assert.match(css, /\.alert-overlap-tag\s*\{/);
  assert.match(css, /\.alerts-now-line\s*\{/);
  assert.equal(js.includes('isAlertRuleOnAir'), true);
  assert.equal(js.includes('findOverlappingAlerts'), true);
  assert.equal(js.includes('findCurrentTimeLineIndex'), true);
  assert.equal(js.includes('createAlertsNowLine'), true);
  assert.equal(js.includes('formatKstTime'), true);
  assert.equal(js.includes('alert-onair-tag'), true);
  assert.equal(js.includes('alert-overlap-tag'), true);
  assert.equal(js.includes('alerts-now-line'), true);
});

test('browser-api window helpers and openTab focus target window', async () => {
  const prevChrome = globalThis.chrome;
  const prevBrowser = globalThis.browser;
  const env = createMockChrome();
  env.openWindows.set(7, { id: 7, state: 'normal', focused: false });

  globalThis.chrome = env.chromeMock;
  delete globalThis.browser;

  try {
    const created = await windowsCreate({ url: 'https://example.com', type: 'popup', width: 420, height: 760 });
    assert.equal(created.id, 100);
    const fetched = await windowsGet(100);
    assert.equal(fetched.width, 420);
    const updated = await windowsUpdate(100, { focused: true });
    assert.equal(updated.focused, true);

    await openTab('https://www.ebs.co.kr/onair');
    assert.ok(env.updatedWindows.some((u) => u.id === 7 && u.info.focused === true));
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.browser = prevBrowser;
  }
});

test('background OPEN_POPOUT_WINDOW creates, reuses/focuses, and cleans up standalone window, and UPDATE_UI_PREFS protects active playback', async () => {
  const prevChrome = globalThis.chrome;
  const prevBrowser = globalThis.browser;
  const now = Date.now();
  const env = createMockChrome({
    initialLocal: {
      [STORAGE_KEYS.lastChannel]: 'radio',
      [STORAGE_KEYS.nowPlayingCache]: {
        radio: { title: 'Power English', fetchedAt: now },
        iradio: { title: '초급 일본어', fetchedAt: now },
      },
    },
    offscreenState: {
      status: 'playing',
      channelId: 'radio',
      volume: 0.85,
      muted: false,
      streamUrl: 'https://example.com/stream.m3u8',
      errorMessage: null,
    },
  });

  globalThis.chrome = env.chromeMock;
  delete globalThis.browser;

  try {
    await import(`../src/background/background.js?test=${Date.now()}`);

    // 1. First popout creates standalone window with selected channel/tab query params
    const first = await env.dispatchBgMessage(MESSAGE_TYPES.OPEN_POPOUT_WINDOW, {
      channelId: 'iradio',
      tab: 'alerts',
    });
    assert.equal(first.ok, true);
    assert.equal(first.data.reused, false);
    assert.equal(env.createdWindows.length, 1);
    assert.equal(env.createdWindows[0].type, 'popup');
    assert.equal(env.createdWindows[0].width, POPOUT_WINDOW_SIZE.width);
    assert.equal(env.createdWindows[0].height, POPOUT_WINDOW_SIZE.height);
    assert.match(env.createdWindows[0].url, /popup\/popup\.html\?mode=window&channel=iradio&tab=alerts$/);
    assert.equal(env.sessionStore[SESSION_KEYS.popoutWindowId], first.data.windowId);

    // 2. Second popout while minimized restores & focuses existing window instead of duplicating
    env.openWindows.get(first.data.windowId).state = 'minimized';
    const second = await env.dispatchBgMessage(MESSAGE_TYPES.OPEN_POPOUT_WINDOW, {
      channelId: 'radio',
      tab: 'schedule',
    });
    assert.equal(second.ok, true);
    assert.equal(second.data.reused, true);
    assert.equal(second.data.windowId, first.data.windowId);
    assert.equal(env.createdWindows.length, 1);
    assert.equal(env.openWindows.get(first.data.windowId).state, 'normal');
    assert.ok(
      env.sentMessages.some(
        (m) =>
          m?.target === TARGETS.POPUP &&
          m.type === MESSAGE_TYPES.SYNC_POPOUT_VIEW &&
          m.payload?.channelId === 'radio' &&
          m.payload?.tab === 'schedule',
      ),
    );

    // 3. Closing window clears tracked window ID and allows creating a new window
    env.openWindows.delete(first.data.windowId);
    for (const fn of env.listeners.onWindowRemoved) {
      fn(first.data.windowId);
    }
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.sessionStore[SESSION_KEYS.popoutWindowId], null);

    const third = await env.dispatchBgMessage(MESSAGE_TYPES.OPEN_POPOUT_WINDOW, {
      channelId: 'radio',
      tab: 'schedule',
    });
    assert.equal(third.ok, true);
    assert.equal(third.data.reused, false);
    assert.equal(env.createdWindows.length, 2);

    // 4. UPDATE_UI_PREFS with lastChannel while audio is PLAYING must NOT overwrite lastChannel or switch audio
    const whilePlaying = await env.dispatchBgMessage(MESSAGE_TYPES.UPDATE_UI_PREFS, {
      lastChannel: 'iradio',
    });
    assert.equal(whilePlaying.ok, true);
    assert.equal(env.localStore[STORAGE_KEYS.lastChannel], 'radio');
    assert.equal(whilePlaying.data.audio.channelId, 'radio');
    assert.equal(
      env.sentMessages.some((m) => m?.type === MESSAGE_TYPES.OFFSCREEN_PLAY),
      false,
    );

    // 5. UPDATE_UI_PREFS with lastChannel while audio is IDLE persists lastChannel without starting playback
    env.setOffscreenState(null);
    const whileIdle = await env.dispatchBgMessage(MESSAGE_TYPES.UPDATE_UI_PREFS, {
      lastChannel: 'iradio',
    });
    assert.equal(whileIdle.ok, true);
    assert.equal(env.localStore[STORAGE_KEYS.lastChannel], 'iradio');
    assert.equal(
      env.sentMessages.some((m) => m?.type === MESSAGE_TYPES.OFFSCREEN_PLAY),
      false,
    );

    // 6. syncProgramAlarms backfills missing endTime on legacy saved alerts
    const { syncProgramAlarms } = await import('../src/background/alert-scheduler.js');
    env.localStore[STORAGE_KEYS.alerts] = [
      {
        id: 'radio::powere::07:40',
        channelId: 'radio',
        programKey: 'powere',
        title: 'Power English',
        startTime: '07:40',
        homepageUrl: null,
        notify: true,
        autoSwitch: false,
        enabled: true,
        createdAt: now,
      },
    ];
    await syncProgramAlarms({
      getScheduleFn: async () => ({
        items: [
          {
            channelId: 'radio',
            start: '07:40',
            end: '08:00',
            startMinutes: 460,
            endMinutes: 480,
            programKey: 'powere',
            title: 'Power English',
          },
        ],
      }),
      nowMs: now,
    });
    assert.equal(env.localStore[STORAGE_KEYS.alerts][0].endTime, '08:00');

    // 7. Concurrent GET_SCHEDULE requests for radio and iradio preserve both channels in scheduleCache
    const prevFetch = globalThis.fetch;
    const makeScheduleHtml = (slug, title) => `
      <div class="mov_list_a1">
        <ul>
          <li>
            <div class="time"><span>07:40</span></div>
            <div class="tit"><p><strong><a href="https://home.ebs.co.kr/${slug}">${title}</a></strong></p></div>
          </li>
        </ul>
      </div>
    `;
    try {
      globalThis.fetch = async (url) => {
        const isIradio = String(url).includes('IRADIO');
        await new Promise((r) => setTimeout(r, isIradio ? 15 : 5));
        return {
          ok: true,
          text: async () =>
            isIradio
              ? makeScheduleHtml('easychina', '초급 중국어')
              : makeScheduleHtml('powere', 'Power English'),
        };
      };

      const [radioRes, iradioRes] = await Promise.all([
        env.dispatchBgMessage(MESSAGE_TYPES.GET_SCHEDULE, { channelId: 'radio', force: true }),
        env.dispatchBgMessage(MESSAGE_TYPES.GET_SCHEDULE, { channelId: 'iradio', force: true }),
      ]);
      assert.equal(radioRes.ok, true);
      assert.equal(iradioRes.ok, true);
      assert.equal(env.localStore[STORAGE_KEYS.scheduleCache].radio.items[0].programKey, 'powere');
      assert.equal(env.localStore[STORAGE_KEYS.scheduleCache].iradio.items[0].programKey, 'easychina');

      // 8. Non-forced GET_SCHEDULE falls back to stale same-day cache if network fails
      env.localStore[STORAGE_KEYS.scheduleCache].radio.fetchedAt = 0;
      globalThis.fetch = async () => {
        throw new Error('offline');
      };
      const fallbackRes = await env.dispatchBgMessage(MESSAGE_TYPES.GET_SCHEDULE, {
        channelId: 'radio',
        force: false,
      });
      assert.equal(fallbackRes.ok, true);
      assert.equal(fallbackRes.data.fromCache, true);
      assert.equal(fallbackRes.data.items[0].programKey, 'powere');
    } finally {
      globalThis.fetch = prevFetch;
    }
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.browser = prevBrowser;
  }
});
