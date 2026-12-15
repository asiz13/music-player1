import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '..');
const LIBRARY_STORAGE_KEY = 'pikachu-music-library-v1';

// ---------------------------------------------------------------------------
// Local fixtures: static app files, a tiny silent WAV, and a media proxy that
// mirrors the production /api/musicfree-media route used for header-carrying
// streams. Dead hosts answer 404 so recovery probes can observe failures.
// ---------------------------------------------------------------------------
const wav = (() => {
  // 120s of silence: long enough that the audio element never reaches `ended`
  // during the background upgrade window (which would advance the queue).
  const pcmLength = 8000 * 2 * 120;
  const buffer = Buffer.alloc(44 + pcmLength);
  buffer.write('RIFF'); buffer.writeUInt32LE(36 + pcmLength, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24); buffer.writeUInt32LE(16000, 28);
  buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(pcmLength, 40);
  return buffer;
})();

function sendAudio(request, response) {
  const range = request.headers.range?.match(/bytes=(\d+)-(\d*)/);
  response.setHeader('Content-Type', 'audio/wav');
  response.setHeader('Accept-Ranges', 'bytes');
  response.setHeader('Cache-Control', 'no-store');
  if (range) {
    const start = Number(range[1]);
    const end = range[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1;
    response.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${wav.length}`,
      'Content-Length': end - start + 1
    });
    response.end(wav.subarray(start, end + 1));
    return;
  }
  response.setHeader('Content-Length', wav.length);
  response.end(wav);
}

const DEAD_AUDIO_HOSTS = new Set(['api.qijieya.cn', 'dead.example', 'xiaoapi.cn']);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml'
};
const server = createServer(async (request, response) => {
  const requestUrl = new URL(request.url, 'http://localhost');
  const pathname = decodeURIComponent(requestUrl.pathname);
  if (pathname === '/test-audio.wav') {
    sendAudio(request, response);
    return;
  }
  if (pathname === '/api/musicfree-media') {
    const target = requestUrl.searchParams.get('url') || '';
    let host = '';
    try { host = new URL(target).hostname; } catch {}
    if (!target || DEAD_AUDIO_HOSTS.has(host)) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('audio unavailable');
      return;
    }
    sendAudio(request, response);
    return;
  }
  const file = resolve(root, pathname === '/' ? 'index.html' : `.${pathname}`);
  if (!file.startsWith(root + '\\') && !file.startsWith(root + '/')) {
    response.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    response.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
    response.end(body);
  } catch {
    response.writeHead(404).end('Not found');
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required'],
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
});
const errors = [];

function watchPage(page, label) {
  page.on('pageerror', error => errors.push(`[${label}] pageerror: ${error.message}`));
  page.on('console', message => {
    if (message.type() === 'error' && !/Failed to load resource|net::ERR_/.test(message.text())) {
      errors.push(`[${label}] console: ${message.text()}`);
    }
  });
}

async function isolateExternalRequests(page) {
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(base)) return route.continue();
    return route.abort();
  });
}

// ---------------------------------------------------------------------------
// In-page MusicFree bridge mock. Every source request is recorded with
// timestamps so serialization/min-interval/ordering can be asserted. Reply
// specs are plain JSON so tests can configure them from Node.
// ---------------------------------------------------------------------------
async function installMusicFreeBridge() {
  // Test-only license bypass: this context never exercises the auth gate.
  window.__MUSIC_SQUARE_TEST_BRIDGE__ = true;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const mock = {
    requests: [],
    mirror: {},
    mirrorDefault: null,
    official: {},
    vkey: {},
    vkeyDefault: 'ok',
    qqSearch: undefined,
    meting: {},
    neteaseSearch: undefined,
    xiaoapi: undefined,
    mirrorActive: 0,
    mirrorMaxActive: 0
  };
  window.__mock = mock;
  window.__resetMock = () => {
    mock.requests.length = 0;
    mock.mirror = {};
    mock.mirrorDefault = null;
    mock.official = {};
    mock.vkey = {};
    mock.vkeyDefault = 'ok';
    mock.qqSearch = undefined;
    mock.meting = {};
    mock.neteaseSearch = undefined;
    mock.xiaoapi = undefined;
    mock.mirrorActive = 0;
    mock.mirrorMaxActive = 0;
  };
  const take = entry => {
    if (Array.isArray(entry)) return entry.length > 1 ? entry.shift() : entry[0];
    return entry;
  };
  const rawResponse = spec => ({
    status: spec.status ?? 200,
    statusText: spec.statusText || (spec.status && spec.status >= 400 ? 'Error' : 'OK'),
    headers: spec.headers || { 'content-type': 'application/json; charset=utf-8' },
    body: typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body ?? '')
  });
  const json = (body, spec = {}) => rawResponse({ ...spec, body });

  window.MusicSquare = {
    musicFreeRequest: async config => {
      const at = Date.now();
      const requestUrl = new URL(String(config.url), location.href);
      const host = requestUrl.hostname;
      const path = requestUrl.pathname;
      const rec = {
        url: String(config.url),
        host,
        path,
        method: String(config.method || 'GET').toUpperCase(),
        headers: { ...(config.headers || {}) },
        body: config.body ?? null,
        query: Object.fromEntries(requestUrl.searchParams.entries()),
        at,
        endAt: null
      };
      mock.requests.push(rec);
      const finish = response => {
        rec.endAt = Date.now();
        return response;
      };
      try {
        // ---- GD public mirror (NetEase lossless) ----
        if (host === 'music-api.gdstudio.xyz') {
          mock.mirrorActive += 1;
          mock.mirrorMaxActive = Math.max(mock.mirrorMaxActive, mock.mirrorActive);
          try {
            const id = requestUrl.searchParams.get('id') || '';
            const spec = take(mock.mirror[id]) ?? mock.mirrorDefault;
            const normalized = spec || {
              status: 200,
              body: { url: `https://cdn.example/netease-${id}.flac`, br: 999, size: 30000000 }
            };
            if (normalized.delayMs) await sleep(normalized.delayMs);
            if (normalized.reject) throw new Error(normalized.message || 'mock mirror network failure');
            return finish(json(normalized.body, normalized));
          } finally {
            mock.mirrorActive -= 1;
          }
        }

        // ---- NetEase official player URL ----
        if (host === 'music.163.com' && path === '/api/song/enhance/player/url/v1') {
          const ids = requestUrl.searchParams.get('ids') || '';
          const id = (ids.match(/\d+/) || [''])[0];
          const level = requestUrl.searchParams.get('level') || 'exhigh';
          const encodeType = requestUrl.searchParams.get('encodeType') || 'mp3';
          rec.official = { id, level, encodeType };
          const raw = take(mock.official[level]);
          if (raw === undefined) {
            const bitrate = level === 'standard' ? 128000 : 320000;
            const kbps = level === 'standard' ? 128 : 320;
            return finish(json({
              data: [{
                url: `https://official.example/netease-${id}-${kbps}.mp3`,
                br: bitrate, type: encodeType, size: bitrate * 30
              }]
            }));
          }
          if (raw.delayMs) await sleep(raw.delayMs);
          return finish(json(raw.body, raw));
        }

        // ---- NetEase public search (recovery) ----
        if (host === 'music.163.com' && path === '/api/cloudsearch/pc') {
          const spec = take(mock.neteaseSearch);
          if (spec) {
            if (spec.delayMs) await sleep(spec.delayMs);
            return finish(json(spec.body, spec));
          }
          return finish(json({ result: { songs: [] } }));
        }

        // ---- NetEase lyric ----
        if (host === 'music.163.com' && path === '/api/song/lyric') {
          const spec = take(mock.meting.lyric);
          if (spec) return finish(rawResponse(spec));
          return finish(json({ lrc: { lyric: '[00:00.00]网易云歌词' } }));
        }

        // ---- QQ public search ----
        if (host === 'c.y.qq.com' && path === '/soso/fcgi-bin/client_search_cp') {
          const spec = take(mock.qqSearch);
          if (spec) {
            if (spec.delayMs) await sleep(spec.delayMs);
            return finish(json(spec.body, spec));
          }
          return finish(json({
            data: {
              song: {
                list: [{
                  songmid: 'MIDDEFAULT', songname: '默认搜索', singer: [{ name: '默认歌手' }],
                  albumname: '默认专辑', albummid: 'ALBDEFAULT', interval: 200,
                  size320: 1000000, sizeflac: 2000000, sizehires: 0
                }]
              }
            }
          }));
        }

        // ---- QQ vkey ----
        if (host === 'u.y.qq.com' && path === '/cgi-bin/musicu.fcg') {
          let payload = null;
          try { payload = JSON.parse(requestUrl.searchParams.get('data') || 'null'); } catch {}
          const filename = payload?.req_0?.param?.filename?.[0] || '';
          const mid = payload?.req_0?.param?.songmid?.[0] || '';
          rec.vkeyPayload = payload;
          rec.vkeyFormat = requestUrl.searchParams.get('format');
          rec.vkeyFilename = filename;
          rec.vkeyMid = mid;
          let spec = take(mock.vkey[filename]);
          if (spec === undefined) spec = mock.vkeyDefault === 'empty' ? { empty: true } : {};
          if (spec.delayMs) await sleep(spec.delayMs);
          if (spec.status && spec.status >= 400) {
            return finish(rawResponse({ status: spec.status, body: spec.body ?? { code: -1 } }));
          }
          const empty = spec.empty === true;
          const purl = empty
            ? ''
            : (spec.purl !== undefined
              ? spec.purl
              : `https://dl.stream.qqmusic.qq.com/${filename}?vkey=mock&guid=10000`);
          const sip = spec.sip !== undefined ? spec.sip : ['https://dl.stream.qqmusic.qq.com/'];
          return finish(json({
            code: 0,
            req_0: { data: { sip, midurlinfo: [{ purl, filename, songmid: mid }] } }
          }));
        }

        // ---- Meting aggregate (api.qijieya.cn) ----
        if (host === 'api.qijieya.cn' && path.startsWith('/meting')) {
          const type = requestUrl.searchParams.get('type') || '';
          const server = requestUrl.searchParams.get('server') || '';
          const query = requestUrl.searchParams.get('id') || '';
          rec.meting = { type, server, query };
          const spec = take(mock.meting[type]);
          if (spec !== undefined) {
            if (spec.delayMs) await sleep(spec.delayMs);
            return finish(rawResponse(spec));
          }
          if (type === 'search') {
            return finish(json([{
              name: '分层播放测试',
              artist: '镜像歌手',
              url: 'https://api.qijieya.cn/meting/?server=netease&type=url&id=9001',
              lrc: '[00:00.00]背景补全歌词\n[00:01.00]第二行歌词',
              pic: ''
            }]));
          }
          if (type === 'lrc') {
            return finish(rawResponse({
              status: 200,
              headers: { 'content-type': 'text/plain; charset=utf-8' },
              body: '[00:00.00]背景补全歌词\n[00:01.00]第二行歌词'
            }));
          }
          if (type === 'pic') {
            return finish(rawResponse({ status: 200, headers: { 'content-type': 'image/jpeg' }, body: '' }));
          }
          return finish(rawResponse({
            status: 404,
            headers: { 'content-type': 'text/html; charset=utf-8' },
            body: 'audio unavailable'
          }));
        }

        // ---- Kuwo fallback (xiaoapi.cn) ----
        if (host === 'xiaoapi.cn') {
          const action = requestUrl.searchParams.get('action') || '';
          rec.xiaoapi = { action, msg: requestUrl.searchParams.get('msg') || '' };
          const spec = take(mock.xiaoapi);
          if (spec !== undefined) {
            if (spec.delayMs) await sleep(spec.delayMs);
            return finish(rawResponse(spec));
          }
          if (action === 'search') return finish(json({ code: 200, data: { list: [] } }));
          return finish(json({ code: 200, data: {} }));
        }

        return finish(rawResponse({
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
          body: `unmocked endpoint ${host}${path}`
        }));
      } catch (error) {
        rec.endAt = Date.now();
        throw error;
      }
    }
  };
}

