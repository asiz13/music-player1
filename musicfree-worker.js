let callSequence = 0;
const pendingHttp = new Map();
const providers = new Map();
const runningInWorker = typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope;
let sharedModulesPromise = null;

function postToHost(message) {
  if (runningInWorker) {
    self.postMessage(message);
    return;
  }
  self.dispatchEvent(new CustomEvent("musicfree-runtime-message", { detail: message }));
}

function requestHost(config) {
  return new Promise((resolve, reject) => {
    const requestId = `http-${++callSequence}`;
    pendingHttp.set(requestId, { resolve, reject });
    postToHost({ type: "http", requestId, config });
  });
}

function appendParams(url, params, serializer) {
  if (!params) return url;
  if (typeof serializer === "function") {
    const serialized = serializer(params);
    return serialized ? `${url}${url.includes("?") ? "&" : "?"}${serialized}` : url;
  }
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value == null) return;
    (Array.isArray(value) ? value : [value]).forEach(item => query.append(key, String(item)));
  });
  const serialized = query.toString();
  return serialized ? `${url}${url.includes("?") ? "&" : "?"}${serialized}` : url;
}

function mergeConfig(base, next) {
  return {
    ...base,
    ...next,
    headers: { ...(base.headers || {}), ...(next.headers || {}) }
  };
}

