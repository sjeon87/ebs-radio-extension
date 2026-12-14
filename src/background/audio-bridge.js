import { MESSAGE_TYPES, TARGETS } from '../shared/constants.js';
import { isChromiumOffscreenSupported, sendMessageSafe } from '../shared/browser-api.js';
import { RadioPlayerEngine } from '../shared/player-engine.js';

const OFFSCREEN_URL = 'offscreen/offscreen.html';

export function createAudioBridge({ onStateChange, onMediaAction }) {
  if (isChromiumOffscreenSupported()) {
    return createChromiumOffscreenBridge();
  }
  return createFirefoxInPageBridge({ onStateChange, onMediaAction });
}

function createChromiumOffscreenBridge() {
  let creatingPromise = null;

  async function hasOffscreenDocument() {
    if (globalThis.chrome?.runtime?.getContexts) {
      const url = globalThis.chrome.runtime.getURL(OFFSCREEN_URL);
      const contexts = await globalThis.chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [url],
      });
      return contexts.length > 0;
    }
    if (globalThis.chrome?.offscreen?.hasDocument) {
      return globalThis.chrome.offscreen.hasDocument();
    }
    return false;
  }

  async function ensureOffscreenDocument() {
    if (await hasOffscreenDocument()) {
      return;
    }
    if (creatingPromise) {
      await creatingPromise;
      return;
    }

    creatingPromise = globalThis.chrome.offscreen
      .createDocument({
        url: OFFSCREEN_URL,
        reasons: ['AUDIO_PLAYBACK'],
        justification: 'EBS 라디오 실시간 스트림 백그라운드 재생',
      })
      .finally(() => {
        creatingPromise = null;
      });

    await creatingPromise;
  }

  async function sendToOffscreen(type, payload = {}) {
    const message = { target: TARGETS.OFFSCREEN, type, payload };
    let res = await sendMessageSafe(message);
    if (res === null) {
      // Offscreen script might still be initializing its listener; retry once briefly
      await new Promise((r) => setTimeout(r, 100));
      res = await sendMessageSafe(message);
    }
    return res?.state ?? null;
  }

  return {
    async getLiveAudioState(defaults = { volume: 0.85, muted: false }) {
      const exists = await hasOffscreenDocument();
      if (!exists) {
        return {
          status: 'idle',
          channelId: null,
          volume: defaults.volume,
          muted: defaults.muted,
          streamUrl: null,
          errorMessage: null,
        };
      }
      const state = await sendToOffscreen(MESSAGE_TYPES.OFFSCREEN_GET_STATE);
      return (
        state || {
          status: 'idle',
          channelId: null,
          volume: defaults.volume,
          muted: defaults.muted,
          streamUrl: null,
          errorMessage: null,
        }
      );
    },

    async play(channelId, options = {}) {
      await ensureOffscreenDocument();
      return sendToOffscreen(MESSAGE_TYPES.OFFSCREEN_PLAY, { channelId, ...options });
    },

    async stop() {
      if (!(await hasOffscreenDocument())) {
        return null;
      }
      return sendToOffscreen(MESSAGE_TYPES.OFFSCREEN_STOP);
    },

    async fadeOutAndStop(durationMs = 1500) {
      if (!(await hasOffscreenDocument())) {
        return null;
      }
      return sendToOffscreen(MESSAGE_TYPES.OFFSCREEN_FADE_STOP, { durationMs });
    },

    async setVolume(volume) {
      if (!(await hasOffscreenDocument())) {
        return null;
      }
      return sendToOffscreen(MESSAGE_TYPES.OFFSCREEN_SET_VOLUME, { volume });
    },

    async setMuted(muted) {
      if (!(await hasOffscreenDocument())) {
        return null;
      }
      return sendToOffscreen(MESSAGE_TYPES.OFFSCREEN_SET_MUTE, { muted });
    },

    async updateMetadata(metadata) {
      if (!(await hasOffscreenDocument())) {
        return;
      }
      await sendToOffscreen(MESSAGE_TYPES.OFFSCREEN_UPDATE_METADATA, { metadata });
    },
  };
}

function createFirefoxInPageBridge({ onStateChange, onMediaAction }) {
  let engine = null;

  function ensureEngine() {
    if (engine) return engine;
    const mediaElement = globalThis.document?.getElementById('ebs-player');
    if (!mediaElement) {
      throw new Error('Firefox background audio element (#ebs-player) not found');
    }
    engine = new RadioPlayerEngine({
      mediaElement,
      onStateChange,
      onMediaAction,
    });
    return engine;
  }

  return {
    async getLiveAudioState(defaults = { volume: 0.85, muted: false }) {
      if (!engine) {
        return {
          status: 'idle',
          channelId: null,
          volume: defaults.volume,
          muted: defaults.muted,
          streamUrl: null,
          errorMessage: null,
        };
      }
      return engine.getState();
    },

    async play(channelId, options = {}) {
      return ensureEngine().play(channelId, options);
    },

    async stop() {
      if (!engine) return null;
      return engine.stop();
    },

    async fadeOutAndStop(durationMs = 1500) {
      if (!engine) return null;
      return engine.fadeOutAndStop(durationMs);
    },

    async setVolume(volume) {
      if (!engine) return null;
      return engine.setVolume(volume);
    },

    async setMuted(muted) {
      if (!engine) return null;
      return engine.setMuted(muted);
    },

    async updateMetadata(metadata) {
      if (!engine) return;
      engine.updateMetadata(metadata);
    },
  };
}
