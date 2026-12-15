#!/usr/bin/env node

import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');
const OUT_DIR = join(ROOT, 'store-assets');

const SHARED_STAGE_CSS = `
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard', 'Noto Sans KR', sans-serif;
  }
  .stage {
    position: relative;
    width: 1280px;
    height: 800px;
    padding: 54px 66px;
    display: grid;
    grid-template-columns: 1.08fr 0.92fr;
    gap: 44px;
    align-items: center;
    background:
      radial-gradient(circle at 14% 18%, rgba(37, 99, 235, 0.36), transparent 44%),
      radial-gradient(circle at 86% 84%, rgba(13, 148, 136, 0.30), transparent 46%),
      linear-gradient(135deg, #0b132b 0%, #101f44 52%, #0e2a3a 100%);
    color: #f8fafc;
  }
  .left-col {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .hero-badge-row {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .app-icon-box {
    width: 68px;
    height: 68px;
    border-radius: 18px;
    box-shadow: 0 14px 32px rgba(0, 0, 0, 0.35);
    overflow: hidden;
    flex-shrink: 0;
  }
  .app-icon-box img {
    width: 100%;
    height: 100%;
    display: block;
  }
  .pill-tag {
    display: inline-flex;
    align-items: center;
    padding: 6px 14px;
    border-radius: 999px;
    border: 1px solid rgba(148, 163, 184, 0.35);
    background: rgba(30, 41, 59, 0.65);
    color: #cbd5e1;
    font-size: 14px;
    font-weight: 600;
    margin-bottom: 8px;
  }
  .hero-h1 {
    margin: 0;
    font-size: 46px;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.15;
    color: #ffffff;
  }
  .hero-lead {
    margin: 0;
    font-size: 19px;
    line-height: 1.55;
    color: #cbd5e1;
  }
  .feature-cards {
    display: flex;
    flex-direction: column;
    gap: 13px;
    margin-top: 4px;
  }
  .feature-item {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    padding: 15px 18px;
    border-radius: 16px;
    border: 1px solid rgba(148, 163, 184, 0.22);
    background: rgba(15, 23, 42, 0.56);
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.16);
  }
  .feature-dot {
    width: 28px;
    height: 28px;
    border-radius: 999px;
    background: linear-gradient(135deg, #3b82f6, #14b8a6);
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 800;
    font-size: 14px;
    flex-shrink: 0;
    margin-top: 2px;
  }
  .feature-title {
    font-size: 16.5px;
    font-weight: 700;
    color: #ffffff;
    margin-bottom: 3px;
  }
  .feature-desc {
    font-size: 13.8px;
    line-height: 1.45;
    color: #94a3b8;
  }
  .browser-frame {
    justify-self: center;
    width: 416px;
    border-radius: 18px;
    overflow: hidden;
    background: #ffffff;
    box-shadow: 0 28px 70px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.14);
  }
  .browser-frame.dark-frame {
    background: #0f1420;
  }
  .browser-chrome {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 11px 14px;
    background: #eef2f7;
    border-bottom: 1px solid #d8e0ec;
  }
  .browser-frame.dark-frame .browser-chrome {
    background: #171e2e;
    border-bottom: 1px solid #2a364f;
  }
  .dot-r { width: 11px; height: 11px; border-radius: 50%; background: #ff5f57; }
  .dot-y { width: 11px; height: 11px; border-radius: 50%; background: #febc2e; }
  .dot-g { width: 11px; height: 11px; border-radius: 50%; background: #28c840; }
  .chrome-pill {
    flex: 1;
    margin-left: 8px;
    padding: 4px 12px;
    border-radius: 999px;
    background: #ffffff;
    color: #475569;
    font-size: 11.5px;
    font-weight: 600;
    border: 1px solid #dbe3ef;
  }
  .browser-frame.dark-frame .chrome-pill {
    background: #0f1420;
    color: #94a3b8;
    border-color: #2a364f;
  }
  .popup-host {
    display: flex;
    justify-content: center;
    background: var(--bg);
    color: var(--text);
    padding: 2px 0;
  }
  /* Reset body width override inside mockup */
  .popup-host .app {
    width: 390px;
  }
`;

