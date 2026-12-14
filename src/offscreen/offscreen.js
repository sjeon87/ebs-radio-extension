import { MESSAGE_TYPES, TARGETS } from '../shared/constants.js';
import { sendMessageSafe } from '../shared/browser-api.js';
import { RadioPlayerEngine } from '../shared/player-engine.js';

const mediaElement = document.getElementById('ebs-player');

const engine = new RadioPlayerEngine({
  mediaElement,
  onStateChange: (state) => {
    sendMessageSafe({
      target: TARGETS.BACKGROUND,
      type: MESSAGE_TYPES.AUDIO_STATE_CHANGED,
      payload: { state },
    }).catch(() => {});
  },
  onMediaAction: (action) => {
    sendMessageSafe({
      target: TARGETS.BACKGROUND,
      type: MESSAGE_TYPES.MEDIA_SESSION_ACTION,
      payload: { action },
    }).catch(() => {});
  },
});

globalThis.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== TARGETS.OFFSCREEN) {
    return false;
  }

  const handle = async () => {
    const { type, payload = {} } = message;
    switch (type) {
      case MESSAGE_TYPES.OFFSCREEN_GET_STATE:
        return { state: engine.getState() };
      case MESSAGE_TYPES.OFFSCREEN_PLAY:
        return { state: await engine.play(payload.channelId, payload) };
      case MESSAGE_TYPES.OFFSCREEN_STOP:
        return { state: engine.stop() };
      case MESSAGE_TYPES.OFFSCREEN_FADE_STOP:
        return { state: await engine.fadeOutAndStop(payload.durationMs ?? 1500) };
      case MESSAGE_TYPES.OFFSCREEN_SET_VOLUME:
        return { state: engine.setVolume(payload.volume) };
      case MESSAGE_TYPES.OFFSCREEN_SET_MUTE:
        return { state: engine.setMuted(payload.muted) };
      case MESSAGE_TYPES.OFFSCREEN_UPDATE_METADATA:
        engine.updateMetadata(payload.metadata);
        return { state: engine.getState() };
      default:
        return { state: engine.getState() };
    }
  };

  handle()
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ error: err?.message || String(err), state: engine.getState() }));

  return true;
});
