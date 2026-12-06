import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseUrl = process.env.MUSICSQUARE_WEB_URL || "http://127.0.0.1:4173/";
const requestedPluginIds = new Set(
  String(process.env.MUSICFREE_LIVE_PLUGIN || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean)
);
const linkedPluginUrl = process.env.MUSICFREE_LIVE_LINK || "";
const debug = process.env.MUSICFREE_LIVE_DEBUG === "1";
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
});

try {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  if (debug) {
    page.on("console", message => {
      console.log(`[browser:${message.type()}] ${message.text()}`);
    });
    page.on("worker", worker => {
      worker.on("console", message => {
        console.log(`[worker:${message.type()}] ${message.text()}`);
      });
    });
  }
  await page.goto(baseUrl, { waitUntil: "networkidle" });

  if (debug && linkedPluginUrl) {
    const downloadDebug = await page.evaluate(async link => {
      const normalized = normalizeMusicFreePluginLink(link);
      const downloaded = await downloadMusicFreePluginFromLink(normalized);
      const result = {
        normalized,
        length: downloaded.code.length,
        head: downloaded.code.slice(0, 120),
        tail: downloaded.code.slice(-120),
        sha256: downloaded.sha256
      };
      try {
        new Function(
          "require",
          "__musicfree_require",
          "module",
          "exports",
          "console",
          "env",
          "URL",
          "process",
          downloaded.code
        );
        result.parseError = "";
      } catch (error) {
        result.parseError = error?.message || String(error);
      }
      return result;
    }, linkedPluginUrl);
    console.log("LINK DOWNLOAD DEBUG");
    console.log(JSON.stringify(downloadDebug, null, 2));
  }

  const setup = await page.evaluate(async ({ pluginIds, linkedPluginUrl }) => {
    const selected = new Set(pluginIds);
    const common = MUSICFREE_CATALOG.filter(plugin =>
      plugin.category === "common" &&
      (!selected.size || selected.has(plugin.id))
    );
    for (const plugin of common) {
      await installMusicFreePlugin(plugin, { reloadRuntime: false });
    }
    let linked = null;
    let linkedError = "";
    if (linkedPluginUrl) {
      try {
        linked = await importMusicFreePluginFromLink(linkedPluginUrl);
      } catch (error) {
        linkedError = error?.message || String(error);
      }
    }
    appSettings.musicFreeEnabled = true;
    saveMusicFreeMeta();
    let providers = [];
    try {
      providers = await ensureMusicFreeWorker();
    } catch (error) {
      if (!linkedError) throw error;
    }
    return {
      pluginIds: common.map(plugin => plugin.id),
      providers: providers.map(provider => ({
        id: provider.id,
        name: provider.name,
        version: provider.version,
        qualities: provider.supportedQualities,
        capabilities: provider.capabilities
      })),
      linked,
      linkedError
    };
  }, {
    pluginIds: [...requestedPluginIds],
    linkedPluginUrl
  });

  if (debug) {
    await page.evaluate(() => {
      window.__musicFreeHttpLog = [];
      const original = musicFreeHostRequest;
      musicFreeHostRequest = async config => {
        const started = performance.now();
        try {
          const response = await original(config);
          window.__musicFreeHttpLog.push({
            url: config.url,
            method: config.method || "GET",
            status: response.status,
            elapsedMs: Math.round(performance.now() - started)
          });
          return response;
        } catch (error) {
          window.__musicFreeHttpLog.push({
            url: config.url,
            method: config.method || "GET",
            error: error?.message || String(error),
            elapsedMs: Math.round(performance.now() - started)
          });
          throw error;
        }
      };
    });
  }

  const search = await page.evaluate(async () => {
    musicFreeSearchFailures = [];
    const added = await searchMusicFree("晴天", 1, 10);
    const tracks = state.searchResults
      .filter(track => track.source === "musicfree")
      .map(track => ({
        pluginId: track.musicFreePluginId,
        uid: track.uid,
        title: track.title,
        artist: track.artist
      }));
    return {
      added,
      failures: musicFreeSearchFailures,
      tracks
    };
  });

  const results = [];
  for (const plugin of setup.providers) {
    if (plugin.capabilities?.media === false) {
      results.push({
        pluginId: plugin.id,
        stage: "skip",
        ok: true,
        skipped: true,
        reason: "不支持媒体播放"
      });
      console.log(JSON.stringify({
        source: plugin.name || plugin.id,
        pluginId: plugin.id,
        stage: "skip",
        ok: true,
        reason: "不支持媒体播放"
      }));
      continue;
    }
    const result = await page.evaluate(async pluginId => {
      const provider = musicFreeRuntimeProviders.find(item => item.id === pluginId);
      const track = state.searchResults.find(item =>
        item.source === "musicfree" &&
        item.musicFreePluginId === pluginId
      );
      if (!track) {
        return { pluginId, stage: "search", ok: false, error: "没有匹配歌曲" };
      }
      try {
        await ensureTrackDetails(track, true);
        if (!track.audioUrl) throw new Error("音源未返回播放地址");
        const target = musicFreePlaybackTarget(track.audioUrl, track.audioHeaders);
        let http = null;
        try {
          const response = await fetch(target.url, {
            headers: { Range: "bytes=0-1" },
            signal: AbortSignal.timeout(25_000)
          });
          const bytes = new Uint8Array(await response.arrayBuffer());
          http = {
            status: response.status,
            ok: response.ok || response.status === 206,
            contentType: response.headers.get("content-type") || "",
            contentRange: response.headers.get("content-range") || "",
            bytes: bytes.byteLength
          };
        } catch (error) {
          http = { ok: false, error: error?.message || String(error) };
        }
        const audio = await new Promise(resolve => {
          const element = new Audio();
          const timer = setTimeout(() => {
            element.removeAttribute("src");
            element.load();
            resolve({ ok: false, error: "metadata timeout" });
          }, 20_000);
          element.preload = "metadata";
          element.addEventListener("loadedmetadata", () => {
            clearTimeout(timer);
            resolve({
              ok: true,
              duration: Number.isFinite(element.duration) ? element.duration : null
            });
          }, { once: true });
          element.addEventListener("error", () => {
            clearTimeout(timer);
            resolve({
              ok: false,
              error: element.error?.message || `media error ${element.error?.code || "unknown"}`
            });
          }, { once: true });
          element.src = target.url;
          element.load();
        });
        return {
          pluginId,
          stage: "media",
          ok: http.ok && audio.ok,
          track: {
            title: track.title,
            artist: track.artist
          },
          quality: track.qualityLabel,
          qualityCount: track.qualityOptions?.length || 0,
          qualityLabels: (track.qualityOptions || []).map(option => option.label),
          declaredQualities: provider?.supportedQualities || [],
          headerNames: Object.keys(track.audioHeaders || {}),
          playbackSource: target.source,
          candidateCount: target.candidates.length,
          http,
          audio
        };
      } catch (error) {
        return {
          pluginId,
          stage: "resolve",
          ok: false,
          error: error?.message || String(error)
        };
      }
    }, plugin.id);
    results.push(result);
    const provider = setup.providers.find(item => item.id === plugin.id);
    console.log(JSON.stringify({
      source: provider?.name || plugin.id,
      ...result
    }));
  }

  if (debug) {
    console.log("HTTP LOG");
    console.log(JSON.stringify(
      await page.evaluate(() => window.__musicFreeHttpLog),
      null,
      2
    ));
  }

  console.log("SUMMARY");
  console.log(JSON.stringify({
    imported: setup.providers.length,
    linked: setup.linked && {
      id: setup.linked.id,
      name: setup.linked.name,
      version: setup.linked.version,
      linkUrl: setup.linked.linkUrl
    },
    linkedError: setup.linkedError || undefined,
    searchAdded: search.added,
    searchFailures: search.failures,
    tracks: search.tracks.length,
    playable: results.filter(result => result.ok && !result.skipped).length,
    skipped: results.filter(result => result.skipped).length,
    failed: results.filter(result => !result.ok).map(result => ({
      pluginId: result.pluginId,
      stage: result.stage,
      error: result.error || result.http?.error || result.audio?.error
    }))
  }, null, 2));

  if (results.some(result => !result.ok)) process.exitCode = 1;
  await context.close();
} finally {
  await browser.close();
}
