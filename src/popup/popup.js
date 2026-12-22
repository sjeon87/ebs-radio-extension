import { CHANNELS, MESSAGE_TYPES, TARGETS } from '../shared/constants.js';
import { getApi, openTab, sendMessage } from '../shared/browser-api.js';
import {
  filterAlertsForSchedule,
  findCurrentTimeLineIndex,
  findMatchingRule,
  findOverlappingAlerts,
  isAlertRuleOnAir,
  resolveAlertEndTime,
} from '../shared/alerts.js';
import {
  findCurrentAndNextProgram,
  formatCompactTime,
  formatCompactTimeRange,
  formatCountdown,
  formatDisplayTimeRange,
  formatKstTime,
  getBroadcastDateKey,
  getBroadcastMinutes,
  getKoreanWeekday,
} from '../shared/time-utils.js';

const THEME_ORDER = ['system', 'light', 'dark'];
const THEME_ICONS = { system: '◐', light: '☀', dark: '☾' };
const THEME_LABELS = { system: '시스템 테마', light: '라이트 테마', dark: '다크 테마' };
const BUY_ME_A_COFFEE_URL = 'https://buymeacoffee.com/lungo';

const urlParams = new URLSearchParams(window.location.search);
const isWindowMode = urlParams.get('mode') === 'window';
const initialChannelParam = urlParams.get('channel');
const initialTabParam = urlParams.get('tab');

document.documentElement.setAttribute('data-view', isWindowMode ? 'window' : 'popup');

const state = {
  full: null,
  selectedChannel: 'radio',
  activeTab: 'schedule',
  sleepDrawerOpen: false,
  schedules: {},
  scheduleLoading: false,
  hasScrolledSchedule: {},
  hasScrolledAlerts: false,
  lastRenderedCurrentSlotKey: null,
  lastRenderedAlertsMinuteKey: null,
  lastBackgroundSyncAt: 0,
};

const els = {
  app: document.getElementById('app'),
  statusBadge: document.getElementById('status-badge'),
  btnSleepToggle: document.getElementById('btn-sleep-toggle'),
  sleepBadgeText: document.getElementById('sleep-badge-text'),
  btnRefresh: document.getElementById('btn-refresh'),
  btnTheme: document.getElementById('btn-theme'),
  themeIcon: document.getElementById('theme-icon'),
  btnPopout: document.getElementById('btn-popout'),
  cardRadio: document.getElementById('channel-card-radio'),
  cardIradio: document.getElementById('channel-card-iradio'),
  titleRadio: document.getElementById('channel-title-radio'),
  titleIradio: document.getElementById('channel-title-iradio'),
  heroThumb: document.getElementById('hero-thumb'),
  heroTitle: document.getElementById('hero-title'),
  heroSubtitle: document.getElementById('hero-subtitle'),
  heroTime: document.getElementById('hero-time'),
  heroHosts: document.getElementById('hero-hosts'),
  heroProgressFill: document.getElementById('hero-progress-fill'),
  heroNext: document.getElementById('hero-next'),
  heroRemaining: document.getElementById('hero-remaining'),
  btnHeroAlert: document.getElementById('btn-hero-alert'),
  btnHeroHome: document.getElementById('btn-hero-home'),
  errorBanner: document.getElementById('error-banner'),
  errorText: document.getElementById('error-text'),
  btnRetry: document.getElementById('btn-retry'),
  btnPlay: document.getElementById('btn-play'),
  playBtnIcon: document.getElementById('play-btn-icon'),
  playBtnLabel: document.getElementById('play-btn-label'),
  btnMute: document.getElementById('btn-mute'),
  muteIcon: document.getElementById('mute-icon'),
  volumeSlider: document.getElementById('volume-slider'),
  volumeLabel: document.getElementById('volume-label'),
  btnOnairWeb: document.getElementById('btn-onair-web'),
  sleepDrawer: document.getElementById('sleep-drawer'),
  sleepStatusText: document.getElementById('sleep-status-text'),
  tabBtnSchedule: document.getElementById('tab-btn-schedule'),
  tabBtnAlerts: document.getElementById('tab-btn-alerts'),
  alertsCountBadge: document.getElementById('alerts-count-badge'),
  panelSchedule: document.getElementById('panel-schedule'),
  panelAlerts: document.getElementById('panel-alerts'),
  scheduleChannelLabel: document.getElementById('schedule-channel-label'),
  scheduleDateLabel: document.getElementById('schedule-date-label'),
  campaignFilterWrap: document.getElementById('campaign-filter-wrap'),
  chkHideCampaigns: document.getElementById('chk-hide-campaigns'),
  btnJumpOnair: document.getElementById('btn-jump-onair'),
  scheduleList: document.getElementById('schedule-list'),
  selectLeadMinutes: document.getElementById('select-lead-minutes'),
  selectAutoswitchMode: document.getElementById('select-autoswitch-mode'),
  alertsSettingHint: document.getElementById('alerts-setting-hint'),
  btnTestNotif: document.getElementById('btn-test-notif'),
  alertsList: document.getElementById('alerts-list'),
  btnBmc: document.getElementById('btn-bmc'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2200);
}

async function callBg(type, payload = {}) {
  const res = await sendMessage({
    target: TARGETS.BACKGROUND,
    type,
    payload,
  });
  if (!res?.ok) {
    throw new Error(res?.error || '요청 처리 중 오류가 발생했습니다.');
  }
  return res.data;
}

function isAudioActive(audio) {
  return audio?.status === 'playing' || audio?.status === 'loading' || audio?.status === 'reconnecting';
}

function applyTheme(theme) {
  const val = THEME_ORDER.includes(theme) ? theme : 'system';
  document.documentElement.setAttribute('data-theme', val);
  els.themeIcon.textContent = THEME_ICONS[val];
  els.btnTheme.title = `테마 전환 (현재: ${THEME_LABELS[val]})`;
}