function createAxios(defaults = {}) {
  const requestInterceptors = [];
  const responseInterceptors = [];

  async function send(input) {
    let config = mergeConfig(defaults, input || {});
    for (const interceptor of requestInterceptors) config = await interceptor(config);

    let url = config.url || "";
    if (config.baseURL && !/^https?:\/\//i.test(url)) {
      url = `${String(config.baseURL).replace(/\/+$/, "")}/${String(url).replace(/^\/+/, "")}`;
    }
    url = appendParams(url, config.params, config.paramsSerializer);

    const headers = { ...(config.headers || {}) };
    let body = config.data;
    if (body != null && typeof body !== "string" && !(body instanceof ArrayBuffer)) {
      const contentType = Object.keys(headers).find(key => key.toLowerCase() === "content-type");
      if (contentType && String(headers[contentType]).includes("application/x-www-form-urlencoded")) {
        body = new URLSearchParams(body).toString();
      } else if (!(body instanceof FormData)) {
        body = JSON.stringify(body);
        if (!contentType) headers["Content-Type"] = "application/json";
      }
    }

    const timeout = Number(config.timeout) || 20000;
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timeout of ${timeout}ms exceeded`)), timeout);
    });

    try {
      const response = await Promise.race([
        requestHost({
          url,
          method: String(config.method || "GET").toUpperCase(),
          headers,
          body: body == null ? null : String(body),
          responseType: config.responseType || "text"
        }),
        timeoutPromise
      ]);
      let data = response.body;
      if (config.responseType === "arraybuffer") {
        data = new TextEncoder().encode(data).buffer;
      } else if (config.responseType !== "text") {
        const contentType = String(response.headers?.["content-type"] || "").toLowerCase();
        if (contentType.includes("json") || /^[\s]*[\[{]/.test(data)) {
          try { data = JSON.parse(data); } catch {}
        }
      }

      const result = {
        data,
        status: response.status,
        statusText: response.statusText || "",
        headers: response.headers || {},
        config,
        request: null
      };
      const valid = config.validateStatus
        ? config.validateStatus(result.status)
        : result.status >= 200 && result.status < 300;
      if (!valid) {
        const error = new Error(`Request failed with status code ${result.status}`);
        error.response = result;
        error.config = config;
        throw error;
      }
      let output = result;
      for (const interceptor of responseInterceptors) output = await interceptor(output);
      return output;
    } finally {
      clearTimeout(timer);
    }
  }

  const client = config => send(config);
  client.request = send;
  client.get = (url, config = {}) => send({ ...config, method: "GET", url });
  client.delete = (url, config = {}) => send({ ...config, method: "DELETE", url });
  client.head = (url, config = {}) => send({ ...config, method: "HEAD", url });
  client.options = (url, config = {}) => send({ ...config, method: "OPTIONS", url });
  client.post = (url, data, config = {}) => send({ ...config, method: "POST", url, data });
  client.put = (url, data, config = {}) => send({ ...config, method: "PUT", url, data });
  client.patch = (url, data, config = {}) => send({ ...config, method: "PATCH", url, data });
  client.create = config => createAxios(mergeConfig(defaults, config || {}));
  client.all = Promise.all.bind(Promise);
  client.spread = callback => values => callback(...values);
  client.isCancel = error => Boolean(error?.__CANCEL__);
  client.CancelToken = {
    source: () => {
      let cancel;
      const promise = new Promise(resolve => { cancel = resolve; });
      return { token: { promise }, cancel };
    }
  };
  client.defaults = defaults;
  client.interceptors = {
    request: {
      use(onFulfilled) { requestInterceptors.push(onFulfilled); return requestInterceptors.length - 1; },
      eject(index) { if (requestInterceptors[index]) requestInterceptors[index] = value => value; }
    },
    response: {
      use(onFulfilled) { responseInterceptors.push(onFulfilled); return responseInterceptors.length - 1; },
      eject(index) { if (responseInterceptors[index]) responseInterceptors[index] = value => value; }
    }
  };
  client.default = client;
  return client;
}

const axios = createAxios();

async function ensureSharedModules() {
  if (self.MusicFreeVendor) return;
  if (sharedModulesPromise) return sharedModulesPromise;
  sharedModulesPromise = (async () => {
    if (runningInWorker) {
      importScripts(new URL("./vendor/musicfree-modules.js", self.location.href).href);
      if (!self.MusicFreeVendor) throw new Error("MusicFree 共享依赖未初始化");
      return;
    }

    const base = self.musicFreeRuntimeBaseUrl || document.baseURI;
    const src = new URL("./vendor/musicfree-modules.js", base).href;
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        reject(new Error("MusicFree 共享依赖加载失败"));
      };
      document.head.appendChild(script);
    });
    if (!self.MusicFreeVendor) throw new Error("MusicFree 共享依赖未初始化");
  })().catch(error => {
    sharedModulesPromise = null;
    throw error;
  });
  return sharedModulesPromise;
}

function pluginRequire(name) {
  if (name === "axios") return axios;
  if (name === "crypto-js" || name === "crypto-js/core") return self.CryptoJS;
  if (name === "buffer") return { Buffer: PluginBuffer };
  if (name === "@react-native-cookies/cookies") {
    return {
      get: async () => ({}),
      set: async () => undefined,
      flush: async () => undefined
    };
  }
  const vendor = self.MusicFreeVendor || {};
  const vendorModules = {
    cheerio: vendor.cheerio,
    dayjs: vendor.dayjs,
    he: vendor.he,
    qs: vendor.qs,
    "big-integer": vendor.bigInt,
    webdav: vendor.webdav
  };
  if (Object.prototype.hasOwnProperty.call(vendorModules, name)) {
    const value = vendorModules[name];
    if (value == null) throw new Error(`MusicFree 插件依赖尚未加载：${name}`);
    return value;
  }
  throw new Error(`MusicFree 插件依赖暂不支持：${name}`);
}

class PluginBuffer extends Uint8Array {
  static isBuffer(value) {
    return value instanceof Uint8Array;
  }

  static alloc(size, fill = 0) {
    const buffer = new PluginBuffer(Number(size) || 0);
    if (fill) buffer.fill(fill);
    return buffer;
  }

  static from(value, encoding) {
    if (value instanceof ArrayBuffer) return new PluginBuffer(value);
    if (ArrayBuffer.isView(value)) return new PluginBuffer(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
    if (encoding === "base64") {
      const decoded = atob(String(value));
      return Uint8Array.from(decoded, char => char.charCodeAt(0));
    }
    return new TextEncoder().encode(String(value));
  }

  static concat(buffers, totalLength) {
    const list = Array.from(buffers || []);
    const length = totalLength == null
      ? list.reduce((sum, buffer) => sum + (buffer?.byteLength || 0), 0)
      : Number(totalLength) || 0;
    const output = new PluginBuffer(length);
    let offset = 0;
    for (const buffer of list) {
      const bytes = buffer instanceof Uint8Array ? buffer : PluginBuffer.from(buffer);
      const available = Math.min(bytes.byteLength, length - offset);
      if (available <= 0) break;
      output.set(bytes.subarray(0, available), offset);
      offset += available;
    }
    return output;
  }

  toString(encoding = "utf8") {
    if (encoding === "base64") {
      let binary = "";
      this.forEach(byte => { binary += String.fromCharCode(byte); });
      return btoa(binary);
    }
    if (encoding === "hex") return [...this].map(byte => byte.toString(16).padStart(2, "0")).join("");
    return new TextDecoder().decode(this);
  }
}

self.Buffer = PluginBuffer;

function loadProvider(item) {
  const module = { exports: {} };
  const userVariables = item.userVariables && typeof item.userVariables === "object"
    ? { ...item.userVariables }
    : {};
  const env = {
    getUserVariables: () => userVariables,
    userVariables,
    appVersion: "1.0.0",
    os: runningInWorker ? "web" : (location.protocol === "capacitor:" ? "android" : "web"),
    lang: "zh-CN",
    capabilities: Object.freeze({ structuredLyric: true })
  };
  const processShim = {
    platform: env.os,
    version: env.appVersion,
    env
  };
  const factory = new Function(
    "require",
    "__musicfree_require",
    "module",
    "exports",
    "console",
    "env",
    "URL",
    "process",
    item.code
  );
  factory(
    pluginRequire,
    pluginRequire,
    module,
    module.exports,
    self.console || console,
    env,
    URL,
    processShim
  );
  const plugin = module.exports?.default || module.exports;
  const capabilities = {
    search: typeof plugin.search === "function",
    topLists: typeof plugin.getTopLists === "function",
    topListDetail: typeof plugin.getTopListDetail === "function",
    media: typeof plugin.getMediaSource === "function",
    lyric: typeof plugin.getLyric === "function",
    importMusicItem: typeof plugin.importMusicItem === "function"
  };
  if (!Object.values(capabilities).some(Boolean)) {
    throw new Error("插件没有导出可用的 MusicFree 方法");
  }
  const supportedSearchTypes = Array.isArray(plugin.supportedSearchType)
    ? plugin.supportedSearchType
    : [];
  const defaultSearchType = plugin.defaultSearchType ||
    (supportedSearchTypes.includes("music") ? "music" : supportedSearchTypes[0] || "");
  plugin.defaultSearchType = defaultSearchType;
  providers.set(item.id, plugin);
  return {
    id: item.id,
    name: plugin.name || item.name,
    platform: plugin.platform || item.platform,
    version: plugin.version || item.version,
    supportedQualities: plugin.supportedQualities || [],
    supportedSearchType: supportedSearchTypes,
    defaultSearchType,
    capabilities
  };
}

function serializableError(error) {
  return {
    name: error?.name || "Error",
    message: error?.message || String(error),
    stack: error?.stack || ""
  };
}

async function ensureCryptoJs() {
  if (self.CryptoJS) return;
  if (runningInWorker) {
    try {
      importScripts(new URL("./vendor/crypto-js.js", self.location.href).href);
    } catch {
      importScripts(new URL("./node_modules/crypto-js/crypto-js.js", self.location.href).href);
    }
    return;
  }

  const base = self.musicFreeRuntimeBaseUrl || document.baseURI;
  const urls = [
    new URL("./vendor/crypto-js.js", base).href,
    new URL("./node_modules/crypto-js/crypto-js.js", base).href
  ];
  let lastError;
  for (const src of urls) {
    try {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          reject(new Error("CryptoJS 加载失败"));
        };
        document.head.appendChild(script);
      });
      if (self.CryptoJS) return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("CryptoJS 加载失败");
}

async function invoke(message) {
  const plugin = providers.get(message.pluginId);
  if (!plugin) throw new Error("MusicFree 音源尚未加载");

  if (message.action === "search") {
    if (typeof plugin.search !== "function") throw new Error("音源不支持搜索");
    return plugin.search(message.keyword, message.page, plugin.defaultSearchType);
  }
  if (message.action === "topLists") {
    if (typeof plugin.getTopLists !== "function") throw new Error("音源不支持获取榜单");
    return plugin.getTopLists();
  }
  if (message.action === "topListDetail") {
    if (typeof plugin.getTopListDetail !== "function") throw new Error("音源不支持获取榜单内容");
    return plugin.getTopListDetail(message.item, message.page);
  }
  if (message.action === "import") {
    if (typeof plugin.importMusicItem !== "function") throw new Error("音源不支持链接导入");
    return plugin.importMusicItem(message.input);
  }
  if (message.action === "media") {
    if (typeof plugin.getMediaSource !== "function") throw new Error("音源不支持获取播放地址");
    return plugin.getMediaSource(message.item, message.quality);
  }
  if (message.action === "lyric") {
    if (typeof plugin.getLyric !== "function") return null;
    return plugin.getLyric(message.item);
  }
  throw new Error("未知的 MusicFree 操作");
}

async function handleRuntimeMessage(message = {}) {
  if (message.type === "http-result") {
    const pending = pendingHttp.get(message.requestId);
    if (!pending) return;
    pendingHttp.delete(message.requestId);
    if (message.error) pending.reject(new Error(message.error));
    else pending.resolve(message.response);
    return;
  }
  if (message.type === "load") {
    providers.clear();
    try {
      await Promise.all([ensureCryptoJs(), ensureSharedModules()]);
    } catch (error) {
      postToHost({
        type: "loaded",
        requestId: message.requestId,
        results: (message.plugins || []).map(item => ({
          ok: false,
          id: item.id,
          error: serializableError(error)
        }))
      });
      return;
    }
    const results = [];
    for (const item of message.plugins || []) {
      try {
        results.push({ ok: true, plugin: loadProvider(item) });
      } catch (error) {
        results.push({ ok: false, id: item.id, error: serializableError(error) });
      }
    }
    postToHost({ type: "loaded", requestId: message.requestId, results });
    return;
  }
  if (message.type !== "call") return;
  try {
    const result = await invoke(message);
    postToHost({ type: "result", requestId: message.requestId, result });
  } catch (error) {
    postToHost({ type: "result", requestId: message.requestId, error: serializableError(error) });
  }
}

if (runningInWorker) self.onmessage = event => handleRuntimeMessage(event.data || {});
else {
  self.musicFreeRuntimeHandleMessage = handleRuntimeMessage;
  self.musicFreeEnsureCryptoJs = ensureCryptoJs;
}
