# EBS 라디오 플레이어 확장 프로그램 (EBS FM · 반디 외국어 전문)

**EBS FM (104.5 MHz)** 과 **반디 외국어 전문 (인터넷 전용)** 두 채널을 브라우저 백그라운드에서 안정적으로 청취하고, 오늘 편성표 확인·관심 방송 시작 알림·자동 채널 전환까지 제공하는 브라우저 확장 프로그램입니다.

👉 **[Chrome 웹 스토어에서 설치하기](https://chromewebstore.google.com/detail/ebs-%EB%9D%BC%EB%94%94%EC%98%A4-%ED%94%8C%EB%A0%88%EC%9D%B4%EC%96%B4-fm-%C2%B7-%EB%B0%98%EB%94%94/ekgpbkoejfinnnjelbckffjpcdeokjjg?hl=ko)**

- **Chromium 계열 (Chrome / Brave / Edge / Arc / Whale)**: Manifest V3 + `chrome.offscreen` 백그라운드 오디오 엔진 (`dist/chromium`)
- **Firefox**: Manifest V2 + Persistent Background Page 오디오 엔진 (`dist/firefox`)

## 주요 기능

1. **2채널 백그라운드 실시간 청취 & 독립 창 모드**
   - 팝업을 닫아도 끊김 없이 연속 재생 (HLS 스트리밍 + 네트워크 끊김 자동 재연결 + EBS FM 보조 스트림 폴백)
   - 팝업 우측 상단 버튼으로 크기 조절 가능한 **독립 창** 분리 지원 (팝업과 상태 실시간 동기화)
   - FM / 반디 채널 탭 전환 시 현재 청취 중인 방송을 끊지 않고 편성표만 먼저 확인한 뒤 `채널 전환` 버튼으로 전환 가능
   - OS 미디어 키 및 시스템 미디어 컨트롤(MediaSession API) 연동
2. **현재 방송 정보 & 실시간 진행률**
   - 프로그램 제목, 부제, 진행자, 썸네일, 시작/종료 시각, 남은 시간 및 진행률 바, 다음 방송 미리보기
   - 프로그램 홈페이지 및 EBS 온에어 웹페이지 바로가기
3. **오늘 편성표**
   - EBS 방송일(`05:00`~`28:00` KST) 기준 전체 편성표 조회, 현재 방송 자동 하이라이트 및 스크롤
   - 반디 외국어 전문 채널의 2분 간격 `라디오 캠페인` 항목 숨김 필터
4. **볼륨 · 음소거 · 취침 타이머 · 툴바 상태**
   - 음량(0~100%) 및 음소거 상태 저장
   - 취침 타이머(`현재 방송 종료 시`, `15분`, `30분`, `45분`, `60분`) 만료 시 서서히 페이드아웃 정지
   - 툴바 아이콘 배지(`FM` / `반디` / `...`) 및 마우스오버 툴팁으로 현재 방송 표시
   - 라이트 / 다크 / 시스템 테마 지원
5. **관심 방송 시작 알림 & 자동 채널 전환**
   - 편성표 또는 현재 방송 카드에서 `🔔` 버튼으로 프로그램 등록 (오늘 편성된 관심 방송만 표시, 현재 방송 중 항목 강조, 방송 시간 겹침 경고 및 현재 시각 표시선 제공)
   - 알림 시점 설정(`정각`, `1분 전`, `3분 전`, `5분 전`) 및 알림 클릭 시 해당 채널 즉시 재생
   - 프로그램별 자동 채널 전환 토글 + 전역 조건(`청취 중일 때만 전환` / `꺼져 있어도 자동 재생`) 및 알림 테스트 버튼

## 빌드 방법

```bash
npm install
npm run build      # dist/chromium/ 및 dist/firefox/ 생성
npm run package    # dist/ebs-radio-chromium.zip 및 dist/ebs-radio-firefox.xpi 생성
```

아이콘을 재생성하려면(Python Pillow 필요):

```bash
npm run icons
```

## 브라우저 설치 방법

### Chrome / Brave / Edge 등 Chromium 계열

#### Chrome 웹 스토어에서 설치 (권장)
- [Chrome 웹 스토어 - EBS 라디오 플레이어 (FM · 반디)](https://chromewebstore.google.com/detail/ebs-%EB%9D%BC%EB%94%94%EC%98%A4-%ED%94%8C%EB%A0%88%EC%9D%B4%EC%96%B4-fm-%C2%B7-%EB%B0%98%EB%94%94/ekgpbkoejfinnnjelbckffjpcdeokjjg?hl=ko) 페이지에서 **Chrome에 추가**를 클릭합니다.

#### 수동 설치 (직접 빌드한 경우)
1. 주소창에 `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`)를 엽니다.
2. 우측 상단의 **개발자 모드(Developer mode)**를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다(Load unpacked)**를 클릭하고 `dist/chromium` 폴더를 선택합니다.

### Firefox
1. 주소창에 `about:debugging#/runtime/this-firefox` 를 입력합니다.
2. **임시 부가 기능 로드(Load Temporary Add-on...)**를 클릭합니다.
3. `dist/firefox/manifest.json` 파일을 선택합니다.

> 영구 설치를 원하면 `npm run package`로 생성된 `dist/ebs-radio-firefox.xpi`를 Firefox 부가 기능 서명 절차에 따라 서명 후 설치하거나 Developer Edition/Nightly에서 서명 설정(`xpinstall.signatures.required = false`) 후 설치할 수 있습니다.

## 키보드 단축키

- `Alt+Shift+P`: 재생 / 정지 토글
- `Alt+Shift+C`: EBS FM ↔ 반디 외국어 전문 채널 전환
- `Alt+Shift+M`: 음소거 토글

*(단축키는 `chrome://extensions/shortcuts` 또는 Firefox `about:addons` 확장 프로그램 설정에서 변경할 수 있습니다.)*

## 테스트

```bash
npm test
```

## 후원

이 확장 프로그램이 도움이 되었다면 커피 한 잔으로 응원해 주세요!

<a href="https://buymeacoffee.com/lungo" target="_blank" rel="noopener noreferrer">
  <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="40" />
</a>