function buildShot1Html() {
  return `<!doctype html>
<html lang="ko" data-theme="light">
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="/popup.css" />
  <style>
    body { width: 1280px; height: 800px; background: #0b132b; }
    ${SHARED_STAGE_CSS}
    .thumb-art-fm {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #1d4ed8, #0284c7);
      color: #ffffff;
      font-weight: 800;
      font-size: 13px;
      letter-spacing: -0.02em;
    }
    .thumb-art-fm span {
      font-size: 9.5px;
      font-weight: 600;
      opacity: 0.85;
    }
  </style>
</head>
<body>
  <div class="stage">
    <div class="left-col">
      <div class="hero-badge-row">
        <div class="app-icon-box"><img src="/icons/icon128.png" alt="EBS 라디오" /></div>
        <div>
          <div class="pill-tag">Chrome Manifest V3 · 백그라운드 청취</div>
          <h1 class="hero-h1">EBS 라디오 플레이어</h1>
        </div>
      </div>
      <p class="hero-lead">EBS FM(104.5 MHz)과 반디 외국어 전문 채널을 브라우저 백그라운드에서 끊김 없이 청취하세요.</p>
      <div class="feature-cards">
        <div class="feature-item">
          <div class="feature-dot">▶</div>
          <div>
            <div class="feature-title">2채널 실시간 백그라운드 스트리밍</div>
            <div class="feature-desc">팝업을 닫아도 오디오가 유지되며 네트워크 지연 시 자동 재연결 및 OS 미디어 키를 지원합니다.</div>
          </div>
        </div>
        <div class="feature-item">
          <div class="feature-dot">☰</div>
          <div>
            <div class="feature-title">현재 방송 정보 &amp; 오늘 편성표</div>
            <div class="feature-desc">프로그램 제목·진행자·진행률 바와 다음 방송 미리보기, 전체 편성표 내 현재 방송 자동 하이라이트를 제공합니다.</div>
          </div>
        </div>
        <div class="feature-item">
          <div class="feature-dot">🔔</div>
          <div>
            <div class="feature-title">관심 방송 알림 · 자동 전환 · 취침 타이머</div>
            <div class="feature-desc">원하는 어학 프로그램 시작 알림과 자동 채널 전환, 방송 종료 시 또는 분 단위 페이드아웃 취침 타이머를 지원합니다.</div>
          </div>
        </div>
      </div>
    </div>

    <div class="browser-frame">
      <div class="browser-chrome">
        <span class="dot-r"></span><span class="dot-y"></span><span class="dot-g"></span>
        <div class="chrome-pill">EBS 라디오 · EBS FM · 반디 외국어 전문</div>
      </div>
      <div class="popup-host">
        <div class="app" data-channel="radio">
          <header class="header">
            <div class="brand">
              <img class="brand-icon" src="/icons/icon32.png" alt="EBS 라디오" width="22" height="22" />
              <span class="brand-title">EBS 라디오</span>
              <span class="status-badge status-playing">ON AIR</span>
            </div>
            <div class="header-actions">
              <button class="icon-btn" type="button"><span>⏰</span></button>
              <button class="icon-btn" type="button"><span>↻</span></button>
              <button class="icon-btn" type="button"><span>☀</span></button>
            </div>
          </header>

          <section class="channel-grid">
            <button class="channel-card selected live" data-channel="radio" type="button">
              <div class="channel-card-top">
                <span class="channel-tag tag-radio">EBS FM</span>
                <span class="channel-freq">104.5 MHz</span>
                <span class="eq-bars" style="display:inline-flex"><i></i><i></i><i></i></span>
              </div>
              <div class="channel-card-show">Power English(영어회화 레벨3)</div>
            </button>
            <button class="channel-card" data-channel="iradio" type="button">
              <div class="channel-card-top">
                <span class="channel-tag tag-iradio">반디 외국어</span>
                <span class="channel-freq">인터넷 전용</span>
              </div>
              <div class="channel-card-show">‘야사시이‘ 초급 일본어</div>
            </button>
          </section>

          <section class="hero-card">
            <div class="hero-main">
              <div class="hero-thumb-wrap">
                <div class="thumb-art-fm">POWER<span>ENGLISH</span></div>
              </div>
              <div class="hero-info">
                <div class="hero-title-row">
                  <h1 class="hero-title">Power English(영어회화 레벨3)</h1>
                  <div class="hero-title-actions">
                    <button class="mini-btn alert-on" type="button">🔔⚡</button>
                    <button class="mini-btn" type="button">↗</button>
                  </div>
                </div>
                <p class="hero-subtitle">Down Under: Australia Zoo</p>
                <div class="hero-meta">
                  <span class="hero-time">07:40 ~ 08:00</span>
                  <span class="hero-hosts">진행: 크리스틴, 캐머런</span>
                </div>
              </div>
            </div>
            <div class="progress-wrap">
              <div class="progress-bar-bg">
                <div class="progress-bar-fill" style="width: 62%"></div>
              </div>
              <div class="progress-meta">
                <span class="hero-next">다음: 08:00 최수진의 모닝 스페셜(1부)</span>
                <span class="hero-remaining">8분 남음</span>
              </div>
            </div>
          </section>

          <section class="controls-bar">
            <button class="play-btn is-playing" type="button"><span>■</span><span>정지하기</span></button>
            <div class="volume-control">
              <button class="icon-btn" type="button"><span>🔊</span></button>
              <input class="volume-slider" type="range" min="0" max="100" value="85" />
              <span class="volume-label">85%</span>
            </div>
            <button class="web-link-btn" type="button">온에어 ↗</button>
          </section>

          <nav class="tabs">
            <button class="tab-btn active" type="button">오늘 편성표</button>
            <button class="tab-btn" type="button">관심 방송 알림 <span class="count-badge">3</span></button>
          </nav>

          <section class="tab-panel">
            <div class="panel-toolbar">
              <div class="panel-toolbar-left">
                <span class="toolbar-title">EBS FM 편성표</span>
                <span class="toolbar-date">2026-12-15</span>
              </div>
              <div class="panel-toolbar-right">
                <button class="text-btn" type="button">현재 방송</button>
              </div>
            </div>
            <div class="schedule-list" style="max-height: 250px;">
              <div class="schedule-row">
                <div class="schedule-time-col"><span class="schedule-time">07:00</span></div>
                <div class="schedule-body">
                  <div class="schedule-title-line"><span class="schedule-title">Start English(영어회화 레벨1)</span></div>
                  <div class="schedule-sub">뭔가 잘못된 것 같아요.</div>
                </div>
                <button class="bell-btn" type="button">🔔</button>
              </div>
              <div class="schedule-row">
                <div class="schedule-time-col"><span class="schedule-time">07:20</span></div>
                <div class="schedule-body">
                  <div class="schedule-title-line"><span class="schedule-title">Easy English(영어회화 레벨2)</span></div>
                  <div class="schedule-sub">Maybe I’m reading too much into it.</div>
                </div>
                <button class="bell-btn" type="button">🔔</button>
              </div>
              <div class="schedule-row is-current">
                <div class="schedule-time-col">
                  <span class="schedule-time">07:40</span>
                  <span class="onair-tag">ON</span>
                </div>
                <div class="schedule-body">
                  <div class="schedule-title-line"><span class="schedule-title">Power English(영어회화 레벨3)</span></div>
                  <div class="schedule-sub">Down Under: Australia Zoo</div>
                </div>
                <button class="bell-btn active" type="button">🔔⚡</button>
              </div>
              <div class="schedule-row">
                <div class="schedule-time-col"><span class="schedule-time">08:00</span></div>
                <div class="schedule-body">
                  <div class="schedule-title-line"><span class="schedule-title">최수진의 모닝 스페셜(1부)</span></div>
                  <div class="schedule-sub">Morning Headlines</div>
                </div>
                <button class="bell-btn active" type="button">🔔</button>
              </div>
              <div class="schedule-row">
                <div class="schedule-time-col"><span class="schedule-time">09:00</span></div>
                <div class="schedule-body">
                  <div class="schedule-title-line"><span class="schedule-title">최수진의 모닝 스페셜(2부)</span></div>
                  <div class="schedule-sub">News Coverage with N.Y.T</div>
                </div>
                <button class="bell-btn" type="button">🔔</button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildShot2Html() {
  return `<!doctype html>
<html lang="ko" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="/popup.css" />
  <style>
    body { width: 1280px; height: 800px; background: #0b132b; }
    ${SHARED_STAGE_CSS}
    .thumb-art-bandi {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #0f766e, #0d9488);
      color: #ffffff;
      font-weight: 800;
      font-size: 13px;
    }
    .thumb-art-bandi span {
      font-size: 9.5px;
      font-weight: 600;
      opacity: 0.88;
    }
  </style>
</head>
<body>
  <div class="stage">
    <div class="left-col">
      <div class="hero-badge-row">
        <div class="app-icon-box"><img src="/icons/icon128.png" alt="EBS 라디오" /></div>
        <div>
          <div class="pill-tag">반디 외국어 전문 · 다크 모드 · 자동 전환</div>
          <h1 class="hero-h1">놓치지 않는 어학 청취</h1>
        </div>
      </div>
      <p class="hero-lead">원하는 어학 프로그램 시작 알림부터 자동 채널 전환, 취침 타이머, 다크 테마까지 한 번에 설정하세요.</p>
      <div class="feature-cards">
        <div class="feature-item">
          <div class="feature-dot">⚡</div>
          <div>
            <div class="feature-title">관심 방송 알림 &amp; 자동 채널 전환</div>
            <div class="feature-desc">정각 또는 1·3·5분 전 브라우저 알림을 띄우고, 청취 중일 때 자동으로 해당 채널로 전환하거나 바로 재생합니다.</div>
          </div>
        </div>
        <div class="feature-item">
          <div class="feature-dot">⏰</div>
          <div>
            <div class="feature-title">취침 타이머 (서서히 페이드아웃 종료)</div>
            <div class="feature-desc">현재 방송 종료 시 또는 15/30/45/60분 후 볼륨이 부드럽게 줄어들며 자동으로 재생을 종료합니다.</div>
          </div>
        </div>
        <div class="feature-item">
          <div class="feature-dot">⌨</div>
          <div>
            <div class="feature-title">라이트/다크 테마 &amp; 키보드 단축키</div>
            <div class="feature-desc">Alt+Shift+P(재생/정지), Alt+Shift+C(채널 전환), Alt+Shift+M(음소거)로 팝업을 열지 않고도 제어합니다.</div>
          </div>
        </div>
      </div>
    </div>

    <div class="browser-frame dark-frame">
      <div class="browser-chrome">
        <span class="dot-r"></span><span class="dot-y"></span><span class="dot-g"></span>
        <div class="chrome-pill">EBS 라디오 · 관심 방송 알림 &amp; 취침 타이머</div>
      </div>
      <div class="popup-host">
        <div class="app" data-channel="iradio">
          <header class="header">
            <div class="brand">
              <img class="brand-icon" src="/icons/icon32.png" alt="EBS 라디오" width="22" height="22" />
              <span class="brand-title">EBS 라디오</span>
              <span class="status-badge status-playing">ON AIR</span>
            </div>
            <div class="header-actions">
              <button class="icon-btn active" type="button">
                <span>⏰</span>
                <span class="sleep-pill-text">14:32</span>
              </button>
              <button class="icon-btn" type="button"><span>↻</span></button>
              <button class="icon-btn" type="button"><span>☾</span></button>
            </div>
          </header>

          <section class="channel-grid">
            <button class="channel-card" data-channel="radio" type="button">
              <div class="channel-card-top">
                <span class="channel-tag tag-radio">EBS FM</span>
                <span class="channel-freq">104.5 MHz</span>
              </div>
              <div class="channel-card-show">최수진의 모닝 스페셜(1부)</div>
            </button>
            <button class="channel-card selected live" data-channel="iradio" type="button">
              <div class="channel-card-top">
                <span class="channel-tag tag-iradio">반디 외국어</span>
                <span class="channel-freq">인터넷 전용</span>
                <span class="eq-bars" style="display:inline-flex"><i></i><i></i><i></i></span>
              </div>
              <div class="channel-card-show">Easy Writing</div>
            </button>
          </section>

          <section class="hero-card">
            <div class="hero-main">
              <div class="hero-thumb-wrap">
                <div class="thumb-art-bandi">BANDI<span>어학 전문</span></div>
              </div>
              <div class="hero-info">
                <div class="hero-title-row">
                  <h1 class="hero-title">Easy Writing</h1>
                  <div class="hero-title-actions">
                    <button class="mini-btn alert-on" type="button">🔔</button>
                    <button class="mini-btn" type="button">↗</button>
                  </div>
                </div>
                <p class="hero-subtitle">Australia Moves to Keep Under-16s Off Major Social Media Platforms.</p>
                <div class="hero-meta">
                  <span class="hero-time">08:00 ~ 08:18</span>
                  <span class="hero-hosts">진행: 마스터유진, 세리나 황</span>
                </div>
              </div>
            </div>
            <div class="progress-wrap">
              <div class="progress-bar-bg">
                <div class="progress-bar-fill" style="width: 45%"></div>
              </div>
              <div class="progress-meta">
                <span class="hero-next">다음: 08:20 입이 트이는 영어</span>
                <span class="hero-remaining">10분 남음</span>
              </div>
            </div>
          </section>

          <section class="controls-bar">
            <button class="play-btn is-playing" type="button"><span>■</span><span>정지하기</span></button>
            <div class="volume-control">
              <button class="icon-btn" type="button"><span>🔊</span></button>
              <input class="volume-slider" type="range" min="0" max="100" value="80" />
              <span class="volume-label">80%</span>
            </div>
            <button class="web-link-btn" type="button">온에어 ↗</button>
          </section>

          <section class="sleep-drawer">
            <div class="sleep-drawer-header">
              <span>취침 타이머 (서서히 종료)</span>
              <span class="sleep-status-text">14:32 후 종료</span>
            </div>
            <div class="sleep-chips">
              <button class="chip-btn" type="button">현재 방송 종료 시</button>
              <button class="chip-btn active" type="button">15분</button>
              <button class="chip-btn" type="button">30분</button>
              <button class="chip-btn" type="button">45분</button>
              <button class="chip-btn" type="button">60분</button>
              <button class="chip-btn chip-danger" type="button">해제</button>
            </div>
          </section>

          <nav class="tabs">
            <button class="tab-btn" type="button">오늘 편성표</button>
            <button class="tab-btn active" type="button">관심 방송 알림 <span class="count-badge">3</span></button>
          </nav>

          <section class="tab-panel">
            <div class="alert-settings-box">
              <div class="setting-row">
                <label>알림 시점</label>
                <select class="select-input"><option selected>1분 전</option></select>
              </div>
              <div class="setting-row">
                <label>자동 채널 전환</label>
                <select class="select-input"><option selected>청취 중일 때만 전환</option></select>
              </div>
            </div>
            <div class="alerts-list" style="max-height: 155px;">
              <div class="alert-row">
                <div class="alert-row-info">
                  <div class="alert-row-top">
                    <span class="alert-ch-pill radio">FM</span>
                    <span class="alert-time-text">07:40</span>
                  </div>
                  <div class="alert-title-text">Power English(영어회화 레벨3)</div>
                </div>
                <div class="alert-row-actions">
                  <button class="toggle-pill on" type="button">🔔 알림</button>
                  <button class="toggle-pill on" type="button">⚡ 자동전환</button>
                  <button class="del-btn" type="button">✕</button>
                </div>
              </div>
              <div class="alert-row">
                <div class="alert-row-info">
                  <div class="alert-row-top">
                    <span class="alert-ch-pill iradio">반디</span>
                    <span class="alert-time-text">07:40</span>
                  </div>
                  <div class="alert-title-text">‘야사시이‘ 초급 일본어</div>
                </div>
                <div class="alert-row-actions">
                  <button class="toggle-pill on" type="button">🔔 알림</button>
                  <button class="toggle-pill" type="button">⚡ 자동전환</button>
                  <button class="del-btn" type="button">✕</button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildPromoHtml() {
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 440px;
      height: 280px;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard', 'Noto Sans KR', sans-serif;
    }
    .promo {
      width: 440px;
      height: 280px;
      padding: 28px 30px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background:
        radial-gradient(circle at 88% 18%, rgba(45, 212, 191, 0.34), transparent 46%),
        radial-gradient(circle at 12% 88%, rgba(59, 130, 246, 0.38), transparent 48%),
        linear-gradient(135deg, #0b132b 0%, #10254c 52%, #0e3844 100%);
      color: #ffffff;
    }
    .top {
      display: flex;
      align-items: center;
      gap: 16px;
    }
    .icon {
      width: 64px;
      height: 64px;
      border-radius: 16px;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.36);
      flex-shrink: 0;
    }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.14);
      border: 1px solid rgba(255, 255, 255, 0.2);
      font-size: 11px;
      font-weight: 700;
      color: #bae6fd;
      margin-bottom: 6px;
    }
    h1 {
      margin: 0;
      font-size: 25px;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.2;
    }
    .sub {
      margin: 0;
      font-size: 14px;
      line-height: 1.5;
      color: #cbd5e1;
    }
    .chips {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .chip {
      padding: 5px 10px;
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.56);
      border: 1px solid rgba(148, 163, 184, 0.28);
      font-size: 11.5px;
      font-weight: 700;
      color: #e2e8f0;
    }
  </style>
