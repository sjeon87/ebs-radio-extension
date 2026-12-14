import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeHtmlEntities,
  extractProgramKey,
  normalizeHomepageUrl,
  parseScheduleHtml,
} from '../src/shared/schedule-parser.js';

const SAMPLE_SCHEDULE_HTML = `
<div class="mov_list" id="mov_list">
  <div class="mov_list_a1">
    <div class="timeline_wrap scrolSt">
      <ul class="timeline">
        <li class="">
          <div class="time"><span>05:00</span></div>
          <div class="tit">
            <p>
              <strong><a href="http://home.ebs.co.kr/startenglish">Start English(영어회화 레벨1)</a></strong>
              <span class="txt_cnt">Q&amp;A &nbsp; 이 프로그램이 잘 안 돼요.</span>
            </p>
          </div>
        </li>
        <li class="">
          <div class="time"><span>05:18</span></div>
          <div class="tit">
            <p>
              <strong><a href="http://home.ebs.co.kr/radiocamp">라디오 캠페인</a></strong>
              <span class="txt_cnt">반디 외국어 2채널 반디뮤직 (18)</span>
            </p>
          </div>
        </li>
        <li class="">
          <div class="time"><span>05:40</span></div>
          <div class="tit">
            <p>
              <strong><a href="https://home.ebs.co.kr/powere">POWER ENGLISH(영어회화 레벨3)</a></strong>
              <span class="txt_cnt">Down Under&#39;s Zoo</span>
            </p>
          </div>
        </li>
        <li class="">
          <div class="time"><span>25:20</span></div>
          <div class="tit">
            <p>
              <strong><a href="http://home.ebs.co.kr/night">심야 영어</a></strong>
              <span class="txt_cnt">Late night rerun</span>
            </p>
          </div>
        </li>
        <li class="">
          <div class="time"><span>28:00</span></div>
          <div class="tit">
            <p>
              <strong><a>정파3</a></strong>
              <span class="txt_cnt"></span>
            </p>
          </div>
        </li>
      </ul>
    </div>
  </div>
  <!-- //mov_list_a1 -->
  <div class="mov_list_wrap">
    <div class="mov_list_a2">
      <div class="timeline_wrap">
        <ul class="timeline timeline_slick">
          <li class="">
            <div class="timewrap">
              <div class="time"><span>05:00</span></div>
              <div class="tit">
                <p><strong><a href="http://home.ebs.co.kr/startenglish">DUPLICATE MOBILE ROW</a></strong></p>
              </div>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </div>
</div>
`;

test('decodeHtmlEntities decodes named and numeric entities and collapses whitespace', () => {
  assert.equal(decodeHtmlEntities('A &amp; B &nbsp; &apos;C&#39; &#x266A;'), "A & B 'C' ♪");
});

test('normalizeHomepageUrl upgrades http to https and rejects invalid URLs', () => {
  assert.equal(normalizeHomepageUrl('http://home.ebs.co.kr/powere'), 'https://home.ebs.co.kr/powere');
  assert.equal(normalizeHomepageUrl('https://home.ebs.co.kr/morning'), 'https://home.ebs.co.kr/morning');
  assert.equal(normalizeHomepageUrl('javascript:void(0)'), null);
  assert.equal(normalizeHomepageUrl(''), null);
});

test('extractProgramKey produces stable slug regardless of title casing', () => {
  const k1 = extractProgramKey('http://home.ebs.co.kr/powere', 'Power English(영어회화 레벨3)');
  const k2 = extractProgramKey('https://home.ebs.co.kr/powere', 'POWER ENGLISH(영어회화 레벨3)');
  assert.equal(k1, 'powere');
  assert.equal(k1, k2);
});

test('parseScheduleHtml parses mov_list_a1 only and ignores mov_list_a2 duplicates', () => {
  const items = parseScheduleHtml(SAMPLE_SCHEDULE_HTML, 'iradio');
  assert.equal(items.length, 5);
  assert.equal(items.some((x) => x.title.includes('DUPLICATE')), false);

  assert.equal(items[0].start, '05:00');
  assert.equal(items[0].end, '05:18');
  assert.equal(items[0].subTitle, 'Q&A 이 프로그램이 잘 안 돼요.');
  assert.equal(items[0].homepageUrl, 'https://home.ebs.co.kr/startenglish');
  assert.equal(items[0].isCampaign, false);

  assert.equal(items[1].isCampaign, true);
  assert.equal(items[1].programKey, 'radiocamp');

  assert.equal(items[2].programKey, 'powere');
  assert.equal(items[2].subTitle, "Down Under's Zoo");

  assert.equal(items[3].start, '25:20');
  assert.equal(items[3].startMinutes, 25 * 60 + 20);
  assert.equal(items[3].end, '28:00');

  assert.equal(items[4].title, '정파3');
  assert.equal(items[4].homepageUrl, null);
  assert.equal(items[4].end, null);
  assert.equal(items[4].endMinutes, 29 * 60);
});