async function resetScenario(page, { keepLibrary = false } = {}) {
  await page.evaluate(keep => {
    window.__resetMock();
    neteaseMirrorCache.clear();
    neteaseMirrorLastRequestAt = 0;
    playbackResolutionCache.clear();
    state.trackDetailPromises.clear();
    if (!keep) {
      state.searchResults.length = 0;
      state.favorites.length = 0;
      state.playlists.length = 0;
      state.trackMap.clear();
      state.lyricLines = [];
    }
    state.playRequestId = 0;
    state.activeAudioPlayRequestId = 0;
    state.isPlaying = false;
    state.currentTrack = null;
    state.playContext = { type: 'results', index: -1, playlistId: null };
    state.nativePlayback = false;
    window.__ensureCalls = [];
    document.body.dataset.playing = 'false';
    if (window.__originalEnsureTrackDetails) {
      window.ensureTrackDetails = window.__originalEnsureTrackDetails;
      delete window.__originalEnsureTrackDetails;
    }
    try {
      dom.audio.pause();
      dom.audio.removeAttribute('src');
      dom.audio.load();
    } catch {}
  }, keepLibrary);
}

async function configureMock(page, config) {
  await page.evaluate(cfg => { Object.assign(window.__mock, cfg); }, config);
}

async function requestSummary(page) {
  return page.evaluate(() => window.__mock.requests.map(r => ({
    url: r.url,
    host: r.host,
    path: r.path,
    method: r.method,
    headers: { ...r.headers },
    query: { ...r.query },
    at: r.at,
    endAt: r.endAt,
    vkey: r.vkeyPayload || null,
    vkeyFormat: r.vkeyFormat || null,
    vkeyFilename: r.vkeyFilename || null,
    official: r.official || null,
    meting: r.meting || null,
    xiaoapi: r.xiaoapi || null
  })));
}