function renderStatusBadge(audio) {
  const status = audio?.status || 'idle';
  const ch = audio?.channelId ? CHANNELS[audio.channelId] : null;
  els.statusBadge.className = 'status-badge';
  if (status === 'playing') {
    els.statusBadge.classList.add('status-playing');
    els.statusBadge.textContent = ch ? `${ch.shortLabel} ON AIR` : 'ON AIR';
    els.statusBadge.title = ch ? `[${ch.name}] 청취 중` : '청취 중';
  } else if (status === 'loading' || status === 'reconnecting') {
    els.statusBadge.classList.add('status-loading');
    els.statusBadge.textContent = status === 'reconnecting' ? '재연결 중' : '연결 중';
    els.statusBadge.title = ch ? `[${ch.name}] 연결 중` : '연결 중';
  } else if (status === 'error') {
    els.statusBadge.classList.add('status-error');
    els.statusBadge.textContent = '연결 오류';
    els.statusBadge.title = audio?.errorMessage || '연결 오류';
  } else {
    els.statusBadge.classList.add('status-idle');
    els.statusBadge.textContent = '대기 중';
    els.statusBadge.title = '대기 중';
  }
}

function updateWindowTitle() {
  if (!isWindowMode) return;
  const audio = state.full?.audio;
  const ch = audio?.channelId ? CHANNELS[audio.channelId] : null;
  if (isAudioActive(audio) && ch) {
    const np = state.full?.nowPlaying?.[audio.channelId];
    if (audio.status === 'playing') {
      document.title = np?.title
        ? `${ch.shortLabel} · ${np.title} - EBS 라디오`
        : `${ch.name} - EBS 라디오`;
    } else {
      document.title = `${ch.name} 연결 중... - EBS 라디오`;
    }
  } else {
    document.title = 'EBS 라디오';
  }
}

function renderChannelCards() {
  const full = state.full;
  if (!full) return;

  const playingChannel = isAudioActive(full.audio) ? full.audio.channelId : null;
  const radioNp = full.nowPlaying?.radio;
  const iradioNp = full.nowPlaying?.iradio;

  els.titleRadio.textContent = radioNp?.title || 'EBS FM';
  els.titleIradio.textContent = iradioNp?.title || '반디 외국어 전문';

  els.cardRadio.classList.toggle('selected', state.selectedChannel === 'radio');
  els.cardIradio.classList.toggle('selected', state.selectedChannel === 'iradio');

  els.cardRadio.classList.toggle('live', playingChannel === 'radio');
  els.cardIradio.classList.toggle('live', playingChannel === 'iradio');

  els.app.setAttribute('data-channel', state.selectedChannel);
}

function renderHero() {
  const full = state.full;
  if (!full) return;

  const chId = state.selectedChannel;
  const ch = CHANNELS[chId];
  const np = full.nowPlaying?.[chId];
  const scheduleEntry = state.schedules[chId];
  const scheduleItems = scheduleEntry?.items || [];
  const timing = findCurrentAndNextProgram(scheduleItems, np, Date.now());

  const title = np?.title || timing.current?.title || ch.name;
  const subTitle = np?.subTitle || timing.current?.subTitle || ch.subtitle;
  const startStr = formatCompactTime(np?.start || timing.current?.start || '--:--').text;
  const endStr = formatCompactTime(np?.end || timing.current?.end || timing.next?.start || '--:--').text;
  const programKey = np?.programKey || timing.current?.programKey || chId;

  els.heroTitle.textContent = title;
  els.heroTitle.title = title;
  els.heroSubtitle.textContent = subTitle;
  els.heroSubtitle.title = subTitle;
  els.heroTime.textContent = `${startStr} ~ ${endStr}`;
  els.heroHosts.textContent = np?.hosts ? `진행: ${np.hosts}` : '';

  const thumbUrl = np?.thumbnailUrl || '../icons/icon128.png';
  if (els.heroThumb.dataset.src !== thumbUrl) {
    els.heroThumb.dataset.src = thumbUrl;
    els.heroThumb.src = thumbUrl;
  }

  els.heroProgressFill.style.width = `${timing.progressPercent}%`;
  if (timing.next) {
    const nextRange = formatCompactTimeRange(timing.next.start, timing.next.end);
    const nextText = `다음: ${nextRange.text} ${timing.next.title}`;
    els.heroNext.textContent = nextText;
    els.heroNext.title = nextText;
  } else {
    const fallbackText = scheduleItems.length > 0 ? '오늘 마지막 방송' : '편성표 로딩 중...';
    els.heroNext.textContent = fallbackText;
    els.heroNext.title = '';
  }
  els.heroRemaining.textContent =
    timing.remainingMs > 0 ? `${Math.ceil(timing.remainingMs / 60_000)}분 남음` : '';

  const matchedRule = findMatchingRule(full.alerts, chId, programKey, np?.start || timing.current?.start);
  els.btnHeroAlert.classList.toggle('alert-on', Boolean(matchedRule));
  els.btnHeroAlert.textContent = matchedRule?.autoSwitch ? '🔔⚡' : '🔔';
  els.btnHeroAlert.title = matchedRule
    ? '관심 방송 등록됨 (클릭하여 해제)'
    : '현재 방송 시작 알림 등록';

  const homeUrl = np?.homepageUrl || timing.current?.homepageUrl || ch.onairPageUrl;
  els.btnHeroHome.dataset.url = homeUrl;
}