</head>
<body>
  <div class="promo">
    <div class="top">
      <img class="icon" src="/icons/icon128.png" alt="EBS 라디오" />
      <div>
        <div class="badge">EBS FM · 반디 외국어 전문</div>
        <h1>EBS 라디오 플레이어</h1>
      </div>
    </div>
    <p class="sub">팝업을 닫아도 이어지는 실시간 백그라운드 청취, 오늘 편성표, 관심 방송 알림까지 한 번에.</p>
    <div class="chips">
      <span class="chip">▶ 백그라운드 재생</span>
      <span class="chip">☰ 오늘 편성표</span>
      <span class="chip">🔔 알림 &amp; 자동 전환</span>
    </div>
  </div>
</body>
</html>`;
}

async function captureAllViaAside(baseUrl) {
  const replScript = `
    const tab = await openTab('about:blank');
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(${JSON.stringify(`${baseUrl}/shot1.html`)}, { waitUntil: 'load' });
      await sleep(250);
      const b1 = await page.screenshot();

      await page.goto(${JSON.stringify(`${baseUrl}/shot2.html`)}, { waitUntil: 'load' });
      await sleep(250);
      const b2 = await page.screenshot();

      await page.setViewportSize({ width: 440, height: 280 });
      await page.goto(${JSON.stringify(`${baseUrl}/promo.html`)}, { waitUntil: 'load' });
      await sleep(250);
      const b3 = await page.screenshot();

      console.log('ASSETS_B64_START' + JSON.stringify({
        shot1: b1.toString('base64'),
        shot2: b2.toString('base64'),
        promo: b3.toString('base64'),
      }) + 'ASSETS_B64_END');
    } finally {
      await closeTab(tab);
    }
  `;

  const stdout = await new Promise((resolveCapture, rejectCapture) => {
    const child = spawn('aside', ['repl', replScript], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      err += chunk.toString();
    });

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      rejectCapture(new Error('aside repl screenshot timed out after 60s'));
    }, 60_000);

    child.on('error', (e) => {
      clearTimeout(timer);
      rejectCapture(e);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        rejectCapture(new Error(`aside repl failed (${code}): ${err || out}`));
        return;
      }
      resolveCapture(out);
    });
  });

  const match = stdout.match(/ASSETS_B64_START([\s\S]*?)ASSETS_B64_END/);
  if (!match) {
    throw new Error(`Failed to parse ASSETS_B64 payload from aside repl output:\n${stdout.slice(0, 1000)}`);
  }
  return JSON.parse(match[1]);
}

function saveAsRgbPng(base64Data, outPath, width, height) {
  const rawPath = `${outPath}.raw`;
  writeFileSync(rawPath, Buffer.from(base64Data, 'base64'));
  try {
    execFileSync(
      'python3',
      [
        '-c',
        `