async function waitForApp(page) {
  await page.waitForFunction(() =>
    Boolean(document.body.dataset.materialStyle),
  null, { timeout: 20000 });
  await page.waitForTimeout(250);
}

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(installMusicFreeBridge);
  const page = await context.newPage();
  watchPage(page, 'source');
  await isolateExternalRequests(page);
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await waitForApp(page);

  // =========================================================================
  // 1. NetEase public mirror: order, headers, serialization, cache, retries,
  //    fallback chain, and fastPlayback first-stream behavior.
  // =========================================================================

  // 1a. GD mirror is called first with the documented query/headers, and a
  //     fast playback resolves from one mirror attempt without touching official.
  await resetScenario(page);
  await configureMock(page, {
    mirror: {
      1001: [{ status: 200, body: { url: 'http://mirror.invalid/netease-1001.flac', br: 999, size: 12345678 } }]
    }
  });
  let result = await page.evaluate(async () => {
    const results = await resolveNeteasePlaybackOptions('1001', { fastPlayback: true });
    return { results };
  });
  let requests = await requestSummary(page);
  assert.equal(requests.length, 1, 'fastPlayback mirror success performs exactly one request');
  const mirrorRequest = requests[0];
  assert.equal(mirrorRequest.host, 'music-api.gdstudio.xyz', 'GD mirror is called first');
  assert.equal(mirrorRequest.method, 'GET');
  assert.equal(mirrorRequest.path, '/api.php');
  assert.equal(mirrorRequest.query.types, 'url');
  assert.equal(mirrorRequest.query.source, 'netease');
  assert.equal(mirrorRequest.query.id, '1001');
  assert.equal(mirrorRequest.query.br, '999', 'mirror requests high-bitrate FLAC via br=999');
  assert.equal(mirrorRequest.headers.Referer, 'https://music.gdstudio.xyz/');
  assert.equal(mirrorRequest.headers.Origin, 'https://music.gdstudio.xyz');
  assert.equal(mirrorRequest.headers.Accept, 'application/json, text/plain, */*');
  assert.equal(result.results.length, 1, 'fast playback returns the first usable stream only');
  const mirrorOption = result.results[0];
  assert.equal(mirrorOption.url, 'https://mirror.invalid/netease-1001.flac',
    'http mirror links are upgraded to https');
  assert.equal(mirrorOption.label, 'LOSSLESS');
  assert.equal(mirrorOption.tag, 'lossless');
  assert.equal(mirrorOption.format, 'flac');
  assert.equal(mirrorOption.bitrate, 999);
  assert.equal(mirrorOption.provider, 'GD 公开镜像');
  assert.equal(mirrorOption.from, 'gdstudio');
  assert.equal(mirrorOption.size, 12345678);
  assert.equal(requests.some(item => item.path === '/api/song/enhance/player/url/v1'), false,
    'fastPlayback mirror success does not wait for official 320K/128K fallbacks');

  // 1b. Mirror quality detection: a 320K MP3 fallback must not be labeled
  //     lossless, while bps-style br values are normalized from FLAC responses.
  await resetScenario(page);
  await configureMock(page, {
    mirror: {
      1002: [{ status: 200, body: { url: 'https://mirror.invalid/netease-1002.mp3', br: 320, size: 8000000 } }],
      1003: [{ status: 200, body: { url: 'https://mirror.invalid/netease-1003.flac', br: 999000, size: 30000000 } }]
    }
  });
  result = await page.evaluate(async () => ({
    mp3: (await resolveNeteasePlaybackOptions('1002', { fastPlayback: true }))[0],
    bpsFlac: (await resolveNeteasePlaybackOptions('1003', { fastPlayback: true }))[0]
  }));
  assert.equal(result.mp3.tag, '320k', 'mirror MP3 responses are labeled 320K, not lossless');
  assert.equal(result.mp3.label, '320K');
  assert.equal(result.mp3.format, 'mp3');
  assert.equal(result.mp3.bitrate, 320);
  assert.equal(result.bpsFlac.tag, 'lossless');
  assert.equal(result.bpsFlac.bitrate, 999, 'bps br values are normalized to kbps');
  assert.equal(result.bpsFlac.format, 'flac');

  // 1c. Concurrent calls are serialized with a >=350ms start-to-start gap;
  //     duplicate ids do not stampede the mirror, and cache hits avoid calls.
  await resetScenario(page);
  const mirrorDelay = { status: 200, body: null, delayMs: 80 };
  await configureMock(page, {
    mirror: {
      2001: [{ ...mirrorDelay, body: { url: 'https://mirror.invalid/netease-2001.flac', br: 999 } }],
      2002: [{ ...mirrorDelay, body: { url: 'https://mirror.invalid/netease-2002.flac', br: 999 } }],
      2003: [{ ...mirrorDelay, body: { url: 'https://mirror.invalid/netease-2003.flac', br: 999 } }]
    }
  });
  result = await page.evaluate(async () => {
    const results = await Promise.all([
      resolveNeteasePlaybackOptions('2001', { fastPlayback: true }),
      resolveNeteasePlaybackOptions('2002', { fastPlayback: true }),
      resolveNeteasePlaybackOptions('2002', { fastPlayback: true }),
      resolveNeteasePlaybackOptions('2003', { fastPlayback: true })
    ]);
    return {
      urls: results.map(items => items[0]?.url || ''),
      maxActive: window.__mock.mirrorMaxActive,
      cacheHas2002: neteaseMirrorCache.has('2002')
    };
  });
  requests = await requestSummary(page);
  const mirrorRequests = requests.filter(item => item.host === 'music-api.gdstudio.xyz');
  assert.deepEqual(mirrorRequests.map(item => item.query.id), ['2001', '2002', '2003'],
    'concurrent distinct ids are serialized in arrival order and duplicate ids hit the cache');
  assert.equal(result.maxActive, 1, 'at most one mirror request is in flight at a time');
  assert.equal(result.cacheHas2002, true, 'resolved mirror streams are cached under the song id');
  assert.equal(result.urls[1], result.urls[2], 'concurrent duplicate calls share the cached stream');
  for (let index = 1; index < mirrorRequests.length; index += 1) {
    const previous = mirrorRequests[index - 1];
    const current = mirrorRequests[index];
    assert.ok(current.at >= previous.endAt, `mirror request ${index} starts after the previous finishes (no overlap)`);
    assert.ok(current.at - previous.at >= 340,
      `mirror start-to-start interval is at least 350ms (got ${current.at - previous.at}ms)`);
  }

  // Cache hit within TTL: no extra mirror request.
  result = await page.evaluate(async () => {
    const before = window.__mock.requests.length;
    const items = await resolveNeteasePlaybackOptions('2002', { fastPlayback: true });
    return { before, after: window.__mock.requests.length, urls: items.map(item => item.url) };
  });
  assert.equal(result.before, result.after, 'a cache hit within TTL makes no new request');
  assert.equal(result.urls[0], 'https://mirror.invalid/netease-2002.flac');

  // Cache TTL expiry: aging the cache entry forces a fresh mirror request, and
  // two concurrent lookups of the expired id collapse into one refresh.
  result = await page.evaluate(async () => {
    const id = '2002';
    const ttl = NETEASE_MIRROR_CACHE_TTL;
    const entry = neteaseMirrorCache.get(id);
    entry.createdAt = Date.now() - ttl - 1;
    window.__mock.mirror[id] = [{
      status: 200,
      body: { url: 'https://mirror.invalid/netease-2002-refreshed.flac', br: 999 }
    }];
    const before = window.__mock.requests.length;
    const [first, second] = await Promise.all([
      resolveNeteasePlaybackOptions(id, { fastPlayback: true }),
      resolveNeteasePlaybackOptions(id, { fastPlayback: true })
    ]);
    return {
      ttl,
      before,
      after: window.__mock.requests.length,
      first: first[0]?.url,
      second: second[0]?.url
    };
  });
  assert.equal(result.ttl, 6 * 60 * 1000, 'mirror cache TTL is six minutes');
  assert.equal(result.after - result.before, 1,
    'an expired mirror entry is refreshed once even for concurrent lookups');
  assert.equal(result.first, 'https://mirror.invalid/netease-2002-refreshed.flac');
  assert.equal(result.second, result.first);
  requests = await requestSummary(page);
  assert.equal(requests.filter(item => item.host === 'music-api.gdstudio.xyz' && item.query.id === '2002').length, 2,
    '2002 was requested once initially and once after TTL expiry');

  // 1d. 429 retries with backoff, then falls back in order:
  //     GD mirror (2 attempts) -> official 320K -> official 128K -> outer 128K.
  await resetScenario(page);
  await configureMock(page, {
    mirror: {
      3002: [
        { status: 429, body: 'rate limited' },
        { status: 429, body: 'rate limited' }
      ]
    },
    official: {
      exhigh: [{ status: 200, body: { data: [{ url: 'https://official.invalid/netease-3002-320.mp3', br: 320000, type: 'mp3', size: 4000000 }] } }],
      standard: [{ status: 200, body: { data: [{ url: 'https://official.invalid/netease-3002-128.mp3', br: 128000, type: 'mp3', size: 2000000 }] } }]
    }
  });
  result = await page.evaluate(async () => {
    const startedAt = Date.now();
    const results = await resolveNeteasePlaybackOptions('3002');
    return { results, elapsed: Date.now() - startedAt };
  });
  requests = await requestSummary(page);
  assert.equal(requests.filter(item => item.host === 'music-api.gdstudio.xyz').length, 2,
    'a 429 on the mirror is retried exactly once before falling back');
  const rateLimited = requests.filter(item => item.host === 'music-api.gdstudio.xyz');
  assert.ok(rateLimited[1].at - rateLimited[0].at >= 1500,
    `429 retry honors the backoff delay (got ${rateLimited[1].at - rateLimited[0].at}ms)`);
  assert.ok(result.elapsed >= 1500, 'fallback does not happen before the backoff completes');
  const officialRequests = requests.filter(item => item.host === 'music.163.com' && item.path === '/api/song/enhance/player/url/v1');
  assert.deepEqual(officialRequests.map(item => item.official.level), ['exhigh', 'standard'],
    'official 320K is tried before the lower official/outer 128K tiers');
  assert.equal(officialRequests[0].official.id, '3002');
  assert.equal(officialRequests[0].query.ids, '[3002]');
  assert.equal(officialRequests[0].query.encodeType, 'mp3');
  assert.equal(officialRequests[1].query.ids, '[3002]');
  assert.equal(officialRequests[0].headers.Referer, 'https://music.163.com/');
  assert.deepEqual(result.results.map(item => item.tag), ['320k', '128k', '128k']);
  assert.deepEqual(result.results.map(item => item.label), ['320K', '128K', '128K']);
  assert.deepEqual(result.results.map(item => item.provider), ['网易云公开接口', '网易云公开接口', '网易云外链']);
  assert.equal(result.results[0].url, 'https://official.invalid/netease-3002-320.mp3');
  assert.equal(result.results[1].url, 'https://official.invalid/netease-3002-128.mp3');
  assert.equal(result.results[2].url, 'https://music.163.com/song/media/outer/url?id=3002.mp3',
    'the guaranteed public outer 128K stream is the last fallback');
  assert.equal(result.results[2].bitrate, 128);
  assert.equal(result.results[2].format, 'mp3');

  // 1e. 503 is also retried; when the retry succeeds the mirror stream wins
  //     priority and official tiers are only merged as extra quality options.
  await resetScenario(page);
  await configureMock(page, {
    mirror: {
      3003: [
        { status: 503, body: 'service unavailable' },
        { status: 200, body: { url: 'https://mirror.invalid/netease-3003.flac', br: 999 } }
      ]
    }
  });
  result = await page.evaluate(async () => {
    const results = await resolveNeteasePlaybackOptions('3003');
    return { results };
  });
  requests = await requestSummary(page);
  const retried = requests.filter(item => item.host === 'music-api.gdstudio.xyz');
  assert.equal(retried.length, 2, '503 on the mirror is retried once');
  assert.ok(retried[1].at - retried[0].at >= 1500, '503 retry waits for the backoff');
  assert.equal(result.results[0].url, 'https://mirror.invalid/netease-3003.flac',
    'a successful mirror retry keeps the lossless stream first');
  assert.equal(result.results[0].tag, 'lossless');
  assert.deepEqual(result.results.map(item => item.label), ['LOSSLESS', '320K', '128K', '128K']);
  assert.deepEqual(result.results.map(item => item.provider),
    ['GD 公开镜像', '网易云公开接口', '网易云公开接口', '网易云外链']);
  assert.deepEqual(requests.map(item => item.host), [
    'music-api.gdstudio.xyz', 'music-api.gdstudio.xyz', 'music.163.com', 'music.163.com'
  ], 'full resolution order is mirror (retried) then official 320K then official 128K; outer is not probed');

  // 1f. fastPlayback on mirror failure: one mirror attempt, then the first
  //     official tier; if that fails, the outer 128K stream; never blocks on
  //     the full quality ladder.
  await resetScenario(page);
  await configureMock(page, {
    mirror: { 4001: [{ status: 429, body: 'rate limited' }] }
  });
  result = await page.evaluate(async () => {
    const startedAt = Date.now();
    const results = await resolveNeteasePlaybackOptions('4001', { fastPlayback: true });
    return { results, elapsed: Date.now() - startedAt };
  });
  requests = await requestSummary(page);
  assert.equal(requests.filter(item => item.host === 'music-api.gdstudio.xyz').length, 1,
    'fastPlayback makes only one mirror attempt and does not retry');
  assert.equal(requests.filter(item => item.host === 'music.163.com').length, 1,
    'fastPlayback falls through to one official 320K attempt');
  assert.equal(requests.at(-1).official.level, 'exhigh');
  assert.equal(requests.at(-1).query.ids, '[4001]');
  assert.equal(result.results.length, 1, 'fast playback returns as soon as one stream is usable');
  assert.equal(result.results[0].url, 'https://official.example/netease-4001-320.mp3');
  assert.equal(result.results[0].tag, '320k');
  assert.equal(result.results[0].provider, '网易云公开接口');
  assert.ok(result.elapsed < 1500, `fast fallback is prompt (took ${result.elapsed}ms)`);

  await resetScenario(page);
  await configureMock(page, {
    mirror: { 4002: [{ status: 429, body: 'rate limited' }] },
    official: { exhigh: [{ status: 200, body: { data: [] } }] }
  });
  result = await page.evaluate(async () => {
    const startedAt = Date.now();
    const results = await resolveNeteasePlaybackOptions('4002', { fastPlayback: true });
    return { results, elapsed: Date.now() - startedAt };
  });
  requests = await requestSummary(page);
  assert.equal(requests.filter(item => item.host === 'music-api.gdstudio.xyz').length, 1);
  assert.deepEqual(requests.filter(item => item.host === 'music.163.com').map(item => item.official.level), ['exhigh'],
    'fastPlayback never requests the second official tier');
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].url, 'https://music.163.com/song/media/outer/url?id=4002.mp3',
    'fastPlayback ends on the public outer 128K stream when mirror and official fail');
  assert.equal(result.results[0].provider, '网易云外链');
  assert.ok(result.elapsed < 1500, `fast outer fallback is prompt (took ${result.elapsed}ms)`);

  // 1g. Empty ids never fabricate an unusable outer URL.
  await resetScenario(page);
  result = await page.evaluate(async () => ({
    options: await resolveNeteasePlaybackOptions('   ', { fastPlayback: true }),
    requests: window.__mock.requests.length
  }));
  assert.deepEqual(result.options, [], 'empty NetEase ids resolve to no options');
  assert.equal(result.requests, 0);

  // 1h. A thrown mirror request is contained: it falls back for that song and
  //     does not poison the serialized mirror queue for later songs.
  await resetScenario(page);
  await configureMock(page, {
    mirror: { 6001: [{ reject: true }] }
  });
  result = await page.evaluate(async () => {
    const failed = await resolveNeteasePlaybackOptions('6001', { fastPlayback: true });
    const next = await resolveNeteasePlaybackOptions('6002', { fastPlayback: true });
    return {
      failed: failed.map(item => ({ url: item.url, provider: item.provider, tag: item.tag })),
      next: next.map(item => ({ url: item.url, provider: item.provider, tag: item.tag }))
    };
  });
  requests = await requestSummary(page);
  assert.equal(requests.filter(item => item.host === 'music-api.gdstudio.xyz' && item.query.id === '6001').length, 1,
    'fast playback makes one mirror attempt even when the request throws');
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].provider, '网易云公开接口',
    'a thrown mirror request falls back to the official 320K stream');
  assert.equal(result.failed[0].url, 'https://official.example/netease-6001-320.mp3');
  assert.equal(result.failed[0].tag, '320k');
  assert.equal(result.next.length, 1);
  assert.equal(result.next[0].provider, 'GD 公开镜像',
    'the mirror queue still serves later songs after an earlier request threw');
  assert.equal(result.next[0].url, 'https://cdn.example/netease-6002.flac');
  assert.equal(result.next[0].tag, 'lossless');

  // =========================================================================
  // 2. QQ vkey: payload, candidate order/flags, purl+sip URL building, fast
  //    short-circuit, Meting fallback only after vkey, and official search.
  // =========================================================================

  // 2a. Candidate order for a lossless+320 track when every vkey is empty.
  await resetScenario(page);
  await configureMock(page, { vkeyDefault: 'empty' });
  result = await page.evaluate(async () => {
    const track = {
      uid: 'qq-order', source: 'qq', qqId: 'MIDORDER', songMid: 'MIDORDER', songid: 'MIDORDER',
      qqHasLossless: true, qqHas320: true
    };
    const options = await fetchQQPublicQualityOptions(track);
    return { options };
  });
  requests = await requestSummary(page);
  const vkeyRequests = requests.filter(item => item.host === 'u.y.qq.com');
  assert.deepEqual(vkeyRequests.map(item => item.vkeyFilename), [
    'F000MIDORDERMIDORDER.flac',
    'M800MIDORDERMIDORDER.mp3',
    'M500MIDORDERMIDORDER.mp3'
  ], 'QQ vkey tries FLAC, then 320K, then 128K in order');
  assert.deepEqual(result.options, [], 'empty purl responses produce no quality options');
  vkeyRequests.forEach((item, index) => {
    assert.equal(item.method, 'GET');
    assert.equal(item.path, '/cgi-bin/musicu.fcg');
    assert.equal(item.vkeyFormat, 'json');
    assert.equal(item.query.format, 'json');
    assert.equal(item.headers.Referer, 'https://y.qq.com/');
    const payload = item.vkey;
    assert.ok(payload, 'vkey request carries the JSON data payload');
    assert.equal(payload.req_0.module, 'vkey.GetVkeyServer');
    assert.equal(payload.req_0.method, 'CgiGetVkey');
    assert.deepEqual(payload.req_0.param.songmid, ['MIDORDER']);
    assert.equal(payload.req_0.param.guid, '10000');
    assert.deepEqual(payload.req_0.param.songtype, [0]);
    assert.equal(payload.req_0.param.uin, '0');
    assert.equal(payload.req_0.param.loginflag, 1);
    assert.equal(payload.req_0.param.platform, '20');
    assert.deepEqual(payload.req_0.param.filename, [vkeyRequests[index].vkeyFilename]);
  });

  // 2b. qqHasLossless / qqHas320 flags prune candidates; 128K always remains.
  await resetScenario(page);
  await configureMock(page, { vkeyDefault: 'empty' });
  result = await page.evaluate(async () => {
    const base = { source: 'qq', songid: 'unused' };
    const calls = [
      ['F1', { ...base, qqId: 'F1', qqHasLossless: false, qqHas320: true }],
      ['F2', { ...base, qqId: 'F2', qqHasLossless: true, qqHas320: false }],
      ['F3', { ...base, qqId: 'F3', qqHasLossless: false, qqHas320: false }],
      ['F4', { ...base, qqId: 'F4' }]
    ];
    for (const [, track] of calls) await fetchQQPublicQualityOptions(track);
    return {
      filenames: window.__mock.requests.map(item => item.vkeyFilename)
    };
  });
  const perMid = mid => result.filenames.filter(name => name.includes(mid));
  assert.deepEqual(perMid('F1'), ['M800F1F1.mp3', 'M500F1F1.mp3'],
    'qqHasLossless=false starts at 320K and still includes 128K');
  assert.deepEqual(perMid('F2'), ['F000F2F2.flac', 'M500F2F2.mp3'],
    'qqHas320=false skips 320K but keeps lossless and 128K');
  assert.deepEqual(perMid('F3'), ['M500F3F3.mp3'],
    'a 128K-only track only asks for M500');
  assert.deepEqual(perMid('F4'), ['F000F4F4.flac', 'M800F4F4.mp3', 'M500F4F4.mp3'],
    'tracks without size flags (e.g. recovery candidates) try all tiers');

  // A QQ track without any mid never builds F000undefined... candidates.
  await resetScenario(page);
  result = await page.evaluate(async () => ({
    options: await fetchQQPublicQualityOptions({ source: 'qq', title: '无 ID' }),
    requests: window.__mock.requests.length
  }));
  assert.deepEqual(result.options, [], 'missing QQ mids resolve to no quality options');
  assert.equal(result.requests, 0, 'missing QQ mids never produce vkey requests');

  // 2c. URL resolution: absolute purl, relative purl + http sip, http purl,
  //     protocol-relative purl, protocol-relative sip, and missing sip.
  await resetScenario(page);
  await configureMock(page, {
    vkeyDefault: 'empty',
    vkey: {
      'F000MIDURLMIDURL.flac': { purl: 'https://dl.stream.qqmusic.qq.com/F000MIDURLMIDURL.flac?vkey=abs' },
      'M800MIDURLMIDURL.mp3': { purl: 'M800MIDURLMIDURL.mp3?vkey=rel&guid=10000', sip: ['http://dl.stream.qqmusic.qq.com/'] },
      'M500MIDURLMIDURL.mp3': { purl: 'http://dl.stream.qqmusic.qq.com/M500MIDURLMIDURL.mp3?vkey=http' }
    }
  });
  result = await page.evaluate(async () => {
    const track = { source: 'qq', qqId: 'MIDURL', qqHasLossless: true, qqHas320: true };
    return { options: await fetchQQPublicQualityOptions(track) };
  });
  assert.equal(result.options.length, 3, 'all three vkey tiers resolve when purls are present');
  assert.equal(result.options[0].url, 'https://dl.stream.qqmusic.qq.com/F000MIDURLMIDURL.flac?vkey=abs');
  assert.equal(result.options[0].label, 'LOSSLESS');
  assert.equal(result.options[0].tag, 'lossless');
  assert.equal(result.options[0].format, 'flac');
  assert.equal(result.options[0].headers.Referer, 'https://y.qq.com/');
  assert.equal(result.options[1].url, 'https://dl.stream.qqmusic.qq.com/M800MIDURLMIDURL.mp3?vkey=rel&guid=10000',
    'relative purl is joined with sip and upgraded to https');
  assert.equal(result.options[1].label, '320K');
  assert.equal(result.options[1].tag, '320k');
  assert.equal(result.options[1].format, 'mp3');
  assert.equal(result.options[2].url, 'https://dl.stream.qqmusic.qq.com/M500MIDURLMIDURL.mp3?vkey=http',
    'absolute http purl is upgraded to https');
  assert.equal(result.options[2].label, '128K');
  assert.equal(result.options[2].tag, '128k');

  await resetScenario(page);
  await configureMock(page, {
    vkeyDefault: 'empty',
    vkey: {
      'M800MIDPROTOMIDPROTO.mp3': { purl: '//dl.stream.qqmusic.qq.com/M800MIDPROTOMIDPROTO.mp3?vkey=proto' },
      'M500MIDPROTOMIDPROTO.mp3': { purl: 'M500MIDPROTOMIDPROTO.mp3?vkey=rel', sip: ['//dl.stream.qqmusic.qq.com/'] }
    }
  });
  result = await page.evaluate(async () => {
    const track = { source: 'qq', qqId: 'MIDPROTO', qqHasLossless: false, qqHas320: true };
    return { options: await fetchQQPublicQualityOptions(track) };
  });
  assert.equal(result.options.length, 2);
  assert.equal(result.options[0].url, 'https://dl.stream.qqmusic.qq.com/M800MIDPROTOMIDPROTO.mp3?vkey=proto',
    'protocol-relative purl is normalized to absolute https');
  assert.equal(result.options[1].url, 'https://dl.stream.qqmusic.qq.com/M500MIDPROTOMIDPROTO.mp3?vkey=rel',
    'protocol-relative sip is normalized to absolute https');

  await resetScenario(page);
  await configureMock(page, {
    vkeyDefault: 'empty',
    vkey: {
      'M800MIDSIPMIDSIP.mp3': { purl: 'M800MIDSIPMIDSIP.mp3?vkey=nosip', sip: [] },
      'M500MIDSIPMIDSIP.mp3': { purl: 'https://dl.stream.qqmusic.qq.com/M500MIDSIPMIDSIP.mp3?vkey=ok' }
    }
  });
  result = await page.evaluate(async () => {
    const track = { source: 'qq', qqId: 'MIDSIP', qqHasLossless: false, qqHas320: true };
    return { options: await fetchQQPublicQualityOptions(track), requests: window.__mock.requests.length };
  });
  assert.equal(result.requests, 2, 'a relative purl without sip fails that tier and continues');
  assert.equal(result.options.length, 1, 'the valid 128K vkey is still returned');
  assert.equal(result.options[0].url, 'https://dl.stream.qqmusic.qq.com/M500MIDSIPMIDSIP.mp3?vkey=ok');
  assert.equal(result.options[0].tag, '128k');

  // 2d. fastPlayback short-circuits on the first usable vkey but still walks
  //     the full tier order when earlier tiers are empty.
  await resetScenario(page);
  await configureMock(page, { vkeyDefault: 'ok' });
  result = await page.evaluate(async () => {
    const track = { source: 'qq', qqId: 'MIDFAST', qqHasLossless: true, qqHas320: true };
    return {
      options: await fetchQQPublicQualityOptions(track, { fastPlayback: true }),
      requests: window.__mock.requests.length
    };
  });
  assert.equal(result.requests, 1, 'fastPlayback stops after the first usable FLAC vkey');
  assert.equal(result.options.length, 1);
  assert.equal(result.options[0].tag, 'lossless');
  assert.equal(result.options[0].url, 'https://dl.stream.qqmusic.qq.com/F000MIDFASTMIDFAST.flac?vkey=mock&guid=10000');

  await resetScenario(page);
  await configureMock(page, {
    vkeyDefault: 'ok',
    vkey: { 'F000MIDFAST2MIDFAST2.flac': { empty: true } }
  });
  result = await page.evaluate(async () => {
    const track = { source: 'qq', qqId: 'MIDFAST2', qqHasLossless: true, qqHas320: true };
    return {
      options: await fetchQQPublicQualityOptions(track, { fastPlayback: true }),
      filenames: window.__mock.requests.map(item => item.vkeyFilename)
    };
  });
  assert.deepEqual(result.filenames, ['F000MIDFAST2MIDFAST2.flac', 'M800MIDFAST2MIDFAST2.mp3'],
    'fastPlayback falls from empty FLAC to 320K then stops');
  assert.equal(result.options.length, 1);
  assert.equal(result.options[0].tag, '320k');

  await resetScenario(page);
  await configureMock(page, {
    vkeyDefault: 'ok',
    vkey: {
      'F000MIDFAST3MIDFAST3.flac': { empty: true },
      'M800MIDFAST3MIDFAST3.mp3': { empty: true }
    }
  });
  result = await page.evaluate(async () => {
    const track = { source: 'qq', qqId: 'MIDFAST3', qqHasLossless: true, qqHas320: true };
    return {
      options: await fetchQQPublicQualityOptions(track, { fastPlayback: true }),
      filenames: window.__mock.requests.map(item => item.vkeyFilename)
    };
  });
  assert.deepEqual(result.filenames, [
    'F000MIDFAST3MIDFAST3.flac', 'M800MIDFAST3MIDFAST3.mp3', 'M500MIDFAST3MIDFAST3.mp3'
  ], 'fastPlayback still reaches the free 128K vkey when FLAC and 320K are empty');
  assert.equal(result.options.length, 1);
  assert.equal(result.options[0].tag, '128k');
  assert.equal(result.options[0].url, 'https://dl.stream.qqmusic.qq.com/M500MIDFAST3MIDFAST3.mp3?vkey=mock&guid=10000');

  // 2e. fetchQQDetails with working vkey: quality options merged, no Meting.
  await resetScenario(page);
  await configureMock(page, { vkeyDefault: 'ok' });
  result = await page.evaluate(async () => {
    const track = {
      uid: 'qq-details-ok', source: 'qq', qqId: 'MIDDET', songMid: 'MIDDET', songid: 'MIDDET',
      title: '详情测试', artist: '歌手', qqHasLossless: true, qqHas320: true,
      lrcUrl: 'https://api.qijieya.cn/meting/?server=tencent&type=lrc&id=MIDDET', lrc: null, cover: null,
      audioUrl: null, detailsLoaded: false
    };
    await fetchQQDetails(track, { fastPlayback: false, skipLyrics: true });
    return {
      track: {
        audioUrl: track.audioUrl,
        audioHeaders: track.audioHeaders,
        qualityOptions: (track.qualityOptions || []).map(option => ({
          url: option.url, label: option.label, tag: option.tag, provider: option.provider
        })),
        quality: track.quality,
        qualityLabel: track.qualityLabel,
        playbackSource: track.playbackSource,
        detailsLoaded: track.detailsLoaded,
        fastPlaybackDetails: track.fastPlaybackDetails,
        lrc: track.lrc,
        lrcUrl: track.lrcUrl,
        cover: track.cover
      },
      requests: window.__mock.requests.map(item => ({ host: item.host, path: item.path, vkeyFilename: item.vkeyFilename }))
    };
  });
  assert.deepEqual(result.requests.map(item => item.vkeyFilename), [
    'F000MIDDETMIDDET.flac', 'M800MIDDETMIDDET.mp3', 'M500MIDDETMIDDET.mp3'
  ], 'non-fast fetchQQDetails resolves every vkey tier');
  assert.equal(result.requests.some(item => item.host === 'api.qijieya.cn'), false,
    'Meting is not contacted when vkey succeeds');
  assert.equal(result.track.audioUrl, 'https://dl.stream.qqmusic.qq.com/F000MIDDETMIDDET.flac?vkey=mock&guid=10000');
  assert.deepEqual(result.track.qualityOptions.map(option => option.tag), ['lossless', '320k', '128k'],
    'QQ quality options are sorted best-first');
  assert.deepEqual(result.track.qualityOptions.map(option => option.label), ['LOSSLESS', '320K', '128K']);
  assert.equal(result.track.quality, 'lossless');
  assert.equal(result.track.qualityLabel, 'LOSSLESS');
  assert.equal(result.track.playbackSource, 'qq');
  assert.equal(result.track.detailsLoaded, true);
  assert.equal(result.track.fastPlaybackDetails, false);
  assert.equal(result.track.audioHeaders.Referer, 'https://y.qq.com/');
  assert.equal(result.track.lrc, null, 'skipLyrics leaves lyrics for the background upgrade');
  assert.equal(result.track.lrcUrl, 'https://api.qijieya.cn/meting/?server=tencent&type=lrc&id=MIDDET');
  assert.equal(result.track.cover, 'https://api.qijieya.cn/meting/?server=tencent&type=pic&id=MIDDET');

  // 2f. fetchQQDetails falls back to Meting only after every vkey fails.
  await resetScenario(page);
  await configureMock(page, {
    vkeyDefault: 'empty',
    meting: { url: { status: 200, headers: { 'content-type': 'audio/mpeg' }, body: '' } }
  });
  result = await page.evaluate(async () => {
    const track = {
      uid: 'qq-details-fallback', source: 'qq', qqId: 'MIDFALL', songMid: 'MIDFALL', songid: 'MIDFALL',
      title: '回退测试', artist: '歌手', qqHasLossless: true, qqHas320: true,
      cover: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      audioUrl: null, detailsLoaded: false
    };
    await fetchQQDetails(track, { fastPlayback: false, skipLyrics: true });
    return {
      track: {
        audioUrl: track.audioUrl,
        qualityOptions: (track.qualityOptions || []).map(option => ({ url: option.url, label: option.label, tag: option.tag })),
        detailsLoaded: track.detailsLoaded,
        fastPlaybackDetails: track.fastPlaybackDetails
      },
      requests: window.__mock.requests.map(item => ({
        host: item.host, path: item.path, method: item.method,
        vkeyFilename: item.vkeyFilename, meting: item.meting
      }))
    };
  });
  const metingProbeIndex = result.requests.findIndex(item => item.host === 'api.qijieya.cn');
  const lastVkeyIndex = result.requests.reduce((last, item, index) => item.host === 'u.y.qq.com' ? index : last, -1);
  assert.equal(result.requests.filter(item => item.host === 'u.y.qq.com').length, 3,
    'all three vkey tiers fail before Meting is considered');
  assert.ok(metingProbeIndex > lastVkeyIndex, 'the Meting request happens only after vkey requests');
  assert.equal(result.requests[metingProbeIndex].method, 'HEAD');
  assert.deepEqual(result.requests[metingProbeIndex].meting,
    { type: 'url', server: 'tencent', query: 'MIDFALL' });
  assert.equal(result.track.audioUrl, 'https://api.qijieya.cn/meting/?server=tencent&type=url&id=MIDFALL',
    'Meting becomes the stream only after vkey fails');
  assert.equal(result.track.detailsLoaded, true);
  assert.equal(result.track.qualityOptions.length, 1);
  assert.equal(result.track.fastPlaybackDetails, false);

  // When both vkey and the Meting probe fail, the Kuwo fallback is attempted
  // and no fake audio URL is reported.
  await resetScenario(page);
  await configureMock(page, {
    vkeyDefault: 'empty',
    meting: { url: { status: 404, headers: { 'content-type': 'text/html' }, body: 'nope' } }
  });
  result = await page.evaluate(async () => {
    const track = {
      uid: 'qq-details-fail', source: 'qq', qqId: 'MIDFAIL', songMid: 'MIDFAIL', songid: 'MIDFAIL',
      title: '回退测试', artist: '歌手', qqHasLossless: true, qqHas320: true,
      cover: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      audioUrl: null, detailsLoaded: false
    };
    await fetchQQDetails(track, { fastPlayback: false, skipLyrics: true });
    return {
      track: {
        audioUrl: track.audioUrl,
        qualityOptions: track.qualityOptions,
        detailsLoaded: track.detailsLoaded
      },
      hosts: window.__mock.requests.map(item => item.host)
    };
  });
  assert.equal(result.track.audioUrl, null, 'a failed vkey + Meting probe does not fabricate a stream');
  assert.equal(result.track.detailsLoaded, false);
  assert.equal(result.track.qualityOptions.length, 0);
  assert.ok(result.hosts.lastIndexOf('xiaoapi.cn') > result.hosts.lastIndexOf('api.qijieya.cn'),
    'the Kuwo fallback search runs after the failed Meting probe');
  assert.ok(result.hosts.lastIndexOf('api.qijieya.cn') > result.hosts.lastIndexOf('u.y.qq.com'),
    'both fallbacks happen only after vkey fails');

  // Fast QQ playback with every vkey empty still falls to Meting promptly
  // (no HEAD probe), but only after the full vkey ladder was tried.
  await resetScenario(page);
  await configureMock(page, { vkeyDefault: 'empty' });
  result = await page.evaluate(async () => {
    const track = {
      uid: 'qq-details-fast-fallback', source: 'qq', qqId: 'MIDFASTFALL', songMid: 'MIDFASTFALL', songid: 'MIDFASTFALL',
      title: '快速回退', artist: '歌手', qqHasLossless: true, qqHas320: true,
      cover: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      audioUrl: null, detailsLoaded: false
    };
    await fetchQQDetails(track, { fastPlayback: true, skipLyrics: true });
    return {
      track: {
        audioUrl: track.audioUrl,
        qualityOptions: (track.qualityOptions || []).map(option => ({ url: option.url, label: option.label, tag: option.tag })),
        detailsLoaded: track.detailsLoaded,
        fastPlaybackDetails: track.fastPlaybackDetails
      },
      hosts: window.__mock.requests.map(item => item.host)
    };
  });
  assert.deepEqual(result.hosts, ['u.y.qq.com', 'u.y.qq.com', 'u.y.qq.com'],
    'fast QQ fallback tries all vkeys and avoids the Meting HEAD probe');
  assert.equal(result.track.audioUrl, 'https://api.qijieya.cn/meting/?server=tencent&type=url&id=MIDFASTFALL');
  assert.equal(result.track.detailsLoaded, true, 'fast playback still gets a playable (Meting) URL to start audio');
  assert.equal(result.track.fastPlaybackDetails, true);
  assert.equal(result.track.qualityOptions.length, 1);

  // Fast QQ playback with a working first vkey only makes one vkey request.
  await resetScenario(page);
  await configureMock(page, { vkeyDefault: 'ok' });
  result = await page.evaluate(async () => {
    const track = {
      uid: 'qq-details-fast-ok', source: 'qq', qqId: 'MIDFASTOK', songMid: 'MIDFASTOK', songid: 'MIDFASTOK',
      title: '快速成功', artist: '歌手', qqHasLossless: true, qqHas320: true,
      cover: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      audioUrl: null, detailsLoaded: false
    };
    await fetchQQDetails(track, { fastPlayback: true, skipLyrics: true });
    return {
      audioUrl: track.audioUrl,
      qualityCount: (track.qualityOptions || []).length,
      detailsLoaded: track.detailsLoaded,
      fastPlaybackDetails: track.fastPlaybackDetails,
      hosts: window.__mock.requests.map(item => item.host)
    };
  });
  assert.deepEqual(result.hosts, ['u.y.qq.com'], 'fast QQ playback stops at the first usable vkey');
  assert.equal(result.audioUrl, 'https://dl.stream.qqmusic.qq.com/F000MIDFASTOKMIDFASTOK.flac?vkey=mock&guid=10000');
  assert.equal(result.qualityCount, 1);
  assert.equal(result.detailsLoaded, true);
  assert.equal(result.fastPlaybackDetails, true);

  // 2g. searchQQ uses the official public search endpoint and parses its JSON.
  await resetScenario(page);
  await configureMock(page, {
    qqSearch: {
      status: 200,
      body: {
        data: {
          song: {
            list: [
              {
                songmid: 'MIDSEARCH', songname: '晴天', singer: [{ name: '周杰伦' }, { name: '梁心颐' }],
                albumname: '叶惠美', albummid: 'ALBSEARCH', interval: 269,
                size320: 10000000, sizeflac: 30000000, sizehires: 0
              },
              {
                songmid: 'MIDSEARCH2', songname: '免费歌曲', singer: [{ name: '测试歌手' }],
                albumname: '免费专辑', albummid: '', interval: 180,
                size320: 0, sizeflac: 0, sizehires: 0
              }
            ]
          }
        }
      }
    }
  });
  result = await page.evaluate(async () => {
    const added = await searchQQ('晴天', 1, 10);
    return {
      added,
      tracks: state.searchResults.map(track => ({
        uid: track.uid, source: track.source, songid: track.songid, songMid: track.songMid,
        qqId: track.qqId, title: track.title, artist: track.artist, album: track.album,
        duration: track.duration, cover: track.cover, lrcUrl: track.lrcUrl,
        detailsLoaded: track.detailsLoaded, qqHasLossless: track.qqHasLossless, qqHas320: track.qqHas320,
        neteaseOfficialSearch: track.neteaseOfficialSearch
      })),
      inTrackMap: state.trackMap.has('qq-MIDSEARCH')
    };
  });
  requests = await requestSummary(page);
  assert.equal(requests.length, 1, 'searchQQ uses only the official endpoint when it succeeds');
  assert.equal(requests[0].host, 'c.y.qq.com');
  assert.equal(requests[0].path, '/soso/fcgi-bin/client_search_cp');
  assert.equal(requests[0].method, 'GET');
  assert.equal(requests[0].query.p, '1');
  assert.equal(requests[0].query.n, '10');
  assert.equal(requests[0].query.w, '晴天');
  assert.equal(requests[0].query.format, 'json');
  assert.equal(requests[0].query.cr, '1');
  assert.equal(requests[0].headers.Referer, 'https://y.qq.com/');
  assert.equal(result.added, 2);
  assert.equal(result.inTrackMap, true);
  const first = result.tracks[0];
  assert.equal(first.uid, 'qq-MIDSEARCH');
  assert.equal(first.source, 'qq');
  assert.equal(first.songid, 'MIDSEARCH');
  assert.equal(first.songMid, 'MIDSEARCH');
  assert.equal(first.qqId, 'MIDSEARCH');
  assert.equal(first.title, '晴天');
  assert.equal(first.artist, '周杰伦 / 梁心颐');
  assert.equal(first.album, '叶惠美');
  assert.equal(first.duration, 269);
  assert.equal(first.cover, 'https://y.gtimg.cn/music/photo_new/T002R300x300M000ALBSEARCH.jpg');
  assert.equal(first.lrcUrl, 'https://api.qijieya.cn/meting/?server=tencent&type=lrc&id=MIDSEARCH');
  assert.equal(first.detailsLoaded, false);
  assert.equal(first.qqHasLossless, true, 'sizeflac/sizehires mark lossless availability');
  assert.equal(first.qqHas320, true, 'size320 marks 320K availability');
  assert.equal(first.neteaseOfficialSearch, undefined);
  const second = result.tracks[1];
  assert.equal(second.uid, 'qq-MIDSEARCH2');
  assert.equal(second.cover, null);
  assert.equal(second.qqHasLossless, false);
  assert.equal(second.qqHas320, false);

  // searchQQ falls back to Meting only after the official search fails.
  await resetScenario(page);
  await configureMock(page, {
    qqSearch: { status: 500, body: 'upstream error' },
    meting: {
      search: {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify([{
          name: '回退歌曲', artist: '回退歌手', pic: 'https://pic.invalid/x.jpg',
          url: 'https://api.qijieya.cn/meting/?server=tencent&type=url&id=MIDMET',
          lrc: 'https://lrc.invalid/x.lrc', duration: 180
        }])
      }
    }
  });
  result = await page.evaluate(async () => {
    const added = await searchQQ('回退', 1, 10);
    const track = state.searchResults[0];
    return {
      added,
      hosts: window.__mock.requests.map(item => item.host),
      track: track ? {
        uid: track.uid, source: track.source, title: track.title, artist: track.artist,
        duration: track.duration, audioUrl: track.audioUrl, lrcUrl: track.lrcUrl,
        qqMeting: track.qqMeting, qqId: track.qqId
      } : null
    };
  });
  assert.deepEqual(result.hosts, ['c.y.qq.com', 'api.qijieya.cn'],
    'the official search is tried first and Meting only after it fails');
  assert.equal(result.added, 1);
  assert.equal(result.track.uid, 'qq-MIDMET');
  assert.equal(result.track.qqId, 'MIDMET');
  assert.equal(result.track.title, '回退歌曲');
  assert.equal(result.track.artist, '回退歌手');
  assert.equal(result.track.audioUrl, 'https://api.qijieya.cn/meting/?server=tencent&type=url&id=MIDMET');
  assert.equal(result.track.qqMeting, true);

  console.log('PASS NetEase mirror ordering/serialization/cache/retry/fallback and QQ vkey payload/order/URL/fallback/public search');

  // =========================================================================
  // 3. Layered playback: first stream fast, then background metadata upgrade.
  // =========================================================================
  const playbackSource = await readFile(resolve(root, 'js/app-playback.js'), 'utf8');
  const playTrackStart = playbackSource.indexOf('async function playTrack(');
  const playTrackEnd = playbackSource.indexOf('function getActiveList(');
  assert.ok(playTrackStart >= 0 && playTrackEnd > playTrackStart, 'playTrack source is discoverable');
  const playTrackBody = playbackSource.slice(playTrackStart, playTrackEnd);
  assert.ok(playTrackBody.includes('await ensureTrackDetails(track,false,{fastPlayback:true,skipLyrics:true});'),
    'first play resolves a fast stream before audio starts');
  assert.ok(playTrackBody.includes('window.setTimeout(()=>void upgradeTrackDetailsInBackground(track,requestId,applyUI),1800);'),
    'full metadata upgrade is scheduled in the background after playback starts');
  const upgradeStart = playbackSource.indexOf('async function upgradeTrackDetailsInBackground(');
  const upgradeEnd = playbackSource.indexOf('async function prefetchPlaybackResolutionWindow(');
  assert.ok(upgradeStart >= 0 && upgradeEnd > upgradeStart, 'background upgrade source is discoverable');
  const upgradeBody = playbackSource.slice(upgradeStart, upgradeEnd);
  assert.ok(upgradeBody.includes('await ensureTrackDetails(track,true,{upgradeFast:true,skipLyrics:true});'),
    'background upgrade re-resolves full quality options when fast details are present');
  assert.ok(upgradeBody.includes('await fetchTrackLyrics(track,true);'),
    'background upgrade backfills lyrics after the stream is playing');
  assert.ok(upgradeBody.includes('cachePlaybackResolution(track);'),
    'background upgrade refreshes the playback resolution cache');
  assert.equal(/ensureTrackDetails\(track,true\)/.test(playTrackBody), false,
    'first play never awaits full details before starting audio');

  await resetScenario(page);
  result = await page.evaluate(async () => {
    const track = {
      uid: 'netease-9001', source: 'netease', songid: '9001', keyword: '分层播放测试',
      title: '分层播放测试', artist: '镜像歌手', album: '测试专辑', duration: 240,
      cover: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      audioUrl: null, lrc: null,
      lrcUrl: 'https://music.163.com/api/song/lyric?id=9001&lv=-1&kv=-1&tv=-1',
      detailsLoaded: false, quality: null, qualityLabel: null
    };
    state.favorites = [track];
    state.playContext = { type: 'favorites', index: 0 };
    state.trackMap.set(track.uid, track);
    window.__layeredTrack = track;

    // Spy on ensureTrackDetails to verify the exact first-play/upgrade contract
    // while still executing the real resolver and media pipeline.
    window.__ensureCalls = [];
    window.__originalEnsureTrackDetails = window.ensureTrackDetails;
    window.ensureTrackDetails = async function (target, silent, options = {}) {
      const rec = {
        uid: target.uid, silent: Boolean(silent), options: { ...options },
        startedAt: Date.now(), requestsBefore: window.__mock.requests.length
      };
      try {
        const value = await window.__originalEnsureTrackDetails.call(this, target, silent, options);
        rec.completedAt = Date.now();
        rec.requestsAfter = window.__mock.requests.length;
        rec.qualityCount = (target.qualityOptions || []).length;
        rec.hasLrc = Boolean(target.lrc);
        rec.audioUrl = target.audioUrl || null;
        rec.fastPlaybackDetails = Boolean(target.fastPlaybackDetails);
        rec.detailsLoaded = Boolean(target.detailsLoaded);
        return value;
      } finally {
        window.__ensureCalls.push(rec);
      }
    };

    await playTrack(track, { type: 'favorites', index: 0 });
    return {
      calls: window.__ensureCalls.map(call => ({ ...call })),
      state: {
        isPlaying: state.isPlaying,
        playingDataset: document.body.dataset.playing,
        currentUid: state.currentTrack?.uid || null,
        playRequestId: state.playRequestId
      },
      track: {
        audioUrl: track.audioUrl,
        fastPlaybackDetails: track.fastPlaybackDetails,
        detailsLoaded: track.detailsLoaded,
        qualityCount: (track.qualityOptions || []).length,
        lrc: track.lrc
      },
      hosts: window.__mock.requests.map(item => item.host)
    };
  });
  assert.equal(result.calls.length, 1, 'first play performs exactly one (fast) metadata resolution');
  assert.deepEqual(result.calls[0].options, { fastPlayback: true, skipLyrics: true },
    'playTrack calls ensureTrackDetails with fastPlayback:true and skipLyrics:true first');
  assert.equal(result.calls[0].silent, false, 'the first play uses the visible loading status');
  assert.equal(result.calls[0].qualityCount, 1, 'fast playback starts with the first usable stream');
  assert.equal(result.calls[0].fastPlaybackDetails, true);
  assert.equal(result.calls[0].audioUrl, 'https://cdn.example/netease-9001.flac');
  assert.equal(result.calls[0].hasLrc, false, 'fast first pass explicitly skips lyrics');
  assert.equal(result.state.isPlaying, true, 'audio starts playing from the fast stream');
  assert.equal(result.state.playingDataset, 'true');
  assert.equal(result.state.currentUid, 'netease-9001');
  assert.deepEqual(result.hosts, ['music-api.gdstudio.xyz'],
    'only one mirror request was needed before audio started; official tiers were not awaited');
  assert.equal(result.track.audioUrl, 'https://cdn.example/netease-9001.flac');
  assert.equal(result.track.fastPlaybackDetails, true);

  // Let the 1800ms background upgrade run and wait until quality options and
  // lyrics have both been backfilled.
  await page.waitForFunction(() => {
    const calls = window.__ensureCalls || [];
    const track = window.__layeredTrack;
    return calls.length >= 2 &&
      calls.some(call => call.options?.upgradeFast === true) &&
      Boolean(track?.lrc) &&
      (track?.qualityOptions || []).length >= 3 &&
      track?.fastPlaybackDetails === false;
  }, null, { timeout: 20000 });
  result = await page.evaluate(() => {
    const track = window.__layeredTrack;
    const cacheEntry = playbackResolutionCache.get(track.uid);
    return {
      calls: window.__ensureCalls.map(call => ({ ...call })),
      track: {
        audioUrl: track.audioUrl,
        audioHeaders: track.audioHeaders,
        qualityOptions: (track.qualityOptions || []).map(option => ({
          url: option.url, label: option.label, tag: option.tag, provider: option.provider,
          bitrate: option.bitrate, format: option.format
        })),
        quality: track.quality,
        qualityLabel: track.qualityLabel,
        lrc: track.lrc,
        playbackSource: track.playbackSource,
        detailsLoaded: track.detailsLoaded,
        fastPlaybackDetails: track.fastPlaybackDetails
      },
      cache: cacheEntry ? {
        hasEntry: true,
        audioUrl: cacheEntry.fields.audioUrl,
        lrc: cacheEntry.fields.lrc,
        qualityCount: (cacheEntry.fields.qualityOptions || []).length,
        fastPlaybackDetails: cacheEntry.fields.fastPlaybackDetails,
        playbackSource: cacheEntry.fields.playbackSource
      } : { hasEntry: false },
      state: {
        isPlaying: state.isPlaying,
        lyricLines: (state.lyricLines || []).map(line => line.text)
      },
      requests: window.__mock.requests.map(item => ({
        host: item.host, path: item.path, at: item.at,
        vkeyFilename: item.vkeyFilename || null,
        official: item.official || null, meting: item.meting || null
      }))
    };
  });
  const upgradeCall = result.calls.find(call => call.options?.upgradeFast === true);
  assert.ok(upgradeCall, 'background upgrade called ensureTrackDetails with upgradeFast');
  assert.deepEqual(upgradeCall.options, { upgradeFast: true, skipLyrics: true });
  assert.equal(upgradeCall.silent, true, 'background upgrade is silent');
  assert.equal(result.calls[0].fastPlaybackDetails, true, 'the first call stayed fast');
  assert.ok(upgradeCall.startedAt - result.calls[0].completedAt >= 1500,
    `background upgrade starts after the fast phase, not before audio (delay ${upgradeCall.startedAt - result.calls[0].completedAt}ms)`);
  assert.equal(result.track.audioUrl, 'https://cdn.example/netease-9001.flac',
    'background upgrade keeps the lossless mirror stream active');
  assert.deepEqual(result.track.qualityOptions.map(option => option.label),
    ['LOSSLESS', '320K', '128K', '128K'], 'background upgrade merges the full quality ladder');
  assert.deepEqual(result.track.qualityOptions.map(option => option.provider),
    ['GD 公开镜像', '网易云公开接口', '网易云公开接口', '网易云外链']);
  assert.equal(result.track.quality, 'lossless');
  assert.equal(result.track.qualityLabel, 'LOSSLESS');
  assert.equal(result.track.detailsLoaded, true);
  assert.equal(result.track.fastPlaybackDetails, false, 'fast flag is cleared after the upgrade');
  assert.equal(result.track.playbackSource, 'netease');
  assert.equal(result.track.audioHeaders.Referer, 'https://music.163.com/');
  assert.match(result.track.lrc || '', /背景补全歌词/, 'background upgrade backfills lyrics');
  assert.match(result.track.lrc || '', /第二行歌词/);
  assert.ok(result.state.lyricLines.length >= 2, 'lyrics are parsed into the active player');
  assert.equal(result.state.lyricLines[0], '背景补全歌词');
  assert.equal(result.cache.hasEntry, true, 'playback resolution is cached in memory');
  assert.equal(result.cache.audioUrl, 'https://cdn.example/netease-9001.flac');
  assert.match(result.cache.lrc || '', /背景补全歌词/);
  assert.equal(result.cache.qualityCount, 4, 'the cache stores the upgraded full quality list');
  assert.equal(result.cache.fastPlaybackDetails, false);
  assert.equal(result.cache.playbackSource, 'netease');
  const mirrorAfterUpgrade = result.requests.filter(item => item.host === 'music-api.gdstudio.xyz');
  assert.equal(mirrorAfterUpgrade.length, 1,
    'the background upgrade reuses the cached mirror stream instead of requesting it again');
  assert.deepEqual(
    result.requests.filter(item => item.host === 'music.163.com').map(item => item.official.level),
    ['exhigh', 'standard'],
    'background upgrade backfills official 320K/128K tiers'
  );
  assert.deepEqual(
    result.requests.filter(item => item.host === 'api.qijieya.cn').map(item => item.meting.type),
    ['search'],
    'background upgrade fetches lyrics via the Meting search path'
  );
  assert.equal(result.requests.length, 4);

  // Playback resolution cache: a fresh Spotify-less track object with the same
  // uid reuses cached stream, quality options, and lyrics without any requests.
  result = await page.evaluate(async () => {
    const source = window.__layeredTrack;
    const fresh = {
      uid: source.uid, source: 'netease', songid: '9001', title: source.title, artist: source.artist,
      audioUrl: null, lrc: null, lrcUrl: null, detailsLoaded: false, qualityOptions: []
    };
    const before = window.__mock.requests.length;
    await ensureTrackDetails(fresh, true, { fastPlayback: true, skipLyrics: true });
    return {
      before,
      after: window.__mock.requests.length,
      audioUrl: fresh.audioUrl,
      lrc: fresh.lrc,
      qualityCount: (fresh.qualityOptions || []).length,
      detailsLoaded: fresh.detailsLoaded,
      playbackSource: fresh.playbackSource,
      audioHeaders: fresh.audioHeaders,
      qualityLabels: (fresh.qualityOptions || []).map(option => option.label)
    };
  });
  assert.equal(result.after, result.before, 'a playback resolution cache hit makes no network request');
  assert.equal(result.audioUrl, 'https://cdn.example/netease-9001.flac');
  assert.match(result.lrc || '', /背景补全歌词/);
  assert.equal(result.qualityCount, 4);
  assert.deepEqual(result.qualityLabels, ['LOSSLESS', '320K', '128K', '128K']);
  assert.equal(result.detailsLoaded, true);
  assert.equal(result.playbackSource, 'netease');
  assert.equal(result.audioHeaders.Referer, 'https://music.163.com/');

  // Cache TTL (15 minutes): aging the entry makes restore miss, then a fast
  // resolve repopulates it (mirror layer cache still avoids a mirror request).
  result = await page.evaluate(async () => {
    const source = window.__layeredTrack;
    const ttl = PLAYBACK_RESOLUTION_CACHE_TTL;
    const entry = playbackResolutionCache.get(source.uid);
    entry.createdAt = Date.now() - ttl - 1;
    const stale = {
      uid: source.uid, source: 'netease', songid: '9001', title: source.title,
      audioUrl: null, lrc: null, lrcUrl: null, detailsLoaded: false, qualityOptions: []
    };
    const restored = restorePlaybackResolution(stale);
    const hasAfterTtl = playbackResolutionCache.has(source.uid);
    const mirrorBefore = window.__mock.requests.filter(item => item.host === 'music-api.gdstudio.xyz').length;
    const before = window.__mock.requests.length;
    const fresh = {
      uid: source.uid, source: 'netease', songid: '9001', title: source.title,
      audioUrl: null, lrc: null, lrcUrl: null, detailsLoaded: false, qualityOptions: []
    };
    await ensureTrackDetails(fresh, true, { fastPlayback: true, skipLyrics: true });
    return {
      ttl,
      restored,
      hasAfterTtl,
      before,
      after: window.__mock.requests.length,
      mirrorBefore,
      mirrorAfter: window.__mock.requests.filter(item => item.host === 'music-api.gdstudio.xyz').length,
      repopulated: playbackResolutionCache.has(source.uid),
      cachedFast: playbackResolutionCache.get(source.uid)?.fields?.fastPlaybackDetails ?? null,
      freshAudioUrl: fresh.audioUrl,
      freshQualityCount: (fresh.qualityOptions || []).length
    };
  });
  assert.equal(result.ttl, 15 * 60 * 1000, 'playback resolution cache TTL is 15 minutes');
  assert.equal(result.restored, false, 'an expired playback resolution is not restored');
  assert.equal(result.hasAfterTtl, false, 'expired cache entries are removed');
  assert.equal(result.after, result.before, 're-resolving after expiry reuses the shorter mirror cache');
  assert.equal(result.mirrorAfter, result.mirrorBefore, 'no extra mirror call is made for an expired playback cache');
  assert.equal(result.repopulated, true, 'the fast resolution is cached again');
  assert.equal(result.cachedFast, true);
  assert.equal(result.freshAudioUrl, 'https://cdn.example/netease-9001.flac');
  assert.equal(result.freshQualityCount, 1, 'a fresh fast resolution starts from one stream again');

  // Explicit invalidation and force refresh ignore a planted stale cache entry.
  result = await page.evaluate(async () => {
    const source = window.__layeredTrack;
    const staleUrl = 'https://stale.example/old-9001.mp3';
    playbackResolutionCache.set(source.uid, {
      createdAt: Date.now(),
      fields: {
        audioUrl: staleUrl,
        detailsLoaded: true,
        fastPlaybackDetails: false,
        qualityOptions: [{ url: staleUrl, label: 'STALE', tag: 'stale' }]
      }
    });
    const fresh = {
      uid: source.uid, source: 'netease', songid: '9001', title: source.title,
      audioUrl: null, lrc: null, lrcUrl: null, detailsLoaded: false, qualityOptions: []
    };
    const mirrorBefore = window.__mock.requests.filter(item => item.host === 'music-api.gdstudio.xyz').length;
    await ensureTrackDetails(fresh, true, { force: true, fastPlayback: true, skipLyrics: true });
    const afterForce = {
      audioUrl: fresh.audioUrl,
      cacheUrl: playbackResolutionCache.get(source.uid)?.fields?.audioUrl ?? null,
      qualityLabels: (fresh.qualityOptions || []).map(option => option.label),
      mirrorCount: window.__mock.requests.filter(item => item.host === 'music-api.gdstudio.xyz').length
    };
    invalidatePlaybackResolution(fresh);
    return {
      afterForce,
      mirrorBefore,
      hasAfterInvalidate: playbackResolutionCache.has(source.uid),
      restoreAfterInvalidate: restorePlaybackResolution({
        uid: source.uid, source: 'netease', songid: '9001', audioUrl: null, detailsLoaded: false
      })
    };
  });
  assert.equal(result.afterForce.audioUrl, 'https://cdn.example/netease-9001.flac',
    'force refresh bypasses a stale playback cache entry');
  assert.notEqual(result.afterForce.audioUrl, 'https://stale.example/old-9001.mp3');
  assert.equal(result.afterForce.cacheUrl, 'https://cdn.example/netease-9001.flac',
    'force refresh rewrites the cache with the newly resolved stream');
  assert.deepEqual(result.afterForce.qualityLabels, ['LOSSLESS']);
  assert.equal(result.afterForce.mirrorCount, result.mirrorBefore,
    'force refresh still reuses the warm mirror cache');
  assert.equal(result.hasAfterInvalidate, false, 'invalidatePlaybackResolution removes the cache entry');
  assert.equal(result.restoreAfterInvalidate, false);

  console.log('PASS layered playback: fast first stream, background quality/lyrics upgrade, resolution cache hit/TTL/force/invalidation');

  // =========================================================================
  // 4. Browser source recovery: a dead favorite + playlist copy force-refreshes
  //    through public sources, regaining a playable fallback and persisting it.
  // =========================================================================
  const recoveryContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await recoveryContext.addInitScript(({ key, library }) => {
    localStorage.setItem(key, JSON.stringify(library));
  }, {
    key: LIBRARY_STORAGE_KEY,
    library: {
      version: 1,
      savedAt: new Date().toISOString(),
      favorites: [{
        uid: 'favorite-qq-dead', source: 'qq', qqId: 'DEADMID', songMid: 'DEADMID', songid: 'DEADMID',
        title: '失效收藏测试', artist: '测试歌手', album: '旧专辑', duration: 245,
        favoritedAt: 1001, playlistAddedAt: 800
      }],
      playlists: [{
        id: 'pl-recovery', name: '恢复测试歌单', tracks: [{
          uid: 'favorite-qq-dead', source: 'qq', qqId: 'DEADMID', songMid: 'DEADMID', songid: 'DEADMID',
          title: '失效收藏测试', artist: '测试歌手', album: '旧专辑', duration: 245,
          favoritedAt: 1001, playlistAddedAt: 900
        }]
      }]
    }
  });
  await recoveryContext.addInitScript(installMusicFreeBridge);
  const recoveryPage = await recoveryContext.newPage();
  watchPage(recoveryPage, 'recovery');
  await isolateExternalRequests(recoveryPage);
  await recoveryPage.goto(base, { waitUntil: 'domcontentloaded' });
  await recoveryPage.waitForFunction(() =>
    Boolean(document.body.dataset.materialStyle),
  null, { timeout: 20000 });
  await recoveryPage.waitForTimeout(250);
  await resetScenario(recoveryPage, { keepLibrary: true });
  await configureMock(recoveryPage, {
    vkeyDefault: 'empty',
    neteaseSearch: {
      status: 200,
      body: {
        result: {
          songs: [{
            id: 500, name: '失效收藏测试', ar: [{ name: '测试歌手' }],
            al: { name: '恢复专辑', picUrl: 'https://pic.invalid/500.jpg' }, dt: 245000
          }]
        }
      }
    }
  });
  result = await recoveryPage.evaluate(async () => {
    const favorite = state.favorites.find(track => track.uid === 'favorite-qq-dead');
    const duplicate = state.playlists.find(item => item.id === 'pl-recovery')?.tracks.find(track => track.uid === 'favorite-qq-dead');
    // Simulate a stale in-memory favorite: the old CDN URL is dead.
    for (const track of [favorite, duplicate]) {
      track.audioUrl = 'https://dead.example/broken.mp3';
      track.detailsLoaded = false;
      track.playbackSource = 'qq';
    }
    const before = {
      favoriteAudioUrl: favorite.audioUrl,
      favoriteDetailsLoaded: favorite.detailsLoaded,
      duplicateAudioUrl: duplicate.audioUrl
    };
    const recovered = await forceRefreshTrackSource(favorite, { force: true });
    const snapshot = track => ({
      audioUrl: track.audioUrl,
      audioHeaders: track.audioHeaders || null,
      qualityOptions: (track.qualityOptions || []).map(option => ({
        url: option.url, label: option.label, tag: option.tag
      })),
      quality: track.quality,
      qualityLabel: track.qualityLabel,
      playbackSource: track.playbackSource,
      playbackSourceLabel: track.playbackSourceLabel,
      fallbackSource: track.fallbackSource || null,
      fallbackResolvedAt: track.fallbackResolvedAt ?? null,
      detailsLoaded: track.detailsLoaded,
      fastPlaybackDetails: track.fastPlaybackDetails,
      favoritedAt: track.favoritedAt ?? null,
      playlistAddedAt: track.playlistAddedAt ?? null,
      lrc: track.lrc ?? null
    });
    const rawLibrary = localStorage.getItem('pikachu-music-library-v1');
    return {
      before,
      recovered: recovered ? {
        source: recovered.source,
        uid: recovered.uid,
        audioUrl: recovered.audioUrl,
        recoveryVerified: recovered.recoveryVerified,
        qualityLabel: recovered.qualityLabel
      } : null,
      favorite: snapshot(favorite),
      duplicate: snapshot(duplicate),
      persisted: JSON.parse(rawLibrary || 'null'),
      rawLibrary,
      requests: window.__mock.requests.map(item => ({
        host: item.host, path: item.path, method: item.method,
        vkeyFilename: item.vkeyFilename || null,
        query: { ...item.query }
      }))
    };
  });
  assert.equal(result.before.favoriteAudioUrl, 'https://dead.example/broken.mp3');
  assert.ok(result.recovered, 'force refresh recovers a playable public fallback');
  assert.equal(result.recovered.source, 'netease', 'a dead QQ favorite recovers through the NetEase public source');
  assert.equal(result.recovered.audioUrl, 'https://cdn.example/netease-500.flac');
  assert.equal(result.recovered.recoveryVerified, true, 'the recovered stream passed audio probing before being accepted');
  assert.equal(result.recovered.qualityLabel, 'LOSSLESS');

  assert.equal(result.favorite.audioUrl, 'https://cdn.example/netease-500.flac',
    'the favorite receives the recovered public stream');
  assert.equal(result.favorite.playbackSource, 'netease');
  assert.equal(result.favorite.playbackSourceLabel, '网易云');
  assert.equal(result.favorite.quality, 'lossless');
  assert.equal(result.favorite.qualityLabel, 'LOSSLESS');
  assert.deepEqual(result.favorite.qualityOptions, [{
    url: 'https://cdn.example/netease-500.flac', label: 'LOSSLESS', tag: 'lossless'
  }]);
  assert.equal(result.favorite.detailsLoaded, true);
  assert.equal(result.favorite.fastPlaybackDetails, false);
  assert.equal(result.favorite.fallbackSource?.source, 'netease');
  assert.equal(result.favorite.fallbackSource?.songid, '500');
  assert.equal(result.favorite.fallbackSource?.uid, 'netease-500');
  assert.equal(result.favorite.fallbackSource?.title, '失效收藏测试');
  assert.equal(result.favorite.fallbackSource?.artist, '测试歌手');
  assert.equal(result.favorite.fallbackSource?.resolvedAt, result.favorite.fallbackResolvedAt);
  assert.ok(Number.isFinite(result.favorite.fallbackResolvedAt));
  assert.equal(result.favorite.favoritedAt, 1001, 'favorite timestamp survives source recovery');
  assert.equal(result.favorite.playlistAddedAt, 800, 'entry timestamp survives source recovery');
  assert.equal(result.favorite.lrc, null);

  assert.equal(result.duplicate.audioUrl, 'https://cdn.example/netease-500.flac',
    'the playlist copy of the same uid is synchronized');
  assert.equal(result.duplicate.playbackSource, 'netease');
  assert.equal(result.duplicate.fallbackSource?.source, 'netease');
  assert.equal(result.duplicate.fallbackSource?.songid, '500');
  assert.equal(result.duplicate.favoritedAt, 1001);
  assert.equal(result.duplicate.playlistAddedAt, 900, 'duplicate entries keep their own playlist timestamp');

  assert.equal(result.persisted.favorites[0].audioUrl, null,
    'resolved CDN URLs are not persisted in the library');
  assert.equal(result.persisted.favorites[0].detailsLoaded, false);
  assert.equal(result.persisted.favorites[0].fallbackSource?.source, 'netease');
  assert.equal(result.persisted.favorites[0].fallbackSource?.songid, '500');
  assert.equal(result.persisted.favorites[0].fallbackSource?.uid, 'netease-500');
  assert.equal(result.persisted.favorites[0].fallbackSource?.kuwoRid, undefined);
  assert.equal(result.persisted.favorites[0].playbackSource, 'netease');
  assert.equal(result.persisted.favorites[0].favoritedAt, 1001);
  assert.equal(result.persisted.favorites[0].playlistAddedAt, 800);
  assert.equal(result.persisted.playlists[0].tracks[0].fallbackSource?.source, 'netease');
  assert.equal(result.persisted.playlists[0].tracks[0].playlistAddedAt, 900);
  assert.equal(result.rawLibrary.includes('cdn.example'), false,
    'the temporary recovered stream URL is never written to localStorage');
  assert.equal(result.rawLibrary.includes('dead.example'), false,
    'the old dead URL is not persisted either');

  // Original source is attempted before the fallback, and recovery only accepts
  // a stream after the public candidate search + audio probe succeed.
  const qqVkeyIndex = result.requests.findIndex(item => item.host === 'u.y.qq.com');
  const cloudSearchIndex = result.requests.findIndex(item => item.host === 'music.163.com' && item.path === '/api/cloudsearch/pc');
  const mirrorIndex = result.requests.findIndex(item => item.host === 'music-api.gdstudio.xyz' && item.query.id === '500');
  assert.ok(qqVkeyIndex >= 0, 'the dead original QQ source is attempted first');
  assert.ok(cloudSearchIndex > qqVkeyIndex, 'the NetEase fallback search runs after the original QQ source fails');
  assert.ok(mirrorIndex > cloudSearchIndex, 'the recovered NetEase candidate resolves its mirror stream after the search');
  assert.ok(result.requests.filter(item => item.host === 'u.y.qq.com').length >= 3,
    'recovery tries the public vkey tiers for the dead QQ source before giving up');

  console.log('PASS browser source recovery: dead favorite/playlist track force-refresh finds public NetEase fallback, syncs copies, and persists only identifiers');

  await recoveryContext.close();
  await context.close();

  assert.deepEqual(errors, [], `no page errors expected across source/playback/recovery tests, saw: ${errors.join(' | ')}`);
  console.log('PASS source playback: NetEase mirror, QQ vkey, layered playback, and browser source recovery');
} catch (error) {
  console.error('Browser errors:', errors);
  throw error;
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
}
