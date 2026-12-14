import { CHANNELS, EBS_BASE_URL, EBS_IMAGE_BASE, OFF_AIR_TITLES } from './constants.js';
import { decodeHtmlEntities, extractProgramKey, normalizeHomepageUrl, parseScheduleHtml } from './schedule-parser.js';

export function resolveThumbnailUrl(nowProgram) {
  if (!nowProgram || typeof nowProgram !== 'object') return null;
  const candidates = [
    nowProgram.programThumbnail,
    nowProgram.programThumbnailMedium,
    nowProgram.thumbnail9,
    nowProgram.thumbnail7,
  ];

  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('https://')) return trimmed;
    if (trimmed.startsWith('http://')) return `https://${trimmed.slice('http://'.length)}`;
    if (trimmed.startsWith('/public/')) return `${EBS_IMAGE_BASE}${trimmed}`;
    if (trimmed.startsWith('/')) return `${EBS_BASE_URL}${trimmed}`;
  }

  return null;
}

export function normalizeNowPlaying(channelId, payload) {
  const channel = CHANNELS[channelId];
  const np = payload?.nowProgram;
  if (!np || typeof np !== 'object') {
    return {
      channelId,
      title: channel?.name || 'EBS 라디오',
      subTitle: '',
      hosts: '',
      start: '',
      end: '',
      homepageUrl: channel?.onairPageUrl || null,
      thumbnailUrl: null,
      programKey: channelId,
      onairDate: '',
      isOffAir: false,
      fetchedAt: Date.now(),
    };
  }

  const title = decodeHtmlEntities(np.title || '') || channel?.name || 'EBS 라디오';
  const subTitle = decodeHtmlEntities(np.subTitle || '');
  const hosts = decodeHtmlEntities(np.chrctNm || '');
  const homepageUrl = normalizeHomepageUrl(np.homepageUrl) || channel?.onairPageUrl || null;
  const programKey = extractProgramKey(homepageUrl, title);
  const isOffAir = OFF_AIR_TITLES.some((offTitle) => title.startsWith(offTitle));

  return {
    channelId,
    title,
    subTitle,
    hosts,
    start: String(np.start || '').trim(),
    end: String(np.end || '').trim(),
    homepageUrl,
    thumbnailUrl: resolveThumbnailUrl(np),
    programKey,
    onairDate: String(np.onairDate || '').trim(),
    isOffAir,
    fetchedAt: Date.now(),
  };
}

export async function fetchNowPlaying(channelId, fetchImpl = fetch) {
  const channel = CHANNELS[channelId];
  if (!channel) {
    throw new Error(`Unknown channelId: ${channelId}`);
  }

  // Note: EBS server endpoint literally uses "cururentOnair.json"
  const url = `${EBS_BASE_URL}/onair/cururentOnair.json?channelCd=${encodeURIComponent(channel.apiCode)}&_t=${Date.now()}`;
  const response = await fetchImpl(url, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`현재 방송 정보 요청 실패 (${response.status})`);
  }

  const json = await response.json();
  return normalizeNowPlaying(channelId, json);
}

export async function fetchSchedule(channelId, fetchImpl = fetch) {
  const channel = CHANNELS[channelId];
  if (!channel) {
    throw new Error(`Unknown channelId: ${channelId}`);
  }

  const url = `${EBS_BASE_URL}/onair/scheduleNew?channelCodeString=${encodeURIComponent(channel.apiCode)}&_t=${Date.now()}`;
  const response = await fetchImpl(url, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`편성표 요청 실패 (${response.status})`);
  }

  const html = await response.text();
  return parseScheduleHtml(html, channelId);
}