from PIL import Image
im = Image.open(${JSON.stringify(rawPath)}).convert("RGB")
if im.size != (${width}, ${height}):
    im = im.resize((${width}, ${height}), Image.Resampling.LANCZOS)
im.save(${JSON.stringify(outPath)}, format="PNG", optimize=True)
print(${JSON.stringify(outPath)}, im.size, im.mode)
`,
      ],
      { stdio: 'inherit' },
    );
  } finally {
    rmSync(rawPath, { force: true });
  }
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });

  const routes = {
    '/popup.css': { type: 'text/css; charset=utf-8', body: readFileSync(join(ROOT, 'src/popup/popup.css')) },
    '/icons/icon32.png': { type: 'image/png', body: readFileSync(join(ROOT, 'icons/icon32.png')) },
    '/icons/icon128.png': { type: 'image/png', body: readFileSync(join(ROOT, 'icons/icon128.png')) },
    '/shot1.html': { type: 'text/html; charset=utf-8', body: buildShot1Html() },
    '/shot2.html': { type: 'text/html; charset=utf-8', body: buildShot2Html() },
    '/promo.html': { type: 'text/html; charset=utf-8', body: buildPromoHtml() },
  };

  const server = http.createServer((req, res) => {
    const entry = routes[req.url];
    if (!entry) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': entry.type });
    res.end(entry.body);
  });

  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const assets = await captureAllViaAside(baseUrl);
    saveAsRgbPng(assets.shot1, join(OUT_DIR, 'screenshot-1-player-1280x800.png'), 1280, 800);
    saveAsRgbPng(assets.shot2, join(OUT_DIR, 'screenshot-2-alerts-dark-1280x800.png'), 1280, 800);
    saveAsRgbPng(assets.promo, join(OUT_DIR, 'promo-small-440x280.png'), 440, 280);
  } finally {
    server.close();
  }
}

main();