function renderControls() {
  const full = state.full;
  if (!full) return;

  const audio = full.audio;
  const activeOnSelected = isAudioActive(audio) && audio.channelId === state.selectedChannel;

  els.btnPlay.classList.toggle('is-playing', activeOnSelected);
  if (audio.status === 'loading' && activeOnSelected) {
    els.playBtnIcon.textContent = '⏳';
    els.playBtnLabel.textContent = '연결 중';
  } else if (audio.status === 'reconnecting' && activeOnSelected) {
    els.playBtnIcon.textContent = '↻';
    els.playBtnLabel.textContent = '재연결';
  } else if (activeOnSelected) {
    els.playBtnIcon.textContent = '■';
    els.playBtnLabel.textContent = '정지하기';
  } else {
    els.playBtnIcon.textContent = '▶';
    els.playBtnLabel.textContent = isAudioActive(audio) ? '채널 전환' : '청취하기';
  }

  const volPct = Math.round((audio.volume ?? 0.85) * 100);
  if (document.activeElement !== els.volumeSlider) {
    els.volumeSlider.value = String(volPct);
  }
  els.volumeLabel.textContent = `${volPct}%`;
  els.muteIcon.textContent = audio.muted || volPct === 0 ? '🔇' : volPct < 45 ? '🔉' : '🔊';

  if (audio.status === 'error' && audio.errorMessage) {
    els.errorText.textContent = audio.errorMessage;
    els.errorBanner.hidden = false;
  } else {
    els.errorBanner.hidden = true;
  }
}

function renderSleepTimer() {
  const full = state.full;
  if (!full) return;

  const endMs = full.sleepTimerEnd;
  const now = Date.now();
  const active = Boolean(endMs && endMs > now);

  els.btnSleepToggle.classList.toggle('active', active);
  if (active) {
    const countdown = formatCountdown(endMs - now);
    els.sleepBadgeText.hidden = false;
    els.sleepBadgeText.textContent = countdown;
    els.sleepStatusText.textContent = `${countdown} 후 종료`;
  } else {
    els.sleepBadgeText.hidden = true;
    els.sleepBadgeText.textContent = '';
    els.sleepStatusText.textContent = '꺼짐';
  }

  const mode = active ? full.sleepTimerMode : null;
  els.sleepDrawer.querySelectorAll('.chip-btn').forEach((btn) => {
    const btnMode = btn.dataset.sleepMode || (btn.dataset.sleepMinutes ? `${btn.dataset.sleepMinutes}m` : null);
    btn.classList.toggle('active', Boolean(mode && btnMode === mode));
  });
}

function scrollElementIntoListCenter(listEl, targetEl, { smooth = false } = {}) {
  if (!listEl || !targetEl) return;
  const listRect = listEl.getBoundingClientRect();
  const targetRect = targetEl.getBoundingClientRect();
  const targetTop =
    listEl.scrollTop + (targetRect.top - listRect.top) - (listEl.clientHeight - targetRect.height) / 2;
  const clampedTop = Math.max(0, Math.min(targetTop, Math.max(0, listEl.scrollHeight - listEl.clientHeight)));
  if (smooth && typeof listEl.scrollTo === 'function') {
    listEl.scrollTo({ top: clampedTop, behavior: 'smooth' });
  } else {
    listEl.scrollTop = clampedTop;
  }
}

function scrollScheduleRowIntoView(rowEl, options = {}) {
  scrollElementIntoListCenter(els.scheduleList, rowEl, options);
}

function scrollAlertsTargetIntoView(targetEl, options = {}) {
  scrollElementIntoListCenter(els.alertsList, targetEl, options);
}

function formatOverlapTooltip(conflicts, schedulesByChannel) {
  if (!Array.isArray(conflicts) || conflicts.length === 0) return '';
  const items = conflicts.map((other) => {
    const chLabel = CHANNELS[other.channelId]?.badgeText || other.channelId;
    const endTime = resolveAlertEndTime(other, schedulesByChannel);
    const range = other.startTime ? ` (${formatDisplayTimeRange(other.startTime, endTime)})` : '';
    return `[${chLabel}] ${other.title}${range}`;
  });
  return `방송 시간 겹침: ${items.join(', ')}`;
}

function createAlertsNowLine(nowMs) {
  const timeStr = formatKstTime(nowMs);
  const line = document.createElement('div');
  line.className = 'alerts-now-line';
  line.setAttribute('role', 'separator');
  line.setAttribute('aria-label', `현재 시각 ${timeStr} (KST)`);
  line.title = `현재 시각 ${timeStr} (KST)`;

  const badge = document.createElement('span');
  badge.className = 'alerts-now-badge';

  const dot = document.createElement('span');
  dot.className = 'alerts-now-dot';
  dot.setAttribute('aria-hidden', 'true');

  const label = document.createElement('span');
  label.className = 'alerts-now-label';
  label.textContent = `현재 ${timeStr}`;

  badge.append(dot, label);

  const ruleEl = document.createElement('span');
  ruleEl.className = 'alerts-now-rule';
  ruleEl.setAttribute('aria-hidden', 'true');

  line.append(badge, ruleEl);
  return line;
}

