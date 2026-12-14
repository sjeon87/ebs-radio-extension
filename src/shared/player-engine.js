import { CHANNELS } from './constants.js';
import { getExtensionUrl } from './browser-api.js';

const MAX_NETWORK_RETRIES_PER_STREAM = 2;
const STALL_WATCHDOG_MS = 15_000;
const MEDIA_RECOVERY_COOLDOWN_MS = 5_000;

export class RadioPlayerEngine {
  constructor({ mediaElement, onStateChange, onMediaAction }) {
    if (!mediaElement) {
      throw new Error('mediaElement is required');
    }
    this.media = mediaElement;
    this.onStateChange = onStateChange || (() => {});
    this.onMediaAction = onMediaAction || (() => {});

    this.hls = null;
    this.retryTimer = null;
    this.stallTimer = null;
    this.fadeTimer = null;

    this.playSessionId = 0;
    this.streamIndex = 0;
    this.networkRetries = 0;
    this.mediaErrorCount = 0;
    this.lastMediaRecoveryAt = 0;

    this.state = {
      status: 'idle', // 'idle' | 'loading' | 'playing' | 'reconnecting' | 'error'
      channelId: null,
      volume: 0.85,
      muted: false,
      streamUrl: null,
      errorMessage: null,
    };
    this.metadata = null;

    this._bindMediaEvents();
    this._bindMediaSession();
  }

  getState() {
    return { ...this.state };
  }

  _emitState(patch = {}) {
    this.state = { ...this.state, ...patch };
    this.onStateChange(this.getState());
  }

