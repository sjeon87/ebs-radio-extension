import { parseHhmmToMinutes } from './time-utils.js';

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  middot: '·',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  ndash: '–',
  mdash: '—',
};

export function decodeHtmlEntities(input) {
  if (!input) return '';
  return String(input)
    .replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity) => {
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        const code = Number.parseInt(entity.slice(2), 16);
        return Number.isNaN(code) ? full : String.fromCodePoint(code);
      }
      if (entity.startsWith('#')) {
        const code = Number.parseInt(entity.slice(1), 10);
        return Number.isNaN(code) ? full : String.fromCodePoint(code);
      }
      return NAMED_ENTITIES[entity] ?? full;
    })
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripTags(html) {
  if (!html) return '';
  return decodeHtmlEntities(String(html).replace(/<[^>]*>/g, ' '));
}

export function normalizeHomepageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = decodeHtmlEntities(rawUrl).trim();
  if (!trimmed || trimmed === '#' || trimmed.toLowerCase().startsWith('javascript:')) {
    return null;
  }
  if (trimmed.startsWith('http://')) {
    return `https://${trimmed.slice('http://'.length)}`;
  }
  if (trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `https://www.ebs.co.kr${trimmed}`;
  }
  return null;
}

/**
 * Produce a stable program identifier across channels/dates so rules match reliably
 * even when capitalization differs (e.g., "Power English" vs "POWER ENGLISH").
 */
export function extractProgramKey(homepageUrl, title) {
  const normalizedUrl = normalizeHomepageUrl(homepageUrl);
  if (normalizedUrl) {
    const match = normalizedUrl.match(/home\.ebs\.co\.kr\/([^/?#]+)/i);
    if (match?.[1]) {
      return match[1].trim().toLowerCase();
    }
  }
  const cleanTitle = decodeHtmlEntities(title || '')
    .toLowerCase()
    .replace(/[‘’'"`()[\]{}.,!?·\s]/g, '');
  return cleanTitle || 'unknown';
}

function extractDesktopScheduleSection(html) {
  const source = String(html || '');
  const a1Start = source.indexOf('class="mov_list_a1"');
  if (a1Start === -1) {
    return source;
  }
  const endComment = source.indexOf('<!-- //mov_list_a1 -->', a1Start);
  const a2Marker = source.indexOf('class="mov_list_wrap"', a1Start);
  let endIndex = source.length;
  if (endComment !== -1) {
    endIndex = Math.min(endIndex, endComment);
  }
  if (a2Marker !== -1) {
    endIndex = Math.min(endIndex, a2Marker);
  }
  return source.slice(a1Start, endIndex);
}

/**
 * Parse EBS `/onair/scheduleNew` HTML without DOMParser (safe in MV3 Service Workers).
 */
export function parseScheduleHtml(html, channelId) {
  const section = extractDesktopScheduleSection(html);
  const liRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  const items = [];

  let match;
  while ((match = liRegex.exec(section)) !== null) {
    const block = match[1];
    const timeMatch = block.match(/<div\s+class=["'][^"']*\btime\b[^"']*["'][^>]*>[\s\S]*?<span>([\s\S]*?)<\/span>/i);
    if (!timeMatch) continue;

    const start = stripTags(timeMatch[1]);
    const startMinutes = parseHhmmToMinutes(start);
    if (startMinutes === null) continue;

    const strongMatch = block.match(/<strong>([\s\S]*?)<\/strong>/i);
    const strongInner = strongMatch ? strongMatch[1] : '';
    const hrefMatch = strongInner.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? '') : '';
    const homepageUrl = normalizeHomepageUrl(rawHref);
    const title = stripTags(strongInner) || '방송 정보 없음';

    const subMatch = block.match(/<span\s+class=["'][^"']*\btxt_cnt\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const subTitle = subMatch ? stripTags(subMatch[1]) : '';

    const programKey = extractProgramKey(homepageUrl, title);
    const isCampaign = programKey === 'radiocamp' || title.includes('라디오 캠페인');

    items.push({
      channelId,
      start,
      end: null,
      startMinutes,
      endMinutes: null,
      title,
      subTitle,
      homepageUrl,
      programKey,
      isCampaign,
    });
  }

  for (let i = 0; i < items.length; i += 1) {
    const next = items[i + 1];
    if (next) {
      items[i].end = next.start;
      items[i].endMinutes = next.startMinutes;
    } else {
      // Fallback end for the final slot (e.g., 정파3 at 28:00 -> 29:00)
      items[i].endMinutes = Math.max(items[i].startMinutes + 60, 29 * 60);
    }
  }

  return items;
}
