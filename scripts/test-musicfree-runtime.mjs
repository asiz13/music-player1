import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createContext, runInContext } from "node:vm";

const require = createRequire(import.meta.url);
const CryptoJS = require("crypto-js");
const root = resolve(import.meta.dirname, "..");
const testConsole = {
  ...console,
  log() {},
  info() {},
  debug() {}
};

class CustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
}

const context = {
  console: testConsole,
  setTimeout,
  clearTimeout,
  Promise,
  URL,
  URLSearchParams,
  location: {
    href: "http://localhost/",
    protocol: "http:",
    origin: "http://localhost",
    hostname: "localhost",
    pathname: "/"
  },
  TextEncoder,
  TextDecoder,
  Uint8Array,
  ArrayBuffer,
  Blob: class Blob {},
  FormData: class FormData {},
  CustomEvent,
  crypto: webcrypto,
  fetch,
  Headers,
  Request,
  Response,
  atob: value => Buffer.from(String(value), "base64").toString("binary"),
  btoa: value => Buffer.from(String(value), "binary").toString("base64"),
  document: {
    baseURI: "http://localhost/",
    createElement: () => ({}),
    head: { appendChild() {} }
  }
};
context.self = context;
context.window = context;
context.CryptoJS = CryptoJS;

let resolveLoaded;
let rejectLoaded;
const loadedPromise = new Promise((resolve, reject) => {
  resolveLoaded = resolve;
  rejectLoaded = reject;
});
context.dispatchEvent = event => {
  const message = event.detail || {};
  if (message.type === "loaded") resolveLoaded(message.results || []);
  if (message.type === "http") {
    queueMicrotask(() => {
      context.musicFreeRuntimeHandleMessage({
        type: "http-result",
        requestId: message.requestId,
        response: {
          status: 200,
          statusText: "OK",
          headers: { "content-type": "application/json" },
          body: '{"data":[],"playlist_clips":[],"musicList":[]}'
        }
      });
    });
  }
};

createContext(context);

const vendorSource = await readFile(resolve(root, "vendor/musicfree-modules.js"), "utf8");
const workerSource = await readFile(resolve(root, "musicfree-worker.js"), "utf8");
const catalogSource = await readFile(resolve(root, "musicfree-plugin-catalog.js"), "utf8");
runInContext(
  `window={};${catalogSource};globalThis.__musicFreeCatalog=window.MUSICFREE_PLUGIN_META;` +
  `globalThis.__musicFreeSources=window.MUSICFREE_PLUGIN_SOURCES;`,
  context
);
context.window = context;

const metadata = context.__musicFreeCatalog;
const sources = context.__musicFreeSources;
assert.ok(metadata?.count >= 60, "The generated catalog contains the MusicFree plugin collection");
assert.equal(Object.keys(sources).length, metadata.count, "Every catalog entry has bundled source");
assert.equal(new Set(metadata.catalog.map(entry => entry.id)).size, metadata.count,
  "Catalog plugin ids are unique");

for (const plugin of metadata.catalog) {
  assert.ok(sources[plugin.fileName], `${plugin.fileName} is bundled`);
  const digest = createHash("sha256").update(sources[plugin.fileName]).digest("base64");
  assert.equal(digest, plugin.sha256, `${plugin.fileName} has the expected SHA-256`);
}

runInContext(vendorSource, context);
assert.ok(context.MusicFreeVendor?.cheerio?.load, "Cheerio is available to plugins");
assert.equal(context.MusicFreeVendor.cheerio.load("<p>x</p>")("p").text(), "x");
assert.equal(context.MusicFreeVendor.he.decode("&amp;"), "&");
assert.equal(context.MusicFreeVendor.qs.stringify({ a: 1 }), "a=1");
assert.equal(context.MusicFreeVendor.dayjs("2020-01-02").format("YYYY-MM-DD"), "2020-01-02");
assert.equal(context.MusicFreeVendor.bigInt("2").pow(10).toString(), "1024");
assert.equal(typeof context.MusicFreeVendor.webdav.createClient, "function");

runInContext(workerSource, context);
assert.equal(typeof context.musicFreeRuntimeHandleMessage, "function",
  "The main-thread MusicFree runtime starts");

context.musicFreeRuntimeHandleMessage({
  type: "load",
  requestId: "catalog-load",
  plugins: metadata.catalog.map(plugin => ({
    id: plugin.id,
    name: plugin.name,
    version: plugin.version,
    platform: plugin.platform,
    code: sources[plugin.fileName]
  }))
});

const results = await loadedPromise;
const failures = Array.from(results)
  .filter(result => !result.ok)
  .map(result => ({
    id: result.id,
    error: result.error?.message
  }));
assert.deepEqual(
  failures,
  [],
  "All bundled MusicFree plugins load in the runtime"
);
assert.equal(results.length, metadata.count, "The runtime returns every plugin");
const loadedPlugins = new Map(Array.from(results).map(result => [
  result.plugin?.id,
  result.plugin
]));
assert.equal(loadedPlugins.get("qq-source.plugin")?.capabilities?.search, true);
assert.equal(loadedPlugins.get("dj6-source.plugin")?.capabilities?.search, false);
assert.equal(loadedPlugins.get("dj6-source.plugin")?.capabilities?.topLists, true);
assert.equal(loadedPlugins.get("official-suno.plugin")?.capabilities?.search, false);
assert.equal(loadedPlugins.get("official-suno.plugin")?.capabilities?.topLists, true);

console.log(
  `Verified ${metadata.count} MusicFree plugins ` +
  `(GitHub ${metadata.githubCommit.slice(0, 8)}, official ${metadata.officialCommit.slice(0, 8)}).`
);