function renderSchedule() {
  const full = state.full;
  if (!full) return;

  const chId = state.selectedChannel;
  const ch = CHANNELS[chId];
  const np = full.nowPlaying?.[chId];
  const entry = state.schedules[chId];

  els.scheduleChannelLabel.textContent = `${ch.name} 편성표`;
  els.scheduleDateLabel.textContent = entry?.dateKey || full.broadcastDateKey || '';
  els.campaignFilterWrap.hidden = chId !== 'iradio';
  els.chkHideCampaigns.checked = Boolean(full.hideCampaigns);

  if (state.scheduleLoading && !entry) {
    els.scheduleList.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '편성표를 불러오는 중...';
    els.scheduleList.appendChild(empty);
    return;
  }

  const allItems = entry?.items || [];
  if (allItems.length === 0) {
    els.scheduleList.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '표시할 편성표가 없습니다.';
    els.scheduleList.appendChild(empty);
    return;
  }

  const timing = findCurrentAndNextProgram(allItems, np, Date.now());
  state.lastRenderedCurrentSlotKey = `${chId}:${timing.currentIndex}`;
  const hideCampaigns = chId === 'iradio' && Boolean(full.hideCampaigns);

  const fragment = document.createDocumentFragment();
  let currentRowEl = null;

  allItems.forEach((item, index) => {
    const isCurrent = index === timing.currentIndex;
    if (hideCampaigns && item.isCampaign && !isCurrent) {
      return;
    }

    const row = document.createElement('div');
    row.className = 'schedule-row';
    if (isCurrent) {
      row.classList.add('is-current');
      currentRowEl = row;
    }
    if (item.isCampaign) {
      row.classList.add('is-campaign');
    }

    const timeCol = document.createElement('div');
    timeCol.className = 'schedule-time-col';
    const timeRange = formatCompactTimeRange(item.start, item.end);
    const timeSpan = document.createElement('span');
    timeSpan.className = 'schedule-time';
    timeSpan.textContent = timeRange.startText;
    timeCol.appendChild(timeSpan);

    if (timeRange.endText) {
      const endSpan = document.createElement('span');
      endSpan.className = 'schedule-time-end';
      endSpan.textContent = `~ ${timeRange.endText}`;
      timeCol.appendChild(endSpan);
    }

    if (timeRange.isNextDay || isCurrent) {
      const tags = document.createElement('div');
      tags.className = 'schedule-time-tags';
      if (timeRange.isNextDay) {
        const nextDay = document.createElement('span');
        nextDay.className = 'next-day-tag';
        nextDay.textContent = '익일';
        tags.appendChild(nextDay);
      }
      if (isCurrent) {
        const onair = document.createElement('span');
        onair.className = 'onair-tag';
        onair.textContent = 'ON';
        tags.appendChild(onair);
      }
      timeCol.appendChild(tags);
    }

    const body = document.createElement('div');
    body.className = 'schedule-body';

    const titleLine = document.createElement('div');
    titleLine.className = 'schedule-title-line';
    if (item.homepageUrl) {
      const linkBtn = document.createElement('button');
      linkBtn.type = 'button';
      linkBtn.className = 'schedule-link';
      linkBtn.textContent = item.title;
      linkBtn.title = `${item.title} 홈페이지 열기`;
      linkBtn.addEventListener('click', () => openTab(item.homepageUrl));
      titleLine.appendChild(linkBtn);
    } else {
      const titleSpan = document.createElement('span');
      titleSpan.className = 'schedule-title';
      titleSpan.textContent = item.title;
      titleLine.appendChild(titleSpan);
    }
    body.appendChild(titleLine);

    if (item.subTitle) {
      const sub = document.createElement('div');
      sub.className = 'schedule-sub';
      sub.textContent = item.subTitle;
      sub.title = item.subTitle;
      body.appendChild(sub);
    }

    const bellBtn = document.createElement('button');
    bellBtn.type = 'button';
    bellBtn.className = 'bell-btn';
    const matched = findMatchingRule(full.alerts, chId, item.programKey, item.start);
    bellBtn.classList.toggle('active', Boolean(matched));
    bellBtn.textContent = matched?.autoSwitch ? '🔔⚡' : '🔔';
    bellBtn.title = matched
      ? '관심 방송 알림 해제'
      : `${formatDisplayTimeRange(item.start, item.end)} ${item.title} 시작 알림 등록`;
    bellBtn.addEventListener('click', () => {
      handleToggleAlert({
        channelId: chId,
        programKey: item.programKey,
        title: item.title,
        startTime: item.start,
        endTime: item.end,
        homepageUrl: item.homepageUrl,
      });
    });

    row.append(timeCol, body, bellBtn);
    fragment.appendChild(row);
  });

  els.scheduleList.innerHTML = '';
  els.scheduleList.appendChild(fragment);

  if (currentRowEl && !state.hasScrolledSchedule[chId]) {
    state.hasScrolledSchedule[chId] = true;
    requestAnimationFrame(() => {
      scrollScheduleRowIntoView(currentRowEl);
    });
  }
}

const scheduleRequests = new Map();
const scheduleFailed = new Set();

function hasValidScheduleForToday(channelId) {
  const entry = state.schedules[channelId];
  if (!entry || !Array.isArray(entry.items)) return false;
  const broadcastDateKey = state.full?.broadcastDateKey;
  if (broadcastDateKey && entry.dateKey && entry.dateKey !== broadcastDateKey) {
    return false;
  }
  return true;
}

function getAlertChannels(alerts) {
  const channels = new Set();
  for (const rule of alerts || []) {
    if (rule?.channelId && CHANNELS[rule.channelId]) {
      channels.add(rule.channelId);
    }
  }
  return channels;
}

