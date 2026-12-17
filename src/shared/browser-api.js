const memorySessionFallback = new Map();

export function getApi() {
  return globalThis.browser ?? globalThis.chrome;
}

export function isFirefoxRuntime() {
  return typeof globalThis.browser !== 'undefined' && !isChromiumOffscreenSupported();
}

export function isChromiumOffscreenSupported() {
  return Boolean(globalThis.chrome?.offscreen);
}

function invokeCallbackApi(ctx, methodName, ...args) {
  const fn = ctx?.[methodName];
  if (typeof fn !== 'function') {
    return Promise.reject(new Error(`Extension API method unavailable: ${methodName}`));
  }

  if (typeof globalThis.browser !== 'undefined') {
    return Promise.resolve(fn.apply(ctx, args));
  }

  return new Promise((resolve, reject) => {
    try {
      fn.call(ctx, ...args, (result) => {
        const lastError = globalThis.chrome?.runtime?.lastError;
        if (lastError) {
          reject(new Error(lastError.message));
          return;
        }
        resolve(result);
      });
    } catch (error) {
      reject(error);
    }
  });
}

export function getExtensionUrl(path) {
  const api = getApi();
  if (api?.runtime?.getURL) {
    return api.runtime.getURL(path);
  }
  return path;
}

export async function storageLocalGet(keys) {
  const api = getApi();
  return invokeCallbackApi(api.storage.local, 'get', keys);
}

export async function storageLocalSet(items) {
  const api = getApi();
  return invokeCallbackApi(api.storage.local, 'set', items);
}

export async function storageSessionGet(keys) {
  const api = getApi();
  if (api?.storage?.session) {
    return invokeCallbackApi(api.storage.session, 'get', keys);
  }
  const keyList = Array.isArray(keys)
    ? keys
    : typeof keys === 'string'
      ? [keys]
      : keys && typeof keys === 'object'
        ? Object.keys(keys)
        : Array.from(memorySessionFallback.keys());

  const out = {};
  for (const key of keyList) {
    if (memorySessionFallback.has(key)) {
      out[key] = memorySessionFallback.get(key);
    } else if (keys && typeof keys === 'object' && !Array.isArray(keys) && key in keys) {
      out[key] = keys[key];
    }
  }
  return out;
}

export async function storageSessionSet(items) {
  const api = getApi();
  if (api?.storage?.session) {
    return invokeCallbackApi(api.storage.session, 'set', items);
  }
  for (const [k, v] of Object.entries(items)) {
    memorySessionFallback.set(k, v);
  }
}

export async function sendMessage(message) {
  const api = getApi();
  return invokeCallbackApi(api.runtime, 'sendMessage', message);
}

export async function sendMessageSafe(message) {
  try {
    return await sendMessage(message);
  } catch (error) {
    const msg = String(error?.message || error || '');
    if (
      msg.includes('Receiving end does not exist') ||
      msg.includes('Could not establish connection') ||
      msg.includes('The message port closed')
    ) {
      return null;
    }
    throw error;
  }
}

export async function alarmsCreate(name, alarmInfo) {
  const api = getApi();
  // chrome.alarms.create returns void synchronously in Chrome MV2/MV3, Promise in some wrappers
  const res = api.alarms.create(name, alarmInfo);
  if (res && typeof res.then === 'function') {
    await res;
  }
}

export async function alarmsClear(name) {
  const api = getApi();
  return invokeCallbackApi(api.alarms, 'clear', name);
}

export async function alarmsGetAll() {
  const api = getApi();
  return invokeCallbackApi(api.alarms, 'getAll');
}

export async function notificationsCreate(notificationId, options) {
  const api = getApi();
  const payload = { ...options };
  if (!isChromiumOffscreenSupported()) {
    delete payload.buttons;
  }
  return invokeCallbackApi(api.notifications, 'create', notificationId, payload);
}

export async function notificationsClear(notificationId) {
  const api = getApi();
  return invokeCallbackApi(api.notifications, 'clear', notificationId);
}

function getActionApi() {
  const api = getApi();
  return api.action ?? api.browserAction;
}

export async function actionSetBadgeText(details) {
  const actionApi = getActionApi();
  if (!actionApi?.setBadgeText) return;
  const res = actionApi.setBadgeText(details);
  if (res && typeof res.then === 'function') {
    await res;
  }
}

export async function actionSetBadgeBackgroundColor(details) {
  const actionApi = getActionApi();
  if (!actionApi?.setBadgeBackgroundColor) return;
  const res = actionApi.setBadgeBackgroundColor(details);
  if (res && typeof res.then === 'function') {
    await res;
  }
}

export async function actionSetTitle(details) {
  const actionApi = getActionApi();
  if (!actionApi?.setTitle) return;
  const res = actionApi.setTitle(details);
  if (res && typeof res.then === 'function') {
    await res;
  }
}

export async function windowsCreate(createData) {
  const api = getApi();
  return invokeCallbackApi(api.windows, 'create', createData);
}

export async function windowsGet(windowId) {
  const api = getApi();
  return invokeCallbackApi(api.windows, 'get', windowId);
}

export async function windowsUpdate(windowId, updateInfo) {
  const api = getApi();
  return invokeCallbackApi(api.windows, 'update', windowId, updateInfo);
}

export async function openTab(url) {
  const api = getApi();
  try {
    const tab = await invokeCallbackApi(api.tabs, 'create', { url });
    if (tab?.windowId && api.windows?.update) {
      await windowsUpdate(tab.windowId, { focused: true }).catch(() => {});
    }
    return tab;
  } catch (error) {
    if (api.windows?.create) {
      return windowsCreate({ url, type: 'normal' });
    }
    throw error;
  }
}
