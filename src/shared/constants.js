export const EBS_BASE_URL = 'https://www.ebs.co.kr';
export const EBS_IMAGE_BASE = 'https://static.ebs.co.kr/images';

export const CHANNELS = {
  radio: {
    id: 'radio',
    apiCode: 'RADIO',
    scheduleCode: 'radio',
    name: 'EBS FM',
    subtitle: '104.5 MHz',
    shortLabel: 'FM',
    badgeText: 'FM',
    badgeColor: '#1d4ed8',
    accentColor: '#2563eb',
    streams: [
      'https://ebsonairiosaod.ebs.co.kr/fmradiobandiaod/bandiappaac/playlist.m3u8',
      'https://ebsonair.ebs.co.kr/fmradiofamilypc/familypc1m/playlist.m3u8',
    ],
    onairPageUrl: 'https://www.ebs.co.kr/onair?channelCodeString=radio',
    schedulePageUrl: 'https://www.ebs.co.kr/schedule?channelCd=RADIO&onor=RADIO',
    defaultThumbnail: 'icons/icon128.png',
  },
  iradio: {
    id: 'iradio',
    apiCode: 'IRADIO',
    scheduleCode: 'iradio',
    name: '반디 외국어 전문',
    subtitle: '인터넷 전용',
    shortLabel: '반디',
    badgeText: '반디',
    badgeColor: '#0f766e',
    accentColor: '#0d9488',
    streams: [
      'https://ebsonair.ebs.co.kr/cloud1/iradio/playlist.m3u8',
    ],
    onairPageUrl: 'https://www.ebs.co.kr/onair?channelCodeString=iradio',
    schedulePageUrl: 'https://www.ebs.co.kr/schedule?channelCd=IRADIO&onor=IRADIO',
    defaultThumbnail: 'icons/icon128.png',
  },
};

export const CHANNEL_ORDER = ['radio', 'iradio'];

export const DEFAULT_SETTINGS = {
  volume: 0.85,
  muted: false,
  lastChannel: 'radio',
  theme: 'system',
  hideCampaigns: false,
};

export const DEFAULT_ALERT_SETTINGS = {
  leadMinutes: 0,
  autoSwitchMode: 'playing_only', // 'playing_only' | 'always'
};

export const STORAGE_KEYS = {
  volume: 'ebs_volume',
  muted: 'ebs_muted',
  lastChannel: 'ebs_lastChannel',
  sleepTimerEnd: 'ebs_sleepTimerEnd',
  sleepTimerMode: 'ebs_sleepTimerMode',
  alerts: 'ebs_alerts',
  alertSettings: 'ebs_alertSettings',
  firedAlerts: 'ebs_firedAlerts',
  scheduledAlertPayloads: 'ebs_scheduledAlertPayloads',
  notificationChannelMap: 'ebs_notificationChannelMap',
  theme: 'ebs_theme',
  hideCampaigns: 'ebs_hideCampaigns',
  scheduleCache: 'ebs_scheduleCache',
  nowPlayingCache: 'ebs_nowPlayingCache',
};

export const SESSION_KEYS = {
  popoutWindowId: 'ebs_popoutWindowId',
};

export const POPOUT_WINDOW_SIZE = {
  width: 420,
  height: 760,
};

export const ALARM_NAMES = {
  SLEEP_TIMER: 'ebs-sleep-timer',
  NOW_PLAYING_TICK: 'ebs-now-playing-tick',
  SCHEDULE_REFRESH: 'ebs-schedule-refresh',
  PROGRAM_ALERT_PREFIX: 'ebs-program-alert::',
};

export const TARGETS = {
  BACKGROUND: 'background',
  OFFSCREEN: 'offscreen',
  POPUP: 'popup',
};

export const MESSAGE_TYPES = {
  GET_FULL_STATE: 'GET_FULL_STATE',
  PLAY: 'PLAY',
  STOP: 'STOP',
  TOGGLE_PLAY: 'TOGGLE_PLAY',
  SWITCH_CHANNEL: 'SWITCH_CHANNEL',
  SET_VOLUME: 'SET_VOLUME',
  SET_MUTE: 'SET_MUTE',
  REFRESH_INFO: 'REFRESH_INFO',
  GET_SCHEDULE: 'GET_SCHEDULE',
  SET_SLEEP_TIMER: 'SET_SLEEP_TIMER',
  CLEAR_SLEEP_TIMER: 'CLEAR_SLEEP_TIMER',
  TOGGLE_ALERT: 'TOGGLE_ALERT',
  UPDATE_ALERT: 'UPDATE_ALERT',
  DELETE_ALERT: 'DELETE_ALERT',
  UPDATE_ALERT_SETTINGS: 'UPDATE_ALERT_SETTINGS',
  TEST_NOTIFICATION: 'TEST_NOTIFICATION',
  UPDATE_UI_PREFS: 'UPDATE_UI_PREFS',
  OPEN_POPOUT_WINDOW: 'OPEN_POPOUT_WINDOW',
  SYNC_POPOUT_VIEW: 'SYNC_POPOUT_VIEW',
  STATE_UPDATED: 'STATE_UPDATED',
  AUDIO_STATE_CHANGED: 'AUDIO_STATE_CHANGED',
  MEDIA_SESSION_ACTION: 'MEDIA_SESSION_ACTION',
  OFFSCREEN_PLAY: 'OFFSCREEN_PLAY',
  OFFSCREEN_STOP: 'OFFSCREEN_STOP',
  OFFSCREEN_FADE_STOP: 'OFFSCREEN_FADE_STOP',
  OFFSCREEN_SET_VOLUME: 'OFFSCREEN_SET_VOLUME',
  OFFSCREEN_SET_MUTE: 'OFFSCREEN_SET_MUTE',
  OFFSCREEN_UPDATE_METADATA: 'OFFSCREEN_UPDATE_METADATA',
  OFFSCREEN_GET_STATE: 'OFFSCREEN_GET_STATE',
};

export const OFF_AIR_TITLES = ['정파', '방송종료', '정파1', '정파2', '정파3'];
