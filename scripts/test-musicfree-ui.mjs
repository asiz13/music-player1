import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, resolve } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = resolve(import.meta.dirname, "..");
const output = resolve(root, ".qa-musicfree");
await mkdir(output, { recursive: true });

const appSettingsKey = "musicsquare-app-settings-v1";
const oldPlugin = {
  id: "qq-source.plugin.v1.9.26",
  name: "QQ音乐",
  version: "1.9.26",
  status: "installed",
  downloadUrl: "https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/plugins/qq-source.plugin.js"
};
const latestQQPluginCode = `module.exports = {
  platform: "QQ音乐",
  version: "1.9.47",
  supportedSearchType: ["music"],
  async search() {
    return { isEnd: true, data: [] };
  },
  async getTopLists() {
    return [{ title: "联网更新测试", data: [] }];
  }
};`;

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png"
};

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const file = resolve(root, relative);
    if (!file.startsWith(root + "\\") && !file.startsWith(root + "/")) {
      throw new Error("Invalid path");
    }
    const body = await readFile(file);
    response.setHeader("Content-Type", mimeTypes[extname(file)] || "application/octet-stream");
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});

await new Promise(done => server.listen(0, "127.0.0.1", done));
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") browserErrors.push(message.text());
  });
  page.on("worker", worker => {
    worker.on("console", message => {
      if (message.type() === "error") browserErrors.push(`worker: ${message.text()}`);
    });
  });
  await page.addInitScript(({ key, plugin, latestQQPluginCode }) => {
    window.__MUSIC_SQUARE_TEST_BRIDGE__ = true;
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, JSON.stringify({
        musicFreeEnabled: true,
        musicFreePlugins: [plugin]
      }));
    }
    window.__musicFreeBridgeRequests = [];
    window.__musicFreeOnlineRequests = [];
    window.MusicSquare = {
      musicFreeRequest: async request => {
        window.__musicFreeBridgeRequests.push(request);
        const requestUrl = new URL(request.url);
        if (requestUrl.pathname.endsWith("/mf-cats.json")) {
          window.__musicFreeOnlineRequests.push(request.url);
          return {
            status: 200,
            statusText: "OK",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              plugins: [{
                file: "qq-source-v2.plugin.js",
                name: "QQ音乐",
                version: "1.9.47",
                category: "common",
                topQuality: "master"
              }]
            })
          };
        }
        if (requestUrl.pathname.endsWith("/plugins.json")) {
          window.__musicFreeOnlineRequests.push(request.url);
          return {
            status: 200,
            statusText: "OK",
            headers: { "content-type": "application/json" },
            body: '{"plugins":[]}'
          };
        }
        if (requestUrl.pathname.endsWith("/qq-source-v2.plugin.js")) {
          window.__musicFreeOnlineRequests.push(request.url);
          return {
            status: 200,
            statusText: "OK",
            headers: { "content-type": "text/javascript; charset=utf-8" },
            body: latestQQPluginCode
          };
        }
        return {
          status: 200,
          statusText: "OK",
          headers: { "content-type": "application/json" },
          body: '{"ok":true}'
        };
      }
    };
  }, { key: appSettingsKey, plugin: oldPlugin, latestQQPluginCode });

  await page.goto(url, { waitUntil: "networkidle" });
  await page.locator("#search-sources-toggle").click({ force: true });
  await page.locator("#musicfree-import-open").click({ force: true });
  await page.waitForSelector("#musicfree-modal.show");
  await page.waitForFunction(() =>
    document.querySelectorAll("[data-musicfree-select]").length === 7
  );

  const migrated = await page.evaluate(() => ({
    id: appSettings.musicFreePlugins[0]?.id,
    version: appSettings.musicFreePlugins[0]?.version,
    category: appSettings.musicFreePlugins[0]?.category
  }));
  assert.deepEqual(migrated, {
    id: "qq-source.plugin",
    version: "1.9.26",
    category: "common"
  });

  const installedText = await page.locator("#musicfree-installed-list").innerText();
  assert.match(installedText, /QQ音乐/);
  assert.match(installedText, /可更新至 1\.9\.47/);
  assert.equal(await page.locator("#musicfree-category-select option").count(), 7);
  assert.match(await page.locator("#musicfree-catalog-title").innerText(), /常用平台 · 7/);

  await page.locator("#musicfree-category-select").selectOption("all");
  await page.waitForFunction(() =>
    document.querySelectorAll("[data-musicfree-select]").length === 68
  );
  assert.match(await page.locator("#musicfree-catalog-title").innerText(), /全部音源 · 68/);
  await page.locator("#musicfree-select-all").click();
  assert.equal(await page.locator("[data-musicfree-select]:checked").count(), 68);

  await page.locator("#musicfree-category-select").selectOption("common");
  await page.waitForFunction(() =>
    document.querySelectorAll("[data-musicfree-select]").length === 7
  );
  assert.equal(await page.locator("[data-musicfree-select]:checked").count(), 7,
    "Selected MusicFree plugins stay selected after switching categories");
  await page.locator("#musicfree-category-select").selectOption("all");
  await page.waitForFunction(() =>
    document.querySelectorAll("[data-musicfree-select]").length === 68
  );
  assert.equal(await page.locator("[data-musicfree-select]:checked").count(), 68,
    "Selected MusicFree plugins survive a round trip through another category");

  await page.evaluate(() => {
    document.querySelectorAll("[data-musicfree-select]").forEach(input => {
      input.checked = false;
    });
  });
  const bundledQqSha = await page.evaluate(() =>
    MUSICFREE_CATALOG.find(plugin => plugin.id === "qq-source.plugin")?.sha256
  );
  await page.locator("#musicfree-update-all").click();
  try {
    await page.waitForFunction(() =>
      !document.querySelector("#musicfree-update-all")?.disabled
    , null, { timeout: 30_000 });
  } catch (error) {
    console.error("Update status:", await page.locator("#musicfree-import-status").innerText());
    console.error("Browser errors:", browserErrors);
    throw error;
  }
  const updateStatus = await page.locator("#musicfree-import-status").innerText();
  if (browserErrors.length) console.error("Browser errors:", browserErrors);
  assert.match(updateStatus, /联网已更新 1\/1/);

  const updated = await page.evaluate(async () => ({
    id: appSettings.musicFreePlugins[0]?.id,
    version: appSettings.musicFreePlugins[0]?.version,
    status: appSettings.musicFreePlugins[0]?.status,
    enabled: appSettings.musicFreeEnabled,
    runtimeMode: musicFreeRuntimeMode,
    runtimeCount: musicFreeRuntimeProviders.length,
    topLists: await callMusicFreePlugin("topLists", "qq-source.plugin"),
    onlineRequests: window.__musicFreeOnlineRequests,
    catalogId: MUSICFREE_CATALOG.find(plugin => plugin.name === "QQ音乐")?.id,
    catalogVersion: MUSICFREE_CATALOG.find(plugin => plugin.name === "QQ音乐")?.version,
    catalogSha256: MUSICFREE_CATALOG.find(plugin => plugin.name === "QQ音乐")?.sha256
  }));
  assert.equal(updated.id, "qq-source.plugin");
  assert.equal(updated.version, "1.9.47");
  assert.equal(updated.status, "installed");
  assert.equal(updated.enabled, true);
  assert.equal(updated.runtimeMode, "worker");
  assert.equal(updated.runtimeCount, 1);
  assert.ok(Array.isArray(updated.topLists));
  assert.equal(updated.catalogId, "qq-source-v2.plugin");
  assert.equal(updated.catalogVersion, "1.9.47");
  assert.ok(updated.catalogSha256);
  assert.notEqual(updated.catalogSha256, bundledQqSha,
    "Online updates replace a same-version script with the latest upstream code");
  assert.ok(updated.onlineRequests.some(url => url.includes("mf-cats.json")));
  assert.ok(updated.onlineRequests.some(url => url.includes("qq-source-v2.plugin.js")));

  await page.locator("#musicfree-category-select").selectOption("common");
  await page.waitForFunction(() =>
    document.querySelectorAll("[data-musicfree-select]").length === 7
  );
  await page.evaluate(() => {
    document.querySelector('[data-musicfree-select="kuwo-source.plugin"]').checked = true;
  });
  await page.locator("#musicfree-import-selected").click();
  await page.waitForFunction(() =>
    document.querySelector("#musicfree-installed-list")?.textContent.includes("酷我音乐")
  , null, { timeout: 30_000 });
  await page.waitForFunction(() => musicFreeRuntimeProviders.length === 2,
    null, { timeout: 30_000 });

  const imported = await page.evaluate(() => ({
    runtimeMode: musicFreeRuntimeMode,
    runtimeCount: musicFreeRuntimeProviders.length,
    pluginIds: appSettings.musicFreePlugins.map(plugin => plugin.id),
    statuses: appSettings.musicFreePlugins.map(plugin => plugin.status)
  }));
  assert.equal(imported.runtimeMode, "worker");
  assert.equal(imported.runtimeCount, 2);
  assert.deepEqual(imported.pluginIds.sort(), ["kuwo-source.plugin", "qq-source.plugin"]);
  assert.deepEqual(imported.statuses, ["installed", "installed"]);
  assert.equal(await page.evaluate(() => searchableMusicFreePlugins().length), 2);

  const bridge = await page.evaluate(async () => {
    const response = await musicFreeHostRequest({
      url: "https://example.com/api/search",
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Test": "musicfree" },
      body: '{"query":"test"}'
    });
    return {
      request: window.__musicFreeBridgeRequests.at(-1),
      response: JSON.parse(response.body)
    };
  });
  assert.deepEqual(bridge.request, {
    url: "https://example.com/api/search",
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Test": "musicfree" },
    body: '{"query":"test"}'
  });
  assert.deepEqual(bridge.response, { ok: true });

  const proxyPage = await browser.newPage();
  let proxyPayload = null;
  await proxyPage.route("**/api/musicfree-proxy", async route => {
    proxyPayload = JSON.parse(route.request().postData() || "{}");
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "X-MusicFree-Proxy": "1"
      },
      body: '{"proxied":true}'
    });
  });
  await proxyPage.goto(url, { waitUntil: "networkidle" });
  const proxied = await proxyPage.evaluate(async () =>
    JSON.parse((await musicFreeHostRequest({
      url: "https://example.com/api/search",
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Test": "proxy" },
      body: '{"query":"proxy"}'
    })).body)
  );
  assert.deepEqual(proxyPayload, {
    url: "https://example.com/api/search",
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Test": "proxy" },
    body: '{"query":"proxy"}'
  });
  assert.deepEqual(proxied, { proxied: true });
  await proxyPage.close();

  const linkedPluginCode = `module.exports = {
    name: "Linked Test",
    platform: "linked-test",
    version: "1.2.3",
    supportedSearchType: ["music"],
    async search() {
      return { isEnd: true, data: [{ id: "1", title: "Linked test", artist: "MusicSquare" }] };
    },
    async getMediaSource() {
      return { url: "https://media.example.invalid/linked.mp3", headers: { Referer: "https://example.invalid/" } };
    }
  };`;
  await page.evaluate(code => {
    window.__linkedDownloadUrl = "";
    window.MusicSquare.musicFreeRequest = async request => {
      window.__linkedDownloadUrl = request.url;
      return {
        status: 200,
        statusText: "OK",
        headers: { "content-type": "text/javascript; charset=utf-8" },
        body: code
      };
    };
  }, linkedPluginCode);
  await page.locator("#musicfree-link-input").fill(
    "https://github.com/example/musicfree-scripts/blob/main/linked-source.plugin.js"
  );
  await page.locator("#musicfree-link-import").click();
  try {
    await page.waitForFunction(() => {
      const plugin = appSettings.musicFreePlugins.find(item => item.source === "link");
      return plugin?.status === "installed" && plugin?.version === "1.2.3";
    }, null, { timeout: 30_000 });
  } catch (error) {
    console.error("Link import state:", await page.evaluate(() => ({
      status: document.querySelector("#musicfree-import-status")?.textContent,
      plugin: appSettings.musicFreePlugins.find(item => item.source === "link"),
      downloadUrl: window.__linkedDownloadUrl
    })));
    console.error("Browser errors:", browserErrors);
    throw error;
  }
  const linked = await page.evaluate(() => {
    const plugin = appSettings.musicFreePlugins.find(item => item.source === "link");
    return {
      id: plugin?.id,
      name: plugin?.name,
      version: plugin?.version,
      status: plugin?.status,
      source: plugin?.source,
      linkUrl: plugin?.linkUrl,
      persisted: appSettings.musicFreePlugins.some(item => item.id === plugin?.id),
      downloadUrl: window.__linkedDownloadUrl
    };
  });
  assert.equal(
    linked.downloadUrl,
    "https://raw.githubusercontent.com/example/musicfree-scripts/main/linked-source.plugin.js",
    "GitHub blob links are converted to raw plugin downloads"
  );
  assert.match(linked.id, /^musicfree-link-[a-z0-9]+$/i);
  assert.equal(linked.name, "Linked Test");
  assert.equal(linked.version, "1.2.3");
  assert.equal(linked.status, "installed");
  assert.equal(linked.source, "link");
  assert.equal(linked.persisted, true);

  const playbackTarget = await page.evaluate(() => musicFreePlaybackTarget(
    "https://media.example.invalid/song.mp3",
    { Referer: "https://example.invalid/", "User-Agent": "MusicSquare test" }
  ));
  assert.match(playbackTarget.url, /\/api\/musicfree-media\?/);
  assert.ok(playbackTarget.candidates.length >= 2);
  assert.match(playbackTarget.candidates[0].url, /headers=/);
  assert.equal(playbackTarget.candidates.at(-1).url, "https://media.example.invalid/song.mp3");

  await page.reload({ waitUntil: "networkidle" });
  const restoredLinked = await page.evaluate(() => {
    const plugin = appSettings.musicFreePlugins.find(item => item.source === "link");
    return {
      id: plugin?.id,
      linkUrl: plugin?.linkUrl,
      status: plugin?.status
    };
  });
  assert.equal(restoredLinked.id, linked.id, "Linked plugins keep a stable URL-derived ID");
  assert.equal(restoredLinked.linkUrl, linked.linkUrl);
  assert.equal(restoredLinked.status, "installed");

  const restoredOnlineCatalog = await page.evaluate(async () => {
    const plugin = appSettings.musicFreePlugins.find(item => item.id === "qq-source.plugin");
    return {
      catalogVersion: MUSICFREE_CATALOG.find(item => item.name === "QQ音乐")?.version,
      catalogSha256: MUSICFREE_CATALOG.find(item => item.name === "QQ音乐")?.sha256,
      pluginSha256: plugin?.sha256,
      topLists: await callMusicFreePlugin("topLists", "qq-source.plugin")
    };
  });
  assert.equal(restoredOnlineCatalog.catalogVersion, "1.9.47");
  assert.equal(restoredOnlineCatalog.catalogSha256, restoredOnlineCatalog.pluginSha256);
  assert.ok(Array.isArray(restoredOnlineCatalog.topLists));

  await page.locator("#search-sources-toggle").click({ force: true });
  await page.locator("#musicfree-import-open").click({ force: true });
  await page.waitForSelector("#musicfree-modal.show");
  await page.screenshot({ path: resolve(output, "musicfree-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 485, height: 590 });
  await page.waitForTimeout(250);
  const compactLayout = await page.evaluate(() => {
    const modal = document.querySelector("#musicfree-modal .modal");
    const body = modal.querySelector(".musicfree-modal-body");
    const actions = modal.querySelector(".musicfree-modal-actions");
    body.scrollTop = body.scrollHeight;
    const modalRect = modal.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const actionsRect = actions.getBoundingClientRect();
    return {
      viewportWidth: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      modalLeft: modalRect.left,
      modalRight: modalRect.right,
      modalBottom: modalRect.bottom,
      actionsBottom: actionsRect.bottom,
      bodyClientHeight: body.clientHeight,
      bodyScrollHeight: body.scrollHeight,
      actionBackground: getComputedStyle(actions).backgroundColor
    };
  });
  assert.ok(compactLayout.documentWidth <= compactLayout.viewportWidth + 1);
  assert.ok(compactLayout.modalLeft >= -1);
  assert.ok(compactLayout.modalRight <= compactLayout.viewportWidth + 1);
  assert.ok(compactLayout.bodyScrollHeight > compactLayout.bodyClientHeight);
  assert.ok(compactLayout.modalBottom - compactLayout.actionsBottom <= 1,
    "The modal footer ends at the clipped bottom edge without a white gap");
  assert.notEqual(compactLayout.actionBackground, "rgba(0, 0, 0, 0)");
  await page.screenshot({ path: resolve(output, "musicfree-mobile-485.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  const mobileLayout = await page.evaluate(() => {
    const modal = document.querySelector("#musicfree-modal .modal").getBoundingClientRect();
    return {
      viewportWidth: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      modalLeft: modal.left,
      modalRight: modal.right
    };
  });
  assert.ok(mobileLayout.documentWidth <= mobileLayout.viewportWidth + 1);
  assert.ok(mobileLayout.modalLeft >= -1);
  assert.ok(mobileLayout.modalRight <= mobileLayout.viewportWidth + 1);
  await page.screenshot({ path: resolve(output, "musicfree-mobile.png"), fullPage: true });

  assert.deepEqual(browserErrors, []);
  console.log("Verified MusicFree manager migration, catalog UI, runtime, and mobile layout.");
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
}