function renderAlerts() {
  const full = state.full;
  if (!full) return;

  const nowMs = Date.now();
  state.lastRenderedAlertsMinuteKey = `${getBroadcastDateKey(nowMs)}:${getBroadcastMinutes(nowMs)}`;

  const allAlerts = Array.isArray(full.alerts) ? full.alerts : [];
  const settings = full.alertSettings || { leadMinutes: 0, autoSwitchMode: 'playing_only' };
  const weekday = getKoreanWeekday(full.broadcastDateKey);

  els.selectLeadMinutes.value = String(settings.leadMinutes ?? 0);
  els.selectAutoswitchMode.value = settings.autoSwitchMode || 'playing_only';
  if (els.alertsSettingHint) {
    els.alertsSettingHint.textContent = weekday
      ? `오늘(${weekday}) 방송되는 관심 방송만 표시됩니다.`
      : '오늘 방송되는 관심 방송만 표시됩니다.';
  }

  const alertChannels = getAlertChannels(allAlerts);
  const pendingChannels = [];
  const failedChannels = [];
  const schedulesByChannel = {};

  for (const chId of alertChannels) {
    if (hasValidScheduleForToday(chId)) {
      schedulesByChannel[chId] = state.schedules[chId]?.items || [];
    } else if (scheduleFailed.has(chId)) {
      failedChannels.push(chId);
    } else {
      pendingChannels.push(chId);
    }
  }

  const todayAlerts = filterAlertsForSchedule(allAlerts, schedulesByChannel);

  if (allAlerts.length === 0) {
    els.alertsCountBadge.textContent = '0';
  } else if (pendingChannels.length > 0) {
    els.alertsCountBadge.textContent = '…';
  } else {
    els.alertsCountBadge.textContent = String(todayAlerts.length);
  }

  els.alertsList.innerHTML = '';
  if (allAlerts.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '등록된 관심 방송이 없습니다. 편성표나 현재 방송 카드의 🔔 버튼으로 추가하세요.';
    els.alertsList.appendChild(empty);
    return;
  }

  if (pendingChannels.length > 0) {
    const loading = document.createElement('div');
    loading.className = 'empty-state';
    loading.textContent = '오늘 편성표를 확인하는 중...';
    els.alertsList.appendChild(loading);
    return;
  }

  if (todayAlerts.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    if (failedChannels.length > 0) {
      empty.textContent = '오늘 편성표를 불러오지 못해 관심 방송을 확인할 수 없습니다. 새로고침해 주세요.';
    } else {
      empty.textContent = weekday
        ? `오늘(${weekday}) 방송되는 관심 방송이 없습니다.`
        : '오늘 방송되는 관심 방송이 없습니다.';
    }
    els.alertsList.appendChild(empty);
    return;
  }

  const nowLineIndex = findCurrentTimeLineIndex(todayAlerts, nowMs);
  const nowLineEl = nowLineIndex >= 0 ? createAlertsNowLine(nowMs) : null;
  const overlappingById = findOverlappingAlerts(todayAlerts, schedulesByChannel);
  let firstCurrentRowEl = null;

  const fragment = document.createDocumentFragment();
  todayAlerts.forEach((rule, index) => {
    if (nowLineEl && index === nowLineIndex) {
      fragment.appendChild(nowLineEl);
    }

    const isCurrent = isAlertRuleOnAir(rule, schedulesByChannel, nowMs);
    const conflicts = overlappingById.get(rule.id) || [];
    const hasOverlap = conflicts.length > 0;
    const overlapTooltip = hasOverlap ? formatOverlapTooltip(conflicts, schedulesByChannel) : '';

    const row = document.createElement('div');
    row.className = 'alert-row';
    row.dataset.channel = rule.channelId;
    if (nowLineEl && index + 1 === nowLineIndex) {
      row.classList.add('before-now-line');
    }
    if (isCurrent) {
      row.classList.add('is-current');
      if (!firstCurrentRowEl) {
        firstCurrentRowEl = row;
      }
    }
    if (hasOverlap) {
      row.classList.add('is-overlap');
    }

    const info = document.createElement('div');
    info.className = 'alert-row-info';

    const top = document.createElement('div');
    top.className = 'alert-row-top';

    const chPill = document.createElement('span');
    chPill.className = `alert-ch-pill ${rule.channelId}`;
    chPill.textContent = CHANNELS[rule.channelId]?.badgeText || rule.channelId;

    const timeText = document.createElement('span');
    timeText.className = 'alert-time-text';
    const resolvedEndTime = resolveAlertEndTime(rule, schedulesByChannel);
    timeText.textContent = rule.startTime
      ? formatDisplayTimeRange(rule.startTime, resolvedEndTime)
      : '모든 시간';

    top.append(chPill, timeText);

    if (isCurrent) {
      const liveTag = document.createElement('span');
      liveTag.className = 'alert-onair-tag';
      liveTag.textContent = '방송 중';
      top.appendChild(liveTag);
    }

    if (hasOverlap) {
      const overlapTag = document.createElement('span');
      overlapTag.className = 'alert-overlap-tag';
      overlapTag.textContent = '⚠ 겹침';
      overlapTag.title = overlapTooltip;
      overlapTag.setAttribute('aria-label', overlapTooltip);
      top.appendChild(overlapTag);
    }

    const titleText = document.createElement('div');
    titleText.className = 'alert-title-text';
    titleText.textContent = rule.title;
    titleText.title = rule.title;

    info.append(top, titleText);

    const actions = document.createElement('div');
    actions.className = 'alert-row-actions';

    const notifyBtn = document.createElement('button');
    notifyBtn.type = 'button';
    notifyBtn.className = `toggle-pill ${rule.notify ? 'on' : ''}`;
    notifyBtn.textContent = '🔔 알림';
    notifyBtn.title = '시작 알림 켜기/끄기';
    notifyBtn.addEventListener('click', () => {
      updateAlertRule(rule.id, { notify: !rule.notify });
    });

    const autoBtn = document.createElement('button');
    autoBtn.type = 'button';
    autoBtn.className = `toggle-pill ${rule.autoSwitch ? 'on' : ''}`;
    autoBtn.textContent = '⚡ 자동전환';
    autoBtn.title = '방송 시작 시 자동으로 해당 채널로 전환';
    autoBtn.addEventListener('click', () => {
      updateAlertRule(rule.id, { autoSwitch: !rule.autoSwitch });
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'del-btn';
    delBtn.textContent = '✕';
    delBtn.title = '관심 방송 삭제';
    delBtn.addEventListener('click', () => {
      deleteAlertRule(rule.id);
    });

    actions.append(notifyBtn, autoBtn, delBtn);
    row.append(info, actions);
    fragment.appendChild(row);
  });

  if (nowLineEl && nowLineIndex === todayAlerts.length) {
    fragment.appendChild(nowLineEl);
  }

  if (failedChannels.length > 0) {
    const notice = document.createElement('div');
    notice.className = 'alerts-notice';
    notice.textContent = '일부 채널 편성표를 불러오지 못했습니다. 새로고침해 주세요.';
    fragment.appendChild(notice);
  }

  els.alertsList.appendChild(fragment);

  if (state.activeTab === 'alerts' && !state.hasScrolledAlerts) {
    state.hasScrolledAlerts = true;
    const focusTarget = nowLineEl || firstCurrentRowEl;
    if (focusTarget) {
      requestAnimationFrame(() => {
        scrollAlertsTargetIntoView(focusTarget);
      });
    }
  }
}

function renderAll() {
  if (!state.full) return;
  applyTheme(state.full.theme);
  renderStatusBadge(state.full.audio);
  updateWindowTitle();
  renderChannelCards();
  renderHero();
  renderControls();
  renderSleepTimer();
  renderSchedule();
  renderAlerts();
}

function loadChannelSchedule(channelId, { force = false, silent = false } = {}) {
  if (!CHANNELS[channelId]) return Promise.resolve(null);
  if (!force && hasValidScheduleForToday(channelId)) {
    return Promise.resolve(state.schedules[channelId]);
  }
  if (!force && scheduleRequests.has(channelId)) {
    return scheduleRequests.get(channelId);
  }

  scheduleFailed.delete(channelId);

  let req;
  req = callBg(MESSAGE_TYPES.GET_SCHEDULE, { channelId, force })
    .then((entry) => {
      state.schedules[channelId] = entry;
      scheduleFailed.delete(channelId);
      return entry;
    })
    .catch((error) => {
      if (!hasValidScheduleForToday(channelId)) {
        scheduleFailed.add(channelId);
      }
      if (!silent) {
        showToast(error.message);
      }
      return null;
    })
    .finally(() => {
      if (scheduleRequests.get(channelId) === req) {
        scheduleRequests.delete(channelId);
      }
      state.scheduleLoading = scheduleRequests.has(state.selectedChannel);
      renderHero();
      renderSchedule();
      renderAlerts();
    });

  scheduleRequests.set(channelId, req);
  if (channelId === state.selectedChannel) {
    state.scheduleLoading = true;
    renderSchedule();
  }
  renderAlerts();
  return req;
}

function ensureScheduleLoaded(channelId, force = false) {
  return loadChannelSchedule(channelId, { force, silent: false });
}

function ensureAlertSchedulesLoaded({ force = false, retryFailed = false, skipChannels = null } = {}) {
  const alertChannels = getAlertChannels(state.full?.alerts);
  const tasks = [];

  for (const channelId of alertChannels) {
    if (skipChannels?.has(channelId)) continue;
    if (!force && hasValidScheduleForToday(channelId)) continue;
    if (!force && !retryFailed && scheduleFailed.has(channelId)) continue;
    tasks.push(loadChannelSchedule(channelId, { force, silent: true }));
  }

  if (tasks.length === 0) return Promise.resolve();
  return Promise.all(tasks);
}

function refreshStaleSchedulesIfNeeded() {
  const broadcastDateKey = state.full?.broadcastDateKey;
  if (!broadcastDateKey) return;

  let hadStale = false;
  for (const [chId, entry] of Object.entries(state.schedules)) {
    if (entry?.dateKey && entry.dateKey !== broadcastDateKey) {
      delete state.schedules[chId];
      scheduleFailed.delete(chId);
      hadStale = true;
    }
  }

  if (hadStale) {
    state.hasScrolledSchedule = {};
    state.hasScrolledAlerts = false;
    ensureScheduleLoaded(state.selectedChannel, true);
    ensureAlertSchedulesLoaded({
      force: true,
      retryFailed: true,
      skipChannels: new Set([state.selectedChannel]),
    });
  }
}

async function handleToggleAlert(input) {
  try {
    const res = await callBg(MESSAGE_TYPES.TOGGLE_ALERT, input);
    state.full = res;
    renderAll();
    ensureAlertSchedulesLoaded({ retryFailed: true });
    if (res.toggleResult?.added) {
      showToast(`'${input.title}' 알림이 등록되었습니다.`);
    } else {
      showToast(`'${input.title}' 알림이 해제되었습니다.`);
    }
  } catch (error) {
    showToast(error.message);
  }
}

async function updateAlertRule(id, patch) {
  try {
    state.full = await callBg(MESSAGE_TYPES.UPDATE_ALERT, { id, patch });
    renderAll();
  } catch (error) {
    showToast(error.message);
  }
}

async function deleteAlertRule(id) {
  try {
    state.full = await callBg(MESSAGE_TYPES.DELETE_ALERT, { id });
    renderAll();
  } catch (error) {
    showToast(error.message);
  }
}

function setActiveTab(tabName) {
  state.activeTab = tabName;
  const isSchedule = tabName === 'schedule';
  els.tabBtnSchedule.classList.toggle('active', isSchedule);
  els.tabBtnAlerts.classList.toggle('active', !isSchedule);
  els.panelSchedule.hidden = !isSchedule;
  els.panelAlerts.hidden = isSchedule;
  if (!isSchedule) {
    state.hasScrolledAlerts = false;
    renderAlerts();
    ensureAlertSchedulesLoaded({ retryFailed: true });
  }
}

async function selectChannelView(chId, { syncBg = true } = {}) {
  if (!CHANNELS[chId] || state.selectedChannel === chId) return;
  state.selectedChannel = chId;
  state.hasScrolledSchedule[chId] = false;
  renderChannelCards();
  renderHero();
  renderControls();
  renderSchedule();
  ensureScheduleLoaded(chId);

  if (!syncBg) return;
  try {
    if (!isAudioActive(state.full?.audio)) {
      state.full = await callBg(MESSAGE_TYPES.UPDATE_UI_PREFS, { lastChannel: chId });
    } else {
      state.full = await callBg(MESSAGE_TYPES.GET_FULL_STATE);
    }
    state.lastBackgroundSyncAt = Date.now();
    refreshStaleSchedulesIfNeeded();
    renderAll();
  } catch (error) {
    showToast(error.message);
  }
}

function bindEvents() {
  els.heroThumb.addEventListener('error', () => {
    els.heroThumb.src = '../icons/icon128.png';
  });

  if (els.btnPopout) {
    els.btnPopout.hidden = isWindowMode;
    els.btnPopout.addEventListener('click', async () => {
      try {
        await callBg(MESSAGE_TYPES.OPEN_POPOUT_WINDOW, {
          channelId: state.selectedChannel,
          tab: state.activeTab,
        });
        if (!isWindowMode) {
          window.close();
        }
      } catch (error) {
        showToast(error.message);
      }
    });
  }

  [els.cardRadio, els.cardIradio].forEach((card) => {
    card.addEventListener('click', () => {
      selectChannelView(card.dataset.channel);
    });
  });

  els.btnPlay.addEventListener('click', async () => {
    try {
      const audio = state.full?.audio;
      const activeOnSelected = isAudioActive(audio) && audio.channelId === state.selectedChannel;
      if (activeOnSelected) {
        state.full = await callBg(MESSAGE_TYPES.STOP);
      } else {
        state.full = await callBg(MESSAGE_TYPES.PLAY, { channelId: state.selectedChannel });
      }
      renderAll();
    } catch (error) {
      showToast(error.message);
    }
  });

  els.btnRetry.addEventListener('click', async () => {
    try {
      const retryChannel = state.full?.audio?.channelId || state.selectedChannel;
      state.full = await callBg(MESSAGE_TYPES.PLAY, { channelId: retryChannel });
      renderAll();
    } catch (error) {
      showToast(error.message);
    }
  });

  els.btnMute.addEventListener('click', async () => {
    try {
      const nextMuted = !state.full?.audio?.muted;
      state.full = await callBg(MESSAGE_TYPES.SET_MUTE, { muted: nextMuted });
      renderControls();
    } catch (error) {
      showToast(error.message);
    }
  });

  let volumeTimer = null;
  els.volumeSlider.addEventListener('input', () => {
    const pct = Number(els.volumeSlider.value);
    els.volumeLabel.textContent = `${pct}%`;
    clearTimeout(volumeTimer);
    volumeTimer = setTimeout(() => {
      callBg(MESSAGE_TYPES.SET_VOLUME, { volume: pct / 100 })
        .then((res) => {
          state.full = res;
          renderControls();
        })
        .catch(() => {});
    }, 60);
  });

  els.btnRefresh.addEventListener('click', async () => {
    try {
      state.full = await callBg(MESSAGE_TYPES.REFRESH_INFO);
      await Promise.all([
        ensureScheduleLoaded(state.selectedChannel, true),
        ensureAlertSchedulesLoaded({
          force: true,
          retryFailed: true,
          skipChannels: new Set([state.selectedChannel]),
        }),
      ]);
      renderAll();
      showToast('방송 정보를 새로고침했습니다.');
    } catch (error) {
      showToast(error.message);
    }
  });

  els.btnTheme.addEventListener('click', async () => {
    const cur = state.full?.theme || 'system';
    const next = THEME_ORDER[(THEME_ORDER.indexOf(cur) + 1) % THEME_ORDER.length];
    applyTheme(next);
    try {
      state.full = await callBg(MESSAGE_TYPES.UPDATE_UI_PREFS, { theme: next });
      showToast(`${THEME_LABELS[next]} 적용`);
    } catch (error) {
      showToast(error.message);
    }
  });

  els.btnSleepToggle.addEventListener('click', () => {
    state.sleepDrawerOpen = !state.sleepDrawerOpen;
    els.sleepDrawer.hidden = !state.sleepDrawerOpen;
  });

  els.sleepDrawer.querySelectorAll('.chip-btn').forEach((chip) => {
    chip.addEventListener('click', async () => {
      try {
        if (chip.dataset.sleepClear) {
          state.full = await callBg(MESSAGE_TYPES.CLEAR_SLEEP_TIMER);
          showToast('취침 타이머가 해제되었습니다.');
        } else if (chip.dataset.sleepMode === 'program_end') {
          state.full = await callBg(MESSAGE_TYPES.SET_SLEEP_TIMER, { untilProgramEnd: true });
          showToast('현재 방송 종료 시 자동 정지됩니다.');
        } else if (chip.dataset.sleepMinutes) {
          const minutes = Number(chip.dataset.sleepMinutes);
          state.full = await callBg(MESSAGE_TYPES.SET_SLEEP_TIMER, { minutes });
          showToast(`${minutes}분 후 서서히 종료됩니다.`);
        }
        renderSleepTimer();
      } catch (error) {
        showToast(error.message);
      }
    });
  });

  els.btnHeroHome.addEventListener('click', () => {
    const url = els.btnHeroHome.dataset.url;
    if (url) openTab(url);
  });

  els.btnOnairWeb.addEventListener('click', () => {
    const ch = CHANNELS[state.selectedChannel];
    if (ch?.onairPageUrl) openTab(ch.onairPageUrl);
  });

  els.btnHeroAlert.addEventListener('click', () => {
    const chId = state.selectedChannel;
    const np = state.full?.nowPlaying?.[chId];
    const scheduleItems = state.schedules[chId]?.items || [];
    const timing = findCurrentAndNextProgram(scheduleItems, np, Date.now());
    const startTime = np?.start || timing.current?.start || null;
    const endTime = np?.end || timing.current?.end || timing.next?.start || null;
    const title = np?.title || timing.current?.title || CHANNELS[chId].name;
    const programKey = np?.programKey || timing.current?.programKey || chId;
    const homepageUrl = np?.homepageUrl || timing.current?.homepageUrl || null;

    handleToggleAlert({
      channelId: chId,
      programKey,
      title,
      startTime,
      endTime,
      homepageUrl,
    });
  });

  els.tabBtnSchedule.addEventListener('click', () => setActiveTab('schedule'));
  els.tabBtnAlerts.addEventListener('click', () => setActiveTab('alerts'));

  els.chkHideCampaigns.addEventListener('change', async () => {
    try {
      state.full = await callBg(MESSAGE_TYPES.UPDATE_UI_PREFS, {
        hideCampaigns: els.chkHideCampaigns.checked,
      });
      renderSchedule();
    } catch (error) {
      showToast(error.message);
    }
  });

  els.btnJumpOnair.addEventListener('click', () => {
    const currentRow = els.scheduleList.querySelector('.schedule-row.is-current');
    if (currentRow) {
      scrollScheduleRowIntoView(currentRow, { smooth: true });
    }
  });

  els.selectLeadMinutes.addEventListener('change', async () => {
    try {
      state.full = await callBg(MESSAGE_TYPES.UPDATE_ALERT_SETTINGS, {
        leadMinutes: Number(els.selectLeadMinutes.value),
      });
      renderAlerts();
      showToast('알림 시점이 저장되었습니다.');
    } catch (error) {
      showToast(error.message);
    }
  });

  els.selectAutoswitchMode.addEventListener('change', async () => {
    try {
      state.full = await callBg(MESSAGE_TYPES.UPDATE_ALERT_SETTINGS, {
        autoSwitchMode: els.selectAutoswitchMode.value,
      });
      renderAlerts();
      showToast('자동 전환 설정이 저장되었습니다.');
    } catch (error) {
      showToast(error.message);
    }
  });

  els.btnTestNotif.addEventListener('click', async () => {
    try {
      await callBg(MESSAGE_TYPES.TEST_NOTIFICATION, { channelId: state.selectedChannel });
      showToast('테스트 알림을 보냈습니다.');
    } catch (error) {
      showToast(error.message);
    }
  });

  els.btnBmc.addEventListener('click', () => {
    openTab(BUY_ME_A_COFFEE_URL);
  });

  const api = getApi();
  api.runtime.onMessage.addListener((message) => {
    if (message?.target !== TARGETS.POPUP) return;
    if (message.type === MESSAGE_TYPES.STATE_UPDATED) {
      state.full = message.payload;
      state.lastBackgroundSyncAt = Date.now();
      refreshStaleSchedulesIfNeeded();
      renderAll();
      ensureAlertSchedulesLoaded();
    } else if (message.type === MESSAGE_TYPES.SYNC_POPOUT_VIEW && isWindowMode) {
      const { channelId, tab } = message.payload || {};
      if (channelId && CHANNELS[channelId]) {
        selectChannelView(channelId, { syncBg: false });
      }
      if (tab === 'schedule' || tab === 'alerts') {
        setActiveTab(tab);
      }
    }
  });
}

async function init() {
  bindEvents();
  if (initialTabParam === 'schedule' || initialTabParam === 'alerts') {
    setActiveTab(initialTabParam);
  }
  try {
    const full = await callBg(MESSAGE_TYPES.GET_FULL_STATE);
    state.full = full;
    state.lastBackgroundSyncAt = Date.now();
    state.selectedChannel =
      initialChannelParam && CHANNELS[initialChannelParam]
        ? initialChannelParam
        : isAudioActive(full.audio)
          ? full.audio.channelId
          : full.lastChannel || 'radio';
    renderAll();
    await Promise.all([
      ensureScheduleLoaded(state.selectedChannel),
      ensureAlertSchedulesLoaded({ retryFailed: true }),
    ]);
  } catch (error) {
    showToast(error.message);
  }

  setInterval(() => {
    if (!state.full) return;
    const nowMs = Date.now();
    renderSleepTimer();
    renderHero();
    const chId = state.selectedChannel;
    const scheduleItems = state.schedules[chId]?.items;
    if (Array.isArray(scheduleItems) && scheduleItems.length > 0) {
      const timing = findCurrentAndNextProgram(
        scheduleItems,
        state.full.nowPlaying?.[chId],
        nowMs,
      );
      const slotKey = `${chId}:${timing.currentIndex}`;
      if (state.lastRenderedCurrentSlotKey !== null && state.lastRenderedCurrentSlotKey !== slotKey) {
        renderSchedule();
      }
      state.lastRenderedCurrentSlotKey = slotKey;
    }

    const alertsMinuteKey = `${getBroadcastDateKey(nowMs)}:${getBroadcastMinutes(nowMs)}`;
    if (
      state.lastRenderedAlertsMinuteKey !== null &&
      state.lastRenderedAlertsMinuteKey !== alertsMinuteKey
    ) {
      renderAlerts();
    }
  }, 1000);

  if (isWindowMode) {
    const syncIfStale = async () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - state.lastBackgroundSyncAt < 25_000) return;
      try {
        const full = await callBg(MESSAGE_TYPES.GET_FULL_STATE);
        state.full = full;
        state.lastBackgroundSyncAt = Date.now();
        refreshStaleSchedulesIfNeeded();
        renderAll();
        ensureAlertSchedulesLoaded();
      } catch {
        // ignore transient refresh errors in background window
      }
    };

    window.addEventListener('focus', () => {
      syncIfStale();
    });
    setInterval(() => {
      syncIfStale();
    }, 60_000);
  }
}

init();