  _clearTimers() {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.stallTimer) {
      clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
    if (this.fadeTimer) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  _destroyHls() {
    if (this.hls) {
      try {
        this.hls.destroy();
      } catch {
        // ignore cleanup errors
      }
      this.hls = null;
    }
  }

  _applyAudioProps(volume, muted) {
    const clampedVol = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : this.state.volume));
    const isMuted = Boolean(muted);
    this.media.volume = clampedVol;
    this.media.muted = isMuted;
    return { volume: clampedVol, muted: isMuted };
  }

  _bindMediaEvents() {
    this.media.addEventListener('playing', () => {
      if (this.state.status === 'idle') return;
      if (this.stallTimer) {
        clearTimeout(this.stallTimer);
        this.stallTimer = null;
      }
      this.networkRetries = 0;
      this.mediaErrorCount = 0;
      this._emitState({ status: 'playing', errorMessage: null });
      this._updateMediaSessionPlaybackState('playing');
    });

    const onStallOrWaiting = () => {
      if (this.state.status !== 'playing' && this.state.status !== 'loading') return;
      if (this.stallTimer) return;
      const sessionId = this.playSessionId;
      this.stallTimer = setTimeout(() => {
        this.stallTimer = null;
        if (sessionId !== this.playSessionId) return;
        if (this.state.status === 'idle') return;
        this._handleRecoverableFailure('스트림 버퍼링이 지연되어 재연결합니다.');
      }, STALL_WATCHDOG_MS);
    };

    this.media.addEventListener('waiting', onStallOrWaiting);
    this.media.addEventListener('stalled', onStallOrWaiting);

    this.media.addEventListener('error', () => {
      if (this.state.status === 'idle') return;
      // When hls.js is active, hls.js handles error events itself unless native playback failed
      if (!this.hls) {
        this._handleRecoverableFailure('오디오 스트림 오류가 발생했습니다.');
      }
    });
  }

  _bindMediaSession() {
    const ms = globalThis.navigator?.mediaSession;
    if (!ms) return;
    const handlers = [
      ['play', () => this.onMediaAction('play')],
      ['pause', () => this.onMediaAction('pause')],
      ['stop', () => this.onMediaAction('stop')],
      ['previoustrack', () => this.onMediaAction('previoustrack')],
      ['nexttrack', () => this.onMediaAction('nexttrack')],
    ];
    for (const [action, fn] of handlers) {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        // Some browsers do not support every MediaSession action
      }
    }
  }

  _updateMediaSessionPlaybackState(playbackState) {
    const ms = globalThis.navigator?.mediaSession;
    if (!ms) return;
    try {
      ms.playbackState = playbackState;
    } catch {
      // ignore
    }
  }

  updateMetadata(metadata) {
    this.metadata = metadata || null;
    const ms = globalThis.navigator?.mediaSession;
    if (!ms || typeof globalThis.MediaMetadata !== 'function') return;

    const channel = CHANNELS[this.state.channelId || metadata?.channelId];
    const title = metadata?.title || channel?.name || 'EBS 라디오';
    const artist = metadata?.hosts ? `${channel?.name || 'EBS'} · ${metadata.hosts}` : (channel?.name || 'EBS 라디오');
    const album = metadata?.subTitle || channel?.subtitle || '';
    const artworkSrc = metadata?.thumbnailUrl || getExtensionUrl('icons/icon128.png');

    try {
      ms.metadata = new globalThis.MediaMetadata({
        title,
        artist,
        album,
        artwork: [{ src: artworkSrc, sizes: '128x128', type: 'image/png' }],
      });
    } catch {
      // ignore invalid artwork or unsupported metadata fields
    }
  }

  async play(channelId, options = {}) {
    const channel = CHANNELS[channelId];
    if (!channel) {
      this._emitState({
        status: 'error',
        errorMessage: `알 수 없는 채널입니다: ${channelId}`,
      });
      return this.getState();
    }

    this._clearTimers();
    this._destroyHls();

    this.playSessionId += 1;
    const sessionId = this.playSessionId;

    this.streamIndex = options.streamIndex ?? 0;
    this.networkRetries = options.networkRetries ?? 0;
    this.mediaErrorCount = 0;

    const audioProps = this._applyAudioProps(
      options.volume !== undefined ? options.volume : this.state.volume,
      options.muted !== undefined ? options.muted : this.state.muted,
    );

    if (options.metadata) {
      this.metadata = options.metadata;
    }

    const streamUrl = channel.streams[this.streamIndex] || channel.streams[0];
    this._emitState({
      status: options.isReconnect ? 'reconnecting' : 'loading',
      channelId,
      streamUrl,
      volume: audioProps.volume,
      muted: audioProps.muted,
      errorMessage: null,
    });
    this.updateMetadata(this.metadata);

    const HlsCtor = globalThis.Hls;
    if (HlsCtor && HlsCtor.isSupported()) {
      const hls = new HlsCtor({
        enableWorker: false,
        lowLatencyMode: false,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 6,
        backBufferLength: 30,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        manifestLoadingTimeOut: 10000,
        manifestLoadingMaxRetry: 2,
        levelLoadingTimeOut: 10000,
        fragLoadingTimeOut: 15000,
      });
      this.hls = hls;

      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
        if (sessionId !== this.playSessionId) return;
        this._attemptMediaPlay(sessionId);
      });

      hls.on(HlsCtor.Events.ERROR, (_event, data) => {
        if (sessionId !== this.playSessionId) return;
        if (!data?.fatal) return;

        if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) {
          this._handleRecoverableFailure('방송 스트림 네트워크 연결이 불안정합니다.');
          return;
        }

        if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
          const now = Date.now();
          if (now - this.lastMediaRecoveryAt > MEDIA_RECOVERY_COOLDOWN_MS && this.mediaErrorCount < 2) {
            this.lastMediaRecoveryAt = now;
            this.mediaErrorCount += 1;
            if (this.mediaErrorCount === 2) {
              hls.swapAudioCodec();
            }
            hls.recoverMediaError();
            return;
          }
          this._handleRecoverableFailure('오디오 디코딩 오류로 재연결합니다.');
          return;
        }

        this._handleRecoverableFailure('스트림 재생 중 오류가 발생했습니다.');
      });

      hls.loadSource(streamUrl);
      hls.attachMedia(this.media);
      return this.getState();
    }

    if (this.media.canPlayType('application/vnd.apple.mpegurl')) {
      this.media.src = streamUrl;
      this.media.load();
      await this._attemptMediaPlay(sessionId);
      return this.getState();
    }

    this._emitState({
      status: 'error',
      errorMessage: '현재 브라우저에서 HLS 오디오 재생을 지원하지 않습니다.',
    });
    return this.getState();
  }

  async _attemptMediaPlay(sessionId) {
    try {
      await this.media.play();
      if (sessionId !== this.playSessionId) return;
      this._emitState({ status: 'playing', errorMessage: null });
      this._updateMediaSessionPlaybackState('playing');
    } catch (error) {
      if (sessionId !== this.playSessionId) return;
      const errName = error?.name || '';
      if (errName === 'NotAllowedError') {
        this._destroyHls();
        this._emitState({
          status: 'error',
          errorMessage: '브라우저 자동 재생이 차단되었습니다. 재생 버튼을 눌러 주세요.',
        });
        return;
      }
      this._handleRecoverableFailure(`재생을 시작할 수 없습니다: ${error?.message || errName}`);
    }
  }

  _handleRecoverableFailure(reasonMessage) {
    const channel = CHANNELS[this.state.channelId];
    if (!channel) {
      this._emitState({ status: 'error', errorMessage: reasonMessage });
      return;
    }

    const sessionId = this.playSessionId;
    this._clearTimers();
    this._destroyHls();

    if (this.networkRetries < MAX_NETWORK_RETRIES_PER_STREAM) {
      const nextRetry = this.networkRetries + 1;
      const delayMs = nextRetry * 1500;
      this._emitState({
        status: 'reconnecting',
        errorMessage: `${reasonMessage} (${nextRetry}차 재시도 중...)`,
      });
      this.retryTimer = setTimeout(() => {
        if (sessionId !== this.playSessionId) return;
        this.play(channel.id, {
          streamIndex: this.streamIndex,
          networkRetries: nextRetry,
          isReconnect: true,
        });
      }, delayMs);
      return;
    }

    if (this.streamIndex + 1 < channel.streams.length) {
      const nextStreamIndex = this.streamIndex + 1;
      this._emitState({
        status: 'reconnecting',
        errorMessage: '보조 스트림으로 전환 중입니다...',
      });
      this.retryTimer = setTimeout(() => {
        if (sessionId !== this.playSessionId) return;
        this.play(channel.id, {
          streamIndex: nextStreamIndex,
          networkRetries: 0,
          isReconnect: true,
        });
      }, 600);
      return;
    }

    this._emitState({
      status: 'error',
      errorMessage: '방송 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.',
    });
    this._updateMediaSessionPlaybackState('none');
  }

  stop() {
    this.playSessionId += 1;
    this._clearTimers();
    this._destroyHls();

    try {
      this.media.pause();
      this.media.removeAttribute('src');
      this.media.load();
    } catch {
      // ignore DOM reset errors
    }

    // Restore user volume in case fade-out was active
    this.media.volume = this.state.volume;
    this._emitState({
      status: 'idle',
      streamUrl: null,
      errorMessage: null,
    });
    this._updateMediaSessionPlaybackState('none');
    return this.getState();
  }

  fadeOutAndStop(durationMs = 1500) {
    if (this.state.status === 'idle') {
      return Promise.resolve(this.getState());
    }
    if (this.fadeTimer) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }

    const startVol = this.media.muted ? 0 : this.media.volume;
    if (startVol <= 0.01 || durationMs <= 0) {
      return Promise.resolve(this.stop());
    }

    const steps = 15;
    const stepMs = Math.max(30, Math.floor(durationMs / steps));
    let step = 0;
    const savedVolume = this.state.volume;

    return new Promise((resolve) => {
      this.fadeTimer = setInterval(() => {
        step += 1;
        const factor = Math.max(0, 1 - step / steps);
        this.media.volume = startVol * factor;
        if (step >= steps) {
          clearInterval(this.fadeTimer);
          this.fadeTimer = null;
          this.state.volume = savedVolume;
          resolve(this.stop());
        }
      }, stepMs);
    });
  }

  setVolume(volume) {
    const props = this._applyAudioProps(volume, this.state.muted);
    this._emitState({ volume: props.volume });
    return this.getState();
  }

  setMuted(muted) {
    const props = this._applyAudioProps(this.state.volume, muted);
    this._emitState({ muted: props.muted });
    return this.getState();
  }
}
