import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, '.qa-player-fixes');
await mkdir(output, { recursive: true });

// Expose only fixture setup and native callbacks in the test response.
const html = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(
  "document.addEventListener('DOMContentLoaded',init);",
  `window.__MUSIC_SQUARE_TEST_BRIDGE__=true;window.__playerTest={state,appSettings,dom,renderLyrics,parseLRC,setPlayerStage,syncNativeSettings,applyLyricColors,
    onNativePlaybackState,selectLibrary,syncNativePlaybackQueue,
    renderPlaylistList,openPlaylistModal,createPlaylist,setLanguage,musicFreeHostRequest,updateLyricsHighlight,
    openRingtoneRangePicker,closeRingtoneRangePicker,renderRingtoneRangePicker,openTrackActions,openLocalDeleteDialog,
    formatMusicFreeSearchFailure,recordMusicFreeSearchFailure,renderMusicFreeInstalled,serializeTrack,
    openDownloadQualityPicker,closeDownloadQualityPicker,downloadTrackAtQuality,addDownloadedTrack,
    sortPlaylistDisplayTracks,playlistSourceChoices,openPlaylistSourceModal,closePlaylistSourceModal,
    unifySelectedPlaylistSource,findTrackOnSource,currentTrackLibraryLocation,revealCurrentTrackInLibrary,
    getRingtonePickerState:()=>ringtonePickerState,
    getSchedulingState:()=>({lyricSyncFrame})};
   document.addEventListener('DOMContentLoaded',init);`
);
const appScriptPaths = [...html.matchAll(/<script src="\.\/js\/([^"]+)"><\/script>/g)]
  .map(match => match[1]);
const appSource = (await Promise.all(appScriptPaths.map(path =>
  readFile(resolve(root, 'js', path), 'utf8')
))).join('\n');
const pcmLength = 8000 * 2 * 120;
const wav = Buffer.alloc(44 + pcmLength);
wav.write('RIFF'); wav.writeUInt32LE(36 + pcmLength, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(pcmLength, 40);
const proxyRequests = [];
const qqJsonpRequests = [];
const server = createServer(async (request, response) => {
  const requestUrl = new URL(request.url, 'http://localhost');
  const path = requestUrl.pathname;
  if (path === '/' || path === '/index.html') {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(html);
  } else if (path === '/cors-proxy') {
    proxyRequests.push({ target: requestUrl.searchParams.get('url'), method: request.method });
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.end(JSON.stringify({ ok: true }));
  } else if (path === '/test-audio.wav') {
    const range = request.headers.range?.match(/bytes=(\d+)-(\d*)/);
    response.setHeader('Content-Type', 'audio/wav');
    response.setHeader('Accept-Ranges', 'bytes');
    if (range) {
      const start = Number(range[1]), end = range[2] ? Number(range[2]) : wav.length - 1;
      response.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${wav.length}`, 'Content-Length': end - start + 1 });
      response.end(wav.subarray(start, end + 1));
    } else {
      response.setHeader('Content-Length', wav.length);
      response.end(wav);
    }
  } else {
    try {
      const file = resolve(root, `.${path}`);
      if (!file.startsWith(root + '\\') && !file.startsWith(root + '/')) throw new Error('Invalid path');
      const types = {
        '.css': 'text/css; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.png': 'image/png',
        '.gif': 'image/gif'
      };
      response.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
      response.end(await readFile(file));
    } catch {
      response.writeHead(404).end();
    }
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
});
const errors = [];
const mobileUserAgent = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const serviceSource = await readFile(resolve(root,
  'android/app/src/main/java/com/charlespikachu/musicsquare/MusicPlaybackService.java'), 'utf8');
const pluginSource = await readFile(resolve(root,
  'android/app/src/main/java/com/charlespikachu/musicsquare/MusicSquarePlugin.java'), 'utf8');
const manifestSource = await readFile(resolve(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
const ringtoneAccessSource = await readFile(resolve(root,
  'android/app/src/main/java/com/charlespikachu/musicsquare/RingtoneUriAccess.java'), 'utf8');
const refinementStyles = await readFile(resolve(root, 'css/app-refinements.css'), 'utf8');
const cryptoRuntime = await readFile(resolve(root, 'vendor/crypto-js.js'), 'utf8');
const vendorBundleScript = await readFile(resolve(root, 'scripts/bundle-musicfree-vendor.mjs'), 'utf8');
const pagesBuildScript = await readFile(resolve(root, 'scripts/build-pages.mjs'), 'utf8');
const musicFreeWorkerSource = await readFile(resolve(root, 'musicfree-worker.js'), 'utf8');

async function setupTrack(page) {
  await page.evaluate(async () => {
    const t = window.__playerTest;
    t.state.currentTrack = { uid: 'regression', title: '播放定位测试', artist: '测试歌手', source: 'local' };
    t.state.lyricLines = t.parseLRC(Array.from({ length: 30 }, (_, i) =>
      `[${String(Math.floor(i * 4 / 60)).padStart(2, '0')}:${String(i * 4 % 60).padStart(2, '0')}.00]第${i + 1}句歌词 测试字号与播放定位`).join('\n'));
    t.dom.trackTitle.textContent = t.state.currentTrack.title;
    t.dom.trackArtist.textContent = t.state.currentTrack.artist;
    t.renderLyrics();
    t.setPlayerStage(true);
    await new Promise((done, reject) => {
      t.dom.audio.addEventListener('loadedmetadata', done, { once: true });
      t.dom.audio.addEventListener('error', reject, { once: true });
      t.dom.audio.src = '/test-audio.wav';
      t.dom.audio.load();
    });
    t.dom.audio.currentTime = 48;
    await t.dom.audio.play();
  });
  await page.waitForTimeout(700);
}

async function touch(page, x1, y1, x2 = x1, y2 = y1) {
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: y1 }] });
  await new Promise(done => setTimeout(done, 16));
  for (let step = 1; step <= (x1 === x2 && y1 === y2 ? 0 : 6); step++) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
      x: x1 + (x2 - x1) * step / 6, y: y1 + (y2 - y1) * step / 6
    }] });
    await new Promise(done => setTimeout(done, 16));
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}

try {
  assert.match(serviceSource, /DefaultMediaNotificationProvider/,
    'Android playback is registered as a foreground media service');
  assert.match(serviceSource, /setMediaNotificationProvider/);
  assert.match(serviceSource, /setShowNotificationForIdlePlayer/);
  assert.match(serviceSource, /R\.drawable\.ic_stat_music/);
  assert.match(serviceSource, /START_STICKY/);
  assert.match(serviceSource, /setSessionActivity/);
  assert.match(serviceSource, /lyricUnplayedColor/);
  assert.match(serviceSource, /lyricPlayedColor/);
  assert.match(serviceSource, /normalizeOverlayLyricUnplayedColor/);
  assert.match(serviceSource, /normalizeOverlayLyricPlayedColor/);
  assert.match(serviceSource, /ACTION_QUEUE/);
  assert.match(serviceSource, /setMediaSources/);
  assert.match(serviceSource, /addMediaSources/,
    'Later queue chunks are appended without replacing the active native queue');
  assert.doesNotMatch(serviceSource, /Math\.min\(rows\.length\(\),\s*200\)/,
    'Native playback queue no longer truncates at 200 tracks');
  assert.match(serviceSource, /currentTrackUid\.equals\(tracks\.get\(trackIndex\)\.uid\)/,
    'Queue refreshes preserve the native current track instead of a stale UI index');
  assert.match(pluginSource, /setPlaybackQueue/);
  assert.ok(appScriptPaths.length >= 8, 'Application logic is linked through focused scripts');
  assert.match(html, /<link rel="stylesheet" href="\.\/css\//,
    'Page styles are linked from dedicated stylesheet files');
  assert.match(refinementStyles, /@keyframes active-lyric-bounce/);
  assert.match(refinementStyles, /animation: active-lyric-bounce/);
  assert.match(cryptoRuntime, /CryptoJS/,
    'CryptoJS is published as a static vendor runtime for web and GitHub Pages');
  assert.match(vendorBundleScript, /copyFile\(\s*cryptoSource\s*,\s*cryptoOutput\s*\)/,
    'The MusicFree vendor build copies CryptoJS beside the shared modules');
  assert.match(pagesBuildScript, /node_modules\/crypto-js\/crypto-js\.js/);
  assert.match(pagesBuildScript, /vendor\/crypto-js\.js/,
    'The GitHub Pages build emits CryptoJS under the app vendor directory');
  assert.match(musicFreeWorkerSource, /\.\/vendor\/crypto-js\.js/);
  assert.match(
    appSource,
    /const batchSize=publishedFirstBatch\?24:6;/,
    'Background queue prefetch starts small and expands after the immediate queue is usable'
  );
  assert.match(appSource, /const PLAYBACK_RESOLUTION_CACHE_LIMIT=160;/,
    'Resolved playback URLs are cached in memory for fast repeats');
  assert.match(appSource,
    /ensureTrackDetails\(track,false,\{fastPlayback:true,skipLyrics:true\}\)/,
    'Track playback starts with the fast no-lyrics resolver');
  assert.match(appSource, /upgradeTrackDetailsInBackground/,
    'Full quality details and lyrics are upgraded after playback starts');
  assert.match(appSource, /请检查网络连接或音源状态/,
    'MusicFree failures expose actionable network and source-state diagnostics');
  assert.doesNotMatch(appSource, /\.slice\(0,\s*40\)/,
    'The web queue no longer truncates the active playlist');
  assert.match(pluginSource, /getAudioInfo/);
  assert.match(pluginSource, /deleteLocalAudio/);
  assert.match(pluginSource, /deleteRingtoneCopy/);
  assert.match(pluginSource, /ClippingConfiguration/);
  assert.match(pluginSource, /media3-transformer|Transformer/, 'Ringtone clips use Media3 Transformer');
  assert.match(pluginSource, /readPositionMs\(call, "startMs"\)/,
    'Ringtone start accepts JavaScript numeric values without requiring a Java Long');
  assert.match(pluginSource, /readPositionMs\(call, "endMs"\)/,
    'Ringtone end accepts JavaScript numeric values without requiring a Java Long');
  assert.match(pluginSource, /readPositionMs\(call, "lyricStartMs"\)/,
    'Native lyric timing accepts JavaScript numeric milliseconds');
  assert.match(pluginSource, /readPositionMs\(call, "lyricEndMs"\)/,
    'Native lyric end timing accepts JavaScript numeric milliseconds');
  assert.match(pluginSource, /MediaStore\.MediaColumns\.IS_PENDING/,
    'Generated ringtones stay hidden from the picker until the content URI is fully written');
  assert.match(pluginSource, /getContentUri\(MediaStore\.VOLUME_EXTERNAL_PRIMARY\)/,
    'Ringtones are published on the concrete primary volume, retaining its returned content URI');
  assert.doesNotMatch(pluginSource, /\.put\(MediaStore\.Audio\.Media\.(?:TITLE|IS_RINGTONE|IS_MUSIC),/,
    'Ringtone export never writes read-only scanned audio metadata');
  assert.doesNotMatch(pluginSource, /updated <= 0 \|\| !isMediaStoreItemPublished|系统未能登记来电铃声/,
    'A readable, published clip is not rejected because an OEM reports a zero-row metadata update');
  assert.match(pluginSource, /verifyReadableRingtone\(resolver, destinationUri\)/,
    'The generated content URI is opened and validated before applying it');
  assert.match(pluginSource, /RingtoneManager\.getActualDefaultRingtoneUri/,
    'The system default is read back to verify the ringtone was applied');
  assert.match(pluginSource, /Settings\.System\.putString/,
    'OEMs that ignore RingtoneManager receive a Settings.System fallback');
  assert.match(pluginSource, /ACTION_RINGTONE_PICKER/,
    'The generated URI is offered in the native ringtone picker as the final fallback');
  assert.match(pluginSource, /if \(applied\)[\s\S]{0,650}deleteRingtoneUri/,
    'An existing generated ringtone is removed only after the replacement is verified');
  assert.match(pluginSource, /player\.setDataSource\(getContext\(\), Settings\.System\.DEFAULT_RINGTONE_URI\)/,
    'Verification prepares the system default/cache route, without playing a preview');
  assert.match(pluginSource, /intent\.setClipData\(ClipData\.newRawUri/,
    'The system picker receives an actual read grant for the exported URI');
  assert.match(pluginSource, /RingtoneUriAccess\.rememberAndGrant\(getContext\(\), destinationUri\)/,
    'Published copies receive system telephony and contacts read grants before application');
  assert.match(ringtoneAccessSource, /resolveContentProvider\(authority, 0\)/,
    'OEM contacts and media providers are discovered by authority rather than vendor package guesses');
  assert.match(ringtoneAccessSource, /FLAG_SYSTEM \| ApplicationInfo\.FLAG_UPDATED_SYSTEM_APP/,
    'Only installed system components are eligible for automatic ringtone grants');
  assert.match(ringtoneAccessSource, /grantUriPermission\(name, readable, Intent\.FLAG_GRANT_READ_URI_PERMISSION\)/,
    'A grant covers one clip and read access only');
  assert.match(manifestSource, /RingtoneAccessReceiver[\s\S]*BOOT_COMPLETED[\s\S]*MY_PACKAGE_REPLACED/,
    'Clip permissions can be restored after reboot and app upgrades');
  assert.doesNotMatch(manifestSource, /android\.permission\.(?:READ_CONTACTS|WRITE_CONTACTS|QUERY_ALL_PACKAGES)/,
    'Ringtone compatibility does not require the address book or all installed packages');
  assert.doesNotMatch(pluginSource, /call\.getLong\("startMs"/,
    'Ringtone range must not silently fall back to the full song');
  assert.doesNotMatch(pluginSource, /call\.getLong\("lyricStartMs"/,
    'Native floating lyrics do not fall back to zero from ordinary JavaScript numbers');
  assert.doesNotMatch(pluginSource, /call\.getLong\("lyricEndMs"/,
    'Native floating lyric end times use the same tolerant number parser');
  assert.doesNotMatch(serviceSource, /ACTION_TIMER|playbackTimerTask|playbackTimerEndsAt/,
    'Playback timers are removed from the native service');
  assert.doesNotMatch(pluginSource, /setPlaybackTimer|ACTION_TIMER/,
    'Playback timers are removed from the native bridge');
  assert.doesNotMatch(serviceSource, /colorAt\(/,
    'Native overlay lyrics do not cycle through multiple gradient colors');
  assert.match(serviceSource, /Choreographer\.FrameCallback/);
  assert.match(serviceSource, /overlayFramePositionMs\(frameTimeNanos\)/);
  assert.match(serviceSource, /OverlayLyricClock overlayFrameClock/);
  assert.match(serviceSource, /onPositionDiscontinuity\(/);
  assert.match(serviceSource, /STATE_TICK_MS = 100/,
    'Visible native playback refreshes its audio clock every 100ms');
  assert.match(serviceSource, /transitionShader/);
  assert.doesNotMatch(serviceSource, /new Paint\(paint\)/,
    'Native overlay lyric drawing reuses paint objects instead of allocating per frame');
  assert.doesNotMatch(manifestSource, /android:process\s*=/,
    'Playback and floating lyrics share one service process');
  assert.match(manifestSource, /foregroundServiceType="mediaPlayback"/);
  assert.match(pluginSource, /putExtra\("lyricUnplayedColor"/);
  assert.match(pluginSource, /putExtra\("lyricPlayedColor"/);
  console.log('PASS foreground media service, single-process overlay, and two-state lyric bridge');

  const context = await browser.newContext({
    viewport: { width: 485, height: 590 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
    userAgent: mobileUserAgent
  });
  const page = await context.newPage();
  page.on('pageerror', error => { errors.push(error.message); console.error('Browser error:', error.message); });
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(20000);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__playerTest?.dom.volumeSlider && document.body.dataset.materialStyle);
  const defaultQuality = await page.evaluate(() => {
    const track = {};
    setTrackQualityOptions(track, [
      { url: 'https://media.example.invalid/128.mp3', label: '128K', tag: '128k' },
      { url: 'https://media.example.invalid/lossless.flac', label: '无损', tag: 'lossless' },
      { url: 'https://media.example.invalid/320.mp3', label: '320K', tag: '320k' }
    ]);
    return {
      url: track.audioUrl,
      labels: track.qualityOptions.map(option => option.label)
    };
  });
  assert.equal(defaultQuality.url, 'https://media.example.invalid/lossless.flac');
  assert.deepEqual(defaultQuality.labels, ['无损', '320K', '128K']);
  const qualityDownload = await page.evaluate(async () => {
    const t = window.__playerTest;
    const track = {
      uid: 'quality-download-regression',
      source: 'musicfree',
      title: '音质选择测试',
      artist: '测试歌手',
      detailsLoaded: true,
      lrc: '[00:00]test',
      lrcUrl: null,
      audioUrl: 'https://media.example.invalid/128.mp3',
      quality: '128k',
      qualityLabel: '128K',
      qualityOptions: [
        { url: 'https://media.example.invalid/128.mp3', label: '128K', tag: '128k' },
        { url: 'https://media.example.invalid/320.mp3', label: '320K', tag: '320k' },
        { url: 'https://media.example.invalid/lossless.flac', label: '无损', tag: 'lossless' }
      ]
    };
    const originalDownload = downloadTrack;
    const calls = [];
    downloadTrack = async selected => {
      calls.push({
        url: selected.audioUrl,
        quality: selected.quality,
        label: selected.qualityLabel
      });
      return true;
    };
    try {
      const opened = await t.openDownloadQualityPicker(track);
      const optionCount = document.querySelectorAll('[data-download-quality]').length;
      const modalShown = document.querySelector('#download-quality-modal').classList.contains('show');
      document.querySelector('[data-download-quality="1"]').click();
      await new Promise(done => setTimeout(done, 60));
      const modalClosed = !document.querySelector('#download-quality-modal').classList.contains('show');
      await t.openDownloadQualityPicker(track);
      document.querySelector('#download-quality-cancel').click();
      const cancelClosed = !document.querySelector('#download-quality-modal').classList.contains('show');
      await t.openDownloadQualityPicker(track);
      document.querySelector('#download-quality-modal').click();
      const backdropClosed = !document.querySelector('#download-quality-modal').classList.contains('show');
      await t.openDownloadQualityPicker(track);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const escapeClosed = !document.querySelector('#download-quality-modal').classList.contains('show');
      await t.addDownloadedTrack({ ...track, quality: '128k', qualityLabel: '128K' }, { name: '128.mp3' });
      await t.addDownloadedTrack({ ...track, quality: '128k', qualityLabel: '128K' }, { name: '128-again.mp3' });
      await t.addDownloadedTrack({ ...track, quality: '320k', qualityLabel: '320K' }, { name: '320.mp3' });
      const localPlaylist = t.state.playlists.find(item => item.name === '本地歌曲');
      const saved = localPlaylist.tracks.filter(item => item.downloadSourceUid === track.uid);
      localPlaylist.tracks = localPlaylist.tracks.filter(item => item.downloadSourceUid !== track.uid);
      return {
        opened,
        optionCount,
        modalShown,
        modalClosed,
        cancelClosed,
        backdropClosed,
        escapeClosed,
        calls,
        savedCount: saved.length,
        savedQualities: saved.map(item => item.downloadQuality).sort(),
        downloadedTimestamps: saved.map(item => Number(item.downloadedAt)),
        playlistTimestamps: saved.map(item => Number(item.playlistAddedAt))
      };
    } finally {
      downloadTrack = originalDownload;
    }
  });
  assert.equal(qualityDownload.opened, true);
  assert.equal(qualityDownload.optionCount, 3);
  assert.equal(qualityDownload.modalShown, true);
  assert.equal(qualityDownload.modalClosed, true);
  assert.equal(qualityDownload.cancelClosed, true);
  assert.equal(qualityDownload.backdropClosed, true);
  assert.equal(qualityDownload.escapeClosed, true);
  assert.deepEqual(qualityDownload.calls, [{
    url: 'https://media.example.invalid/320.mp3',
    quality: '320k',
    label: '320K'
  }]);
  assert.equal(qualityDownload.savedCount, 2,
    'Repeated downloads of one quality are deduplicated while another quality is kept separately');
  assert.deepEqual(qualityDownload.savedQualities, ['128k', '320k']);
  assert.ok(qualityDownload.downloadedTimestamps.every(value => value > 0),
    'Downloaded local songs retain their download time for playlist sorting');
  assert.ok(qualityDownload.playlistTimestamps.every(value => value > 0),
    'Downloaded local songs retain the time they entered the local playlist');
  const seed = {
    hue: 151, gradientColors: ['#f4dfed', '#d7f0e5', '#dce9f5'], lyricsFontSize: 24,
    unplayedLyricColor: '#ff8844', playedLyricColor: '#44aaff',
    systemFont: false, waveformBroken: true, colorFlows: { home: true, player: false },
    rainEffect: true, rainDensity: 'dense',
    backgroundModes: { home: 'gradient', player: 'image' }, materialStyle: 'liquid',
    volume: .37, playMode: 'shuffle', enabledSources: { netease: false, qq: true, kuwo: false, joox: true }
  };
  await page.evaluate(seed => {
    Object.assign(window.__playerTest.appSettings, seed);
    localStorage.setItem('musicsquare-app-settings-v1', JSON.stringify(seed));
  }, seed);
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.materialStyle);
  const mobileBulkToolbar = await page.evaluate(async () => {
    document.querySelector('.layout')?.classList.add('show-library');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const toolbar = document.getElementById('bulk-selection-toolbar');
    toolbar.hidden = false;
    ['selection-toggle-btn', 'selection-all-btn', 'selection-favorite-btn', 'selection-add-btn']
      .forEach(id => { document.getElementById(id).hidden = false; });
    document.getElementById('selection-remove-btn').hidden = true;
    const count = document.getElementById('selection-count');
    count.hidden = false;
    count.textContent = '已选 0';
    const style = getComputedStyle(toolbar);
    const buttons = ['selection-toggle-btn', 'selection-all-btn', 'selection-favorite-btn', 'selection-add-btn']
      .map(id => document.getElementById(id));
    const buttonRects = buttons.map(button => button.getBoundingClientRect());
    const result = {
      flexWrap: style.flexWrap,
      overflow: style.overflow,
      buttonsFit: buttons.every(button =>
        button.scrollWidth <= button.clientWidth + 1 &&
        button.scrollHeight <= button.clientHeight + 1),
      buttonSizes: buttons.map(button => ({
        id: button.id,
        scrollWidth: button.scrollWidth,
        clientWidth: button.clientWidth,
        scrollHeight: button.scrollHeight,
        clientHeight: button.clientHeight
      })),
      buttonHeights: buttonRects.map(rect => rect.height),
      controlsInsideToolbar: Boolean(toolbar.querySelector('.playlist-list-controls')),
      toolbarInSidebar: document.getElementById('library-command-center')?.contains(toolbar)
    };
    toolbar.hidden = true;
    return result;
  });
  assert.equal(mobileBulkToolbar.flexWrap, 'wrap');
  assert.equal(mobileBulkToolbar.overflow, 'visible');
  assert.equal(mobileBulkToolbar.buttonsFit, true,
    `Mobile bulk-selection labels are not clipped by their buttons (${JSON.stringify(mobileBulkToolbar.buttonSizes)})`);
  assert.ok(mobileBulkToolbar.buttonHeights.every(height => height >= 36),
    `Mobile bulk-selection buttons keep a 36px target (${mobileBulkToolbar.buttonHeights.join(', ')})`);
  assert.equal(mobileBulkToolbar.controlsInsideToolbar, false,
    'Playlist list controls no longer crowd the bulk-selection toolbar');
  assert.equal(mobileBulkToolbar.toolbarInSidebar, true,
    'Bulk selection lives in the library sidebar');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const activeLyricMotion = await page.evaluate(() => {
    document.body.dataset.view = 'player';
    const line = document.createElement('div');
    line.className = 'lyrics-line active';
    const text = document.createElement('span');
    text.className = 'lyric-text';
    const glyph = document.createElement('span');
    glyph.className = 'lyric-char is-current';
    glyph.textContent = '播';
    text.appendChild(glyph);
    line.appendChild(text);
    document.getElementById('lyrics-lines').appendChild(line);
    const style = getComputedStyle(glyph);
    const result = {
      name: style.animationName,
      duration: style.animationDuration,
      iterationCount: style.animationIterationCount,
      display: style.display
    };
    line.remove();
    document.body.dataset.view = 'home';
    return result;
  });
  assert.equal(activeLyricMotion.name, 'active-lyric-bounce');
  assert.equal(activeLyricMotion.duration, '0.52s');
  assert.equal(activeLyricMotion.iterationCount, 'infinite');
  assert.equal(activeLyricMotion.display, 'inline-block');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const restored = await page.evaluate(() => {
    const t = window.__playerTest;
    return { ...t.appSettings, actualFont: t.dom.lyricsFontSlider.value, actualMode: t.state.playMode };
  });
  for (const [key, value] of Object.entries(seed)) {
    if (key === 'gradientColors') continue;
    assert.deepEqual(restored[key], value, `Restore ${key}`);
  }
  assert.deepEqual(restored.gradientColors.slice(0, seed.gradientColors.length), seed.gradientColors,
    'Restore the saved active gradient colors');
  assert.equal(restored.gradientColors.length, 7,
    'Keep seven editable gradient slots while only the saved count is active');
  assert.equal(restored.gradientColorCount, seed.gradientColors.length);
  assert.equal(restored.actualFont, '24');
  assert.equal(restored.actualMode, 'shuffle');
  const whiteLyricSeed = {
    ...seed,
    unplayedLyricColor: '#ffffff',
    playedLyricColor: '#ffffff',
    playedLyricColorCustomized: true
  };
  const normalizedWhiteLyrics = await page.evaluate(seed => {
    const playerTest = window.__playerTest;
    const settings = playerTest.appSettings;
    Object.assign(settings, seed);
    playerTest.applyLyricColors(false);
    const rootStyle = getComputedStyle(document.documentElement);
    return {
      unplayedSetting: settings.unplayedLyricColor,
      playedSetting: settings.playedLyricColor,
      customized: settings.playedLyricColorCustomized,
      unplayedCss: rootStyle.getPropertyValue('--lyric-unplayed-color').trim(),
      playedCss: rootStyle.getPropertyValue('--lyric-played-color').trim()
    };
  }, whiteLyricSeed);
  assert.deepEqual(normalizedWhiteLyrics, {
    unplayedSetting: '#9d98a0',
    playedSetting: '#17151a',
    customized: false,
    unplayedCss: '#9d98a0',
    playedCss: '#17151a'
  }, 'Legacy white lyric settings migrate to the gray/black two-state palette');
  await page.evaluate(seed => {
    Object.assign(window.__playerTest.appSettings, seed);
    window.__playerTest.applyLyricColors(false);
  }, seed);
  const shiftedLyrics = await page.evaluate(() => window.__playerTest.parseLRC(
    '[offset:1500]\n[00:10.00]偏移校准\n[00:20.00]下一句'
  ).map(line => line.time));
  assert.deepEqual(shiftedLyrics, [8.5, 18.5],
    'LRC offset metadata is applied to keep lyric timestamps aligned with audio');
  assert.equal(await page.locator('#unplayed-lyric-color').inputValue(), '#ff8844');
  assert.equal(await page.locator('#played-lyric-color').inputValue(), '#44aaff');
  assert.match(await page.locator('#lyrics-empty').textContent(), /暂未获取到歌词/);
  assert.match(await page.locator('#floating-lyrics-status').textContent(), /未获取到歌词/);
  assert.equal(await page.locator('body').getAttribute('data-rain-effect'), 'true');
  assert.equal(await page.locator('#setting-rain-effect').isChecked(), true);
  assert.equal(await page.locator('[data-material-style="neumorphic"]').count(), 0, 'Neumorphic option removed');
  assert.equal(await page.locator('.material-style-button').count(), 2, 'Only light material systems remain');
  const legacySeed = { ...seed, materialStyle: 'neumorphic' };
  await page.evaluate(seed => {
    localStorage.setItem('musicsquare-app-settings-v1', JSON.stringify(seed));
    window.__playerTest.appSettings.materialStyle = 'neumorphic';
  }, legacySeed);
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.materialStyle === 'glass');
  assert.equal(await page.evaluate(() => window.__playerTest.appSettings.materialStyle), 'glass',
    'Legacy neumorphic settings migrate to frosted glass');
  await page.waitForFunction(() => document.querySelectorAll('.rain-drop').length === 432 &&
    [...document.querySelectorAll('.rain-drop img')].every(image => image.complete && image.naturalWidth > 0));
  const rainEffect = await page.evaluate(() => {
    const drops = [...document.querySelectorAll('.rain-drop')];
    const first = drops[0];
    const number = property => Number.parseFloat(first.style.getPropertyValue(property));
    const layer = first.closest('.panel-rain');
    const panel = layer?.parentElement;
    const content = panel ? [...panel.children].find(child => child !== layer) : null;
    return {
      count: drops.length,
      states: drops.map(drop => [...drop.children].map(image => image.getAttribute('src'))),
      sizes: drops.map(drop => Number.parseFloat(drop.style.getPropertyValue('--size'))),
      widths: drops.map(drop => Number.parseFloat(drop.style.getPropertyValue('--drop-width'))),
      sourceWidths: drops.map(drop => Number.parseFloat(drop.style.getPropertyValue('--source-width'))),
      widthFactors: drops.map(drop => Number(drop.dataset.rainWidthFactor)),
      x: drops.map(drop => Number.parseFloat(drop.style.getPropertyValue('--x'))),
      blur: drops.map(drop => Number.parseFloat(drop.style.getPropertyValue('--blur'))),
      durations: drops.map(drop => Number.parseFloat(drop.style.getPropertyValue('--duration'))),
      delays: drops.map(drop => Number.parseFloat(drop.style.getPropertyValue('--delay'))),
      easings: drops.map(drop => drop.style.getPropertyValue('--fall-ease')),
      lanes: drops.map(drop => Number(drop.dataset.rainLane)),
      slots: drops.map(drop => Number(drop.dataset.rainSlot)),
      phases: drops.map(drop => Number(drop.dataset.rainPhase)),
      rectangles: drops.map(drop => {
        const rect = drop.getBoundingClientRect();
        return {
          layer: drop.dataset.rainLayer,
          left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom
        };
      }),
      firstVars: {
        x: number('--x'), size: number('--size'), blur: number('--blur'),
        duration: number('--duration'), delay: number('--delay')
      },
      animations: [...first.children].map(image => getComputedStyle(image).animationName.split(',').map(name => name.trim())),
      imageFit: getComputedStyle(first.querySelector('img')).objectFit,
      dropContain: getComputedStyle(first).contain,
      imageRatios: drops.map(drop => {
        const image = drop.querySelector('img');
        const style = getComputedStyle(image);
        return Number.parseFloat(style.width) / Number.parseFloat(style.height);
      }),
      layerDisplay: getComputedStyle(layer).display,
      layerPointerEvents: getComputedStyle(layer).pointerEvents,
      layerZ: Number(getComputedStyle(layer).zIndex),
      contentZ: content ? Number(getComputedStyle(content).zIndex) : -1,
      visibleDrops: drops.filter(drop => [...drop.children].some(image => Number.parseFloat(getComputedStyle(image).opacity) > .05)).length,
      frameCounts: drops.reduce((counts, drop) => {
        const frame = drop.dataset.rainFrame;
        counts[frame] = (counts[frame] || 0) + 1;
        return counts;
      }, {})
    };
  });
  assert.equal(rainEffect.count, 432);
  assert.ok(rainEffect.states.every(states => states.length === 1 && /^drop[1-6]\.png$/.test(states[0])));
  assert.ok(rainEffect.sizes.every(value => value >= 8 && value <= 62));
  assert.ok(Math.max(...rainEffect.widths) > Math.min(...rainEffect.widths) * 1.8, 'Rain widths vary independently');
  assert.ok(rainEffect.widths.every(value => value <= 16.55),
    'Rain images are wide enough to remain visible while retaining their source artwork');
  const rainWidthErrors = rainEffect.widths.map((value, index) =>
    value / rainEffect.sourceWidths[index] - rainEffect.widthFactors[index] * .62);
  // Source width and factor are rounded independently in CSS/data attributes.
  assert.ok(rainWidthErrors.every(error => Math.abs(error) < .0022),
    `Every complete rain image keeps its independent width factor: ${JSON.stringify(rainWidthErrors
      .map((error, index) => ({ index, error, width: rainEffect.widths[index],
        sourceWidth: rainEffect.sourceWidths[index], factor: rainEffect.widthFactors[index] }))
      .filter(item => Math.abs(item.error) >= .002).slice(0, 8))}`);
  assert.ok(rainEffect.x.every(value => value >= 0 && value <= 100));
  assert.ok(rainEffect.blur.every(value => value >= 0 && value <= 3));
  assert.ok(rainEffect.durations.every(value => value >= 19 && value <= 36));
  assert.ok(Math.max(...rainEffect.durations) - Math.min(...rainEffect.durations) > 8, 'Rain speeds are clearly varied');
  assert.deepEqual([...new Set(rainEffect.easings)], ['linear'], 'Rain fall uses a stable continuous motion curve');
  assert.ok(rainEffect.delays.every((value, index) => value <= 0 && value >= -rainEffect.durations[index]));
  assert.equal(new Set(rainEffect.lanes).size, 36, 'Rain uses thirty-six collision-safe lanes');
  assert.ok([...new Set(rainEffect.lanes)].every(lane => {
    const count = rainEffect.lanes.filter(value => value === lane).length;
    return count === 12;
  }));
  for (const lane of new Set(rainEffect.lanes)) {
    const phases = rainEffect.phases.filter((_, index) => rainEffect.lanes[index] === lane).sort((a, b) => a - b);
    const phaseStep = 1 / phases.length;
    phases.forEach((phase, index) => {
      const next = index === phases.length - 1 ? phases[0] + 1 : phases[index + 1];
      assert.ok(next - phase >= phaseStep - .002, `Lane ${lane} phases keep clear vertical spacing`);
    });
  }
  assert.ok(rainEffect.animations.every(animations =>
    animations.length === 1 && animations[0] === 'rain-frame-morph'
  ), 'Each drop animates one lightweight image instead of six stacked frames');
  assert.ok(rainEffect.visibleDrops > 380, `Expected a dense rain field, got ${rainEffect.visibleDrops} visible drops`);
  assert.equal(Object.keys(rainEffect.frameCounts).length, 6, 'All six source drop shapes remain represented');
  assert.equal(rainEffect.imageFit, 'fill', 'Rain compresses the complete source image without cropping');
  assert.ok(!rainEffect.dropContain.includes('paint'), 'Rain containers do not clip the scaled source image');
  assert.ok(rainEffect.imageRatios.every((ratio, index) =>
    Math.abs(ratio - (120 / 280) * .62 * rainEffect.widthFactors[index]) < .02),
  `Every rain frame keeps its full artwork while applying its independent width factor: ${JSON.stringify(rainEffect.imageRatios.slice(0, 12))}`);
  assert.equal(rainEffect.layerDisplay, 'block');
  assert.equal(rainEffect.layerPointerEvents, 'none');
  assert.ok(rainEffect.layerZ < rainEffect.contentZ, 'Rain stays below panel text content');
  await page.evaluate(() => {
    window.__playerTest.appSettings.materialStyle = 'liquid';
    document.body.dataset.materialStyle = 'liquid';
  });
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.rain-drop')).filter.includes('saturate(1.02)'));
  await page.waitForTimeout(80);
  const liquidRainStyle = await page.locator('.rain-drop').first().evaluate(el => ({
    opacity: Number.parseFloat(getComputedStyle(el).opacity),
    filter: getComputedStyle(el).filter
  }));
  await page.evaluate(() => {
    window.__playerTest.appSettings.materialStyle = 'glass';
    document.body.dataset.materialStyle = 'glass';
  });
  await page.waitForFunction(() => document.body.dataset.materialStyle === 'glass' &&
    getComputedStyle(document.querySelector('.rain-drop')).filter.includes('saturate(1.35)'));
  await page.waitForTimeout(80);
  const glassRainStyle = await page.locator('.rain-drop').first().evaluate(el => ({
    opacity: Number.parseFloat(getComputedStyle(el).opacity),
    filter: getComputedStyle(el).filter
  }));
  assert.ok(liquidRainStyle.opacity < glassRainStyle.opacity,
    `Liquid glass rain is more transparent: ${JSON.stringify({ liquid: liquidRainStyle, glass: glassRainStyle })}`);
  assert.ok(liquidRainStyle.opacity >= .2,
    `Liquid glass rain remains visible instead of disappearing: ${liquidRainStyle.opacity}`);
  assert.match(glassRainStyle.filter, /saturate\(1\.35\)/,
    `Frosted glass keeps rain detail crisp: ${JSON.stringify({ liquid: liquidRainStyle, glass: glassRainStyle })}`);
  assert.match(liquidRainStyle.filter, /saturate\(1\.02\)/,
    'Liquid glass rain keeps a crisp, visible highlight');
  await page.evaluate(() => { document.body.dataset.materialStyle = 'liquid'; });
  await page.locator('#setting-rain-effect').evaluate(el => {
    el.checked = false;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForFunction(() => document.body.dataset.rainEffect === 'false' &&
    getComputedStyle(document.querySelector('.panel-rain')).display === 'none');
  await page.locator('#setting-rain-effect').evaluate(el => {
    el.checked = true;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForFunction(() => document.body.dataset.rainEffect === 'true' &&
    getComputedStyle(document.querySelector('.panel-rain')).display !== 'none');
  await page.locator('#rain-density-select').evaluate(el => {
    el.value = 'light';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForFunction(() => document.querySelectorAll('.rain-drop').length === 216);
  assert.equal(await page.evaluate(() => window.__playerTest.appSettings.rainDensity), 'light');
  assert.equal(await page.locator('body').getAttribute('data-rain-density'), 'light');
  assert.equal(await page.locator('#rain-density-select').inputValue(), 'light');
  const lightRainDurations = await page.locator('.rain-drop').evaluateAll(els =>
    els.map(el => Number.parseFloat(getComputedStyle(el).getPropertyValue('--duration')))
  );
  const lightRainScale = await page.locator('.rain-drop').first()
    .getAttribute('data-rain-duration-scale');
  assert.equal(lightRainScale, '1.55', 'Light rain uses the slower duration scale');
  assert.ok(Math.min(...lightRainDurations) >= 29.4,
    `Light rain falls more slowly: ${Math.min(...lightRainDurations)}s`);
  await page.locator('#rain-density-select').evaluate(el => {
    el.value = 'dense';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForFunction(() => document.querySelectorAll('.rain-drop').length === 432);
  assert.equal(await page.evaluate(() => window.__playerTest.appSettings.rainDensity), 'dense');
  const denseRainDurations = await page.locator('.rain-drop').evaluateAll(els =>
    els.map(el => Number.parseFloat(getComputedStyle(el).getPropertyValue('--duration')))
  );
  assert.ok(Math.max(...denseRainDurations) <= 36.1,
    `Dense rain keeps the original speed: ${Math.max(...denseRainDurations)}s`);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const gradientBackground = await page.evaluate(() => {
    const style = getComputedStyle(document.body, '::before');
    const keyframes = [...document.styleSheets]
      .flatMap(sheet => {
        try { return [...sheet.cssRules]; } catch { return []; }
      })
      .find(rule => rule.type === CSSRule.KEYFRAMES_RULE && rule.name === 'preserve-color-flow');
    return {
      size: style.backgroundSize,
      repeat: style.backgroundRepeat,
      timing: style.animationTimingFunction,
      animation: style.animationName,
      finalPosition: keyframes?.cssRules?.[keyframes.cssRules.length - 1]?.style?.backgroundPosition || ''
    };
  });
  assert.match(gradientBackground.size, /200%/);
  assert.equal(gradientBackground.repeat, 'no-repeat',
    'Animated background gradient is not tiled into vertical color seams');
  assert.equal(gradientBackground.timing, 'linear');
  assert.equal(gradientBackground.animation, 'preserve-color-flow');
  assert.match(gradientBackground.finalPosition, /100% 100%/,
    'Background animation travels diagonally through one seamless color cycle');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  console.log('PASS settings restore without default overwrite');
  console.log('PASS dense/light rain density and seamless three-color background animation');

  assert.equal(await page.locator('#playlist-select').count(), 0, 'Duplicate playlist select removed');
  await page.evaluate(() => {
    const t = window.__playerTest;
    const track = { uid: 'playlist-test-track', title: '收藏测试', artist: '回归测试', source: 'local' };
    t.state.favorites = [track];
    t.state.playlists = [{ id: 'playlist-test', name: '待改名歌单', tracks: [track] }];
    t.state.selectedPlaylistId = 'playlist-test';
    t.selectLibrary('playlist', 'playlist-test');
  });
  await page.locator('#library-toggle-btn').click();
  await page.screenshot({ path: resolve(output, 'library-playlist-tree.png') });
  const playlistPanelStyle = await page.locator('.playlist-panel').evaluate(el => ({
    overflow: getComputedStyle(el).overflow,
    isolation: getComputedStyle(el).isolation
  }));
  assert.equal(playlistPanelStyle.overflow, 'hidden', 'Playlist layers stay clipped to the panel');
  assert.equal(playlistPanelStyle.isolation, 'isolate');
  assert.equal(await page.locator('.playlist-tree-row[data-playlist-id="__favorites__"]').textContent()
    .then(text => text.includes('我喜欢的')), true);
  assert.equal(await page.locator('.playlist-tree-item .playlist-tree-row').count(), 1);
  await page.locator('.playlist-rename-button').click();
  assert.equal(await page.locator('#playlist-modal-title').textContent(), '重命名歌单');
  await page.locator('#playlist-name-input').fill('已保存的新名称');
  await page.locator('#playlist-confirm-btn').click();
  const renamed = await page.evaluate(() => {
    const t = window.__playerTest;
    return {
      playlist: t.state.playlists[0],
      saved: JSON.parse(localStorage.getItem('pikachu-music-library-v1')).playlists[0]
    };
  });
  assert.equal(renamed.playlist.id, 'playlist-test');
  assert.equal(renamed.playlist.name, '已保存的新名称');
  assert.equal(renamed.playlist.tracks.length, 1);
  assert.equal(renamed.saved.name, '已保存的新名称');
  await page.locator('.playlist-tree-row[data-playlist-id="__favorites__"]').click();
  assert.equal(await page.locator('#playlist-header-select').inputValue(), '__favorites__');
  await page.locator('#playlist-header-select').selectOption('playlist-test');
  assert.equal(await page.locator('#playlist-header-select').inputValue(), 'playlist-test');
  const sidebarPlaylist = await page.evaluate(() => {
    const select = document.getElementById('playlist-header-select');
    const wrap = select.closest('.playlist-title-select-wrap');
    const chevron = wrap?.querySelector('.playlist-select-chevron');
    const center = document.getElementById('library-command-center');
    const toolbar = document.getElementById('playlist-command-toolbar');
    const selectRect = select.getBoundingClientRect();
    const chevronRect = chevron.getBoundingClientRect();
    return {
      toolbarVisible: !toolbar.hidden && toolbar.getBoundingClientRect().width > 0,
      toolbarInSidebar: center.contains(toolbar),
      buttonsInSidebar: ['add-current-btn', 'delete-playlist-btn', 'playlist-bulk-toggle']
        .every(id => center.contains(document.getElementById(id))),
      oldSelectRow: Boolean(document.getElementById('playlist-select-row')),
      activeRow: document.querySelector('.playlist-tree-row.active')?.dataset.playlistId || '',
      selectWidth: selectRect.width,
      chevronGap: chevronRect.x - selectRect.right,
      selectedLabel: select.options[select.selectedIndex]?.textContent || ''
    };
  });
  assert.equal(sidebarPlaylist.toolbarVisible, true,
    'Playlist commands follow the selected playlist in the sidebar');
  assert.equal(sidebarPlaylist.toolbarInSidebar, true);
  assert.equal(sidebarPlaylist.buttonsInSidebar, true,
    '+ / delete / playlist tools live beside multi-select in the sidebar');
  assert.equal(sidebarPlaylist.oldSelectRow, false);
  assert.equal(sidebarPlaylist.activeRow, 'playlist-test',
    'Selecting a playlist from the header keeps its tree button active');
  assert.equal(sidebarPlaylist.selectedLabel, '已保存的新名称');
  assert.ok(sidebarPlaylist.selectWidth < 220,
    `Header select fits the playlist name instead of stretching wide (${sidebarPlaylist.selectWidth}px)`);
  assert.ok(sidebarPlaylist.chevronGap >= 0 && sidebarPlaylist.chevronGap <= 8,
    `Header chevron sits beside the playlist name (${sidebarPlaylist.chevronGap}px)`);
  console.log('PASS single playlist picker, favorites tree entry, and persistent rename');

  const playlistSourceAndTime = await page.evaluate(async () => {
    const t = window.__playerTest;
    const online = {
      uid: 'source-online', source: 'qq', title: '来源匹配测试', artist: '测试歌手',
      playlistAddedAt: 1000
    };
    const localExisting = {
      uid: 'source-local-existing', source: 'local', title: '本地另一首', artist: '测试歌手',
      downloadedAt: 2000, playlistAddedAt: 900
    };
    const localCandidate = {
      uid: 'source-local-match', source: 'local', title: '来源匹配测试', artist: '测试歌手',
      nativeUri: 'content://music/source-local-match.mp3', downloadedAt: 5000, playlistAddedAt: 800
    };
    t.state.playlists = [
      { id: 'source-main', name: '统一来源测试', tracks: [online, localExisting] },
      { id: 'source-local-library', name: '本地库', tracks: [localCandidate] }
    ];
    t.state.favorites = [];
    t.state.selectedPlaylistId = 'source-main';
    t.state.playContext = { type: 'playlist', index: -1, playlistId: 'source-main' };
    t.selectLibrary('playlist', 'source-main');
    t.openPlaylistSourceModal();
    const optionLabels = [...document.querySelectorAll('#playlist-source-options strong')]
      .map(item => item.textContent);
    const localOptionDetail = [...document.querySelectorAll('#playlist-source-options .playlist-source-item')]
      .find(item => item.querySelector('strong')?.textContent === '本地歌曲')
      ?.querySelector('small')?.textContent || '';
    const modalShown = document.getElementById('playlist-source-modal').classList.contains('show');
    const directLocalMatch = await t.findTrackOnSource(online, 'local');
    await t.unifySelectedPlaylistSource('local');
    const switchedToLocal = t.state.playlists[0].tracks[0];
    t.closePlaylistSourceModal();

    const originalFind = findTrackOnSource;
    findTrackOnSource = async (track, source) => source === 'qq'
      ? {
          uid: 'source-online-replacement', source: 'qq', title: track.title, artist: track.artist,
          playlistAddedAt: 9999
        }
      : originalFind(track, source);
    const localOnly = {
      uid: 'source-local-only', source: 'local', title: '本地切在线', artist: '测试歌手',
      downloadedAt: 6000, playlistAddedAt: 1200
    };
    t.state.playlists[0].tracks = [localOnly];
    t.state.playContext = { type: 'playlist', index: 0, playlistId: 'source-main' };
    try {
      await t.unifySelectedPlaylistSource('qq');
    } finally {
      findTrackOnSource = originalFind;
    }
    const switchedToOnline = t.state.playlists[0].tracks[0];
    t.closePlaylistSourceModal();

    const timed = [
      { uid: 'time-old', source: 'qq', title: 'B', playlistAddedAt: 1000 },
      { uid: 'time-local-download', source: 'local', title: 'C', downloadedAt: 5000, playlistAddedAt: 100 },
      { uid: 'time-local-import', source: 'local', title: 'A', importedAt: 3000 },
      { uid: 'time-undated', source: 'qq', title: 'D' }
    ];
    t.state.playlistSort = 'added-desc';
    const newestFirst = t.sortPlaylistDisplayTracks(timed).map(track => track.uid);
    t.state.playlistSort = 'added-asc';
    const oldestFirst = t.sortPlaylistDisplayTracks(timed).map(track => track.uid);
    const persisted = t.serializeTrack(timed[1]);
    return {
      optionLabels,
      localOptionDetail,
      modalShown,
      directLocalMatch: directLocalMatch?.uid || '',
      switchedToLocal: {
        uid: switchedToLocal?.uid || '',
        source: switchedToLocal?.source || '',
        playlistAddedAt: switchedToLocal?.playlistAddedAt
      },
      switchedToOnline: {
        uid: switchedToOnline?.uid || '',
        source: switchedToOnline?.source || '',
        playlistAddedAt: switchedToOnline?.playlistAddedAt
      },
      newestFirst,
      oldestFirst,
      persisted: {
        downloadedAt: persisted.downloadedAt,
        playlistAddedAt: persisted.playlistAddedAt
      }
    };
  });
  assert.equal(playlistSourceAndTime.modalShown, true,
    'A playlist containing local songs opens the unified source picker');
  assert.ok(playlistSourceAndTime.optionLabels.includes('本地歌曲'));
  assert.match(playlistSourceAndTime.localOptionDetail, /\/2 首/,
    'Unified source counts include every playlist track');
  assert.equal(playlistSourceAndTime.directLocalMatch, 'source-local-match');
  assert.deepEqual(playlistSourceAndTime.switchedToLocal, {
    uid: 'source-local-match',
    source: 'local',
    playlistAddedAt: 1000
  }, 'Online songs switch to local without losing their playlist-entry position or time');
  assert.deepEqual(playlistSourceAndTime.switchedToOnline, {
    uid: 'source-online-replacement',
    source: 'qq',
    playlistAddedAt: 1200
  }, 'Local songs also switch back to an online source while preserving entry time');
  assert.deepEqual(playlistSourceAndTime.newestFirst, [
    'time-local-download', 'time-local-import', 'time-old', 'time-undated'
  ]);
  assert.deepEqual(playlistSourceAndTime.oldestFirst, [
    'time-old', 'time-local-import', 'time-local-download', 'time-undated'
  ]);
  assert.deepEqual(playlistSourceAndTime.persisted, {
    downloadedAt: 5000,
    playlistAddedAt: 100
  });
  assert.equal(await page.locator('#playlist-sort-select option[value="duration-desc"]').count(), 0);
  assert.equal(await page.locator('#playlist-sort-select option[value="added-desc"]').count(), 1);
  console.log('PASS unified local/online source switching and playlist-entry time sorting');

  const currentTrackReveal = await page.evaluate(() => {
    const t = window.__playerTest;
    const tracks = Array.from({ length: 25 }, (_, index) => ({
      uid: `reveal-${index}`,
      source: 'qq',
      title: `定位歌曲 ${index + 1}`,
      artist: '定位测试',
      playlistAddedAt: (index + 1) * 1000
    }));
    t.state.playlists = [{ id: 'reveal-list', name: '定位歌单', tracks }];
    t.state.favorites = [];
    t.state.selectedPlaylistId = 'reveal-list';
    t.state.playlistSort = 'added-desc';
    t.state.playContext = { type: 'playlist', index: 12, playlistId: 'reveal-list' };
    t.state.currentTrack = tracks[12];
    document.body.dataset.view = 'player';
    document.querySelector('.dock-nav-button[data-view="home"]').click();
    const row = document.querySelector('.track-item.playing');
    const style = row ? getComputedStyle(row) : null;
    return {
      view: document.body.dataset.view,
      selectedPlaylistId: t.state.selectedPlaylistId,
      page: t.state.libraryPage,
      pageLabel: document.getElementById('playlist-page-label').textContent,
      rowUid: row?.dataset.trackUid || '',
      currentMarker: row?.dataset.currentTrack || '',
      contextIndex: t.state.playContext.index,
      background: style?.backgroundColor || ''
    };
  });
  assert.equal(currentTrackReveal.view, 'home');
  assert.equal(currentTrackReveal.selectedPlaylistId, 'reveal-list');
  assert.equal(currentTrackReveal.page, 2);
  assert.equal(currentTrackReveal.pageLabel, '2 / 3');
  assert.equal(currentTrackReveal.rowUid, 'reveal-12');
  assert.equal(currentTrackReveal.currentMarker, 'true');
  assert.equal(currentTrackReveal.contextIndex, 12,
    'Returning home keeps the active playback queue position');
  assert.equal(currentTrackReveal.background, 'rgba(128, 128, 128, 0.14)');
  console.log('PASS home navigation reveals the current song, page, and muted gray row');
  await page.locator('#library-toggle-btn').click();

  await page.evaluate(() => {
    const t = window.__playerTest;
    t.state.favorites = [
      { uid: 'favorite-search-a', title: '晴天', artist: '测试歌手', source: 'local' },
      { uid: 'favorite-search-b', title: '夜曲', artist: '测试歌手', source: 'local' }
    ];
    t.selectLibrary('favorites');
  });
  assert.equal(await page.locator('#playlist-song-search-btn').isVisible(), false,
    'Favorites no longer expose the in-playlist search control');
  assert.equal(await page.locator('#playlist-song-search-input').isVisible(), false);
  assert.equal(await page.locator('.playlist-list .track-item').count(), 2);
  await page.evaluate(() => window.__playerTest.selectLibrary('results'));
  assert.equal(await page.locator('#playlist-song-search-btn').isVisible(), false,
    'Search results do not expose the in-playlist search control');
  await page.evaluate(() => {
    const t = window.__playerTest;
    t.state.playlists = [{
      id: 'search-playlist',
      name: '歌单搜索测试',
      tracks: [
        { uid: 'playlist-search-a', title: '晴天', artist: '测试歌手', source: 'local' },
        { uid: 'playlist-search-b', title: '夜曲', artist: '测试歌手', source: 'local' }
      ]
    }];
    t.state.selectedPlaylistId = 'search-playlist';
    t.selectLibrary('playlist', 'search-playlist');
  });
  assert.equal(await page.locator('#playlist-song-search-btn').isVisible(), true,
    'A concrete self-created playlist exposes the in-playlist search control');
  await page.locator('#playlist-song-search-btn').click();
  await page.locator('#playlist-song-search-input').fill('夜曲');
  assert.equal(await page.locator('#playlist-song-search-input').getAttribute('placeholder'), '搜索歌名');
  assert.equal(await page.locator('.playlist-list .track-item').count(), 1);
  assert.match(await page.locator('.playlist-list .track-item').textContent(), /夜曲/);
  await page.locator('#playlist-song-search-input').fill('');
  console.log('PASS playlist-only search control: visible for a concrete playlist, hidden for favorites and results');

  await page.evaluate(() => {
    if (!document.querySelector('.layout').classList.contains('show-library')) {
      document.getElementById('library-toggle-btn').click();
    }
  });
  await page.waitForFunction(() => document.querySelector('.layout').classList.contains('show-library'));
  await page.locator('#library-import-toggle').click();
  assert.equal(await page.locator('#library-import-actions').isVisible(), true,
    'Playlist import actions expand from the sidebar');
  await page.locator('#import-netease-btn').click();
  assert.equal(await page.locator('#playlist-import-modal').isVisible(), true);
  assert.equal(await page.locator('#playlist-import-title').textContent(), '导入网易云歌单');
  await page.screenshot({ path: resolve(output, 'playlist-import-dialog.png') });
  await page.locator('#playlist-import-input').fill('not-a-playlist-id');
  await page.locator('#playlist-import-confirm').click();
  assert.match(await page.locator('#playlist-import-status').textContent(), /没有识别到有效/);
  await page.locator('#playlist-import-cancel').click();
  await page.locator('#import-qq-btn').click();
  assert.equal(await page.locator('#playlist-import-title').textContent(), '导入QQ 音乐歌单');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#playlist-import-modal').isVisible(), false);
  console.log('PASS in-page playlist import dialog and invalid input feedback');

  await page.locator('#playlist-settings-btn').click();
  const fontAt24 = await page.locator('.settings-section-title').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  await page.locator('#lyrics-font-slider').evaluate(el => { el.value = '32'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  const fontAt32 = await page.locator('.settings-section-title').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  assert.ok(fontAt32 > fontAt24 * 1.3, 'Settings text scales globally');
  const bg = page.locator('#image-bg-target-row');
  assert.ok((await bg.boundingBox()).y < (await page.locator('.background-mode').boundingBox()).y);
  assert.equal(await page.locator('[data-bg-mode="solid"]').count(), 0,
    'Solid background is now a 1-color gradient option instead of a separate mode');
  assert.equal(await page.locator('#solid-bg-row').count(), 0,
    'The separate solid-color row is removed');
  const colorCountOptions = await page.locator('#gradient-color-count option')
    .evaluateAll(options => options.map(option => option.value));
  assert.deepEqual(colorCountOptions, ['1', '2', '3', '4', '5', '6', '7']);
  await page.locator('#gradient-color-count').selectOption('1');
  await page.waitForTimeout(400);
  const oneColorBackground = await page.evaluate(() => ({
    count: appSettings.gradientColorCount,
    color: appSettings.gradientColors[0],
    background: document.body.style.getPropertyValue('--gradient-bg').trim(),
    image: getComputedStyle(document.body, '::before').backgroundImage,
    directionHidden: document.getElementById('gradient-direction-control').hidden
  }));
  assert.equal(oneColorBackground.count, 1);
  assert.equal(oneColorBackground.background, oneColorBackground.color,
    '1-color mode renders the selected color as a flat background');
  assert.equal(oneColorBackground.image, 'none');
  assert.equal(oneColorBackground.directionHidden, true,
    'Gradient direction is hidden when only one color is active');
  await page.locator('#gradient-color-count').selectOption('3');
  await page.locator('#setting-system-font').check();
  await page.evaluate(() => { document.body.dataset.rainEffect = 'false'; });
  await page.locator('#setting-rain-effect').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(output, 'settings-rain-effect.png') });
  await page.locator('#setting-system-font').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(output, 'settings-mobile-large.png') });
  await page.evaluate(() => { document.body.dataset.rainEffect = 'true'; });
  await page.reload();
  await page.waitForFunction(() => window.__playerTest?.appSettings.lyricsFontSize === 32);
  assert.equal(await page.locator('#setting-system-font').isChecked(), true);
  console.log('PASS global font scaling, font persistence, background ordering');
  await page.locator('#playlist-settings-btn').click();
  await page.locator('#lyrics-font-slider').evaluate(el => { el.value = '18'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#setting-waveform-broken').uncheck();
  await page.locator('#settings-close').click();
  await page.evaluate(() => window.__playerTest.appSettings.materialStyle = 'glass');
  await setupTrack(page);
  await page.evaluate(() => {
    const t = window.__playerTest;
    t.state.favorites = t.state.favorites.filter(track => track.uid !== t.state.currentTrack.uid);
  });
  await page.locator('#fav-btn').click();
  const favoriteHeart = await page.locator('#fav-btn').evaluate(el => {
    const icon = getComputedStyle(el.querySelector('.icon'));
    return {
      active: el.classList.contains('btn-fav-active'),
      fill: icon.fill,
      stroke: icon.stroke
    };
  });
  assert.equal(favoriteHeart.active, true);
  assert.notEqual(favoriteHeart.fill, 'none', 'A favorited song uses a filled heart icon');
  assert.equal(favoriteHeart.fill, favoriteHeart.stroke);
  const mobileCover = await page.evaluate(() => {
    const el = document.querySelector('#track-info-tile .cover-wrapper');
    return {
      width: el?.getBoundingClientRect().width || 0,
      desktop: document.body.dataset.desktopWeb,
      offsetX: new DOMMatrixReadOnly(getComputedStyle(el.closest('#track-info-tile')).transform).m41
    };
  });
  assert.equal(mobileCover.width, 88);
  assert.equal(mobileCover.desktop, 'false');
  assert.equal(mobileCover.offsetX, 0, 'The cover moves 14px right by removing its former negative offset');
  const primaryActions = await page.evaluate(() => {
    const read = id => {
      const button = document.getElementById(id);
      const rect = button.getBoundingClientRect();
      return {
        inControlMain: button.parentElement?.classList.contains('control-main'),
        visible: rect.width > 0 && rect.height > 0 && getComputedStyle(button).visibility !== 'hidden',
        left: rect.left,
        right: rect.right
      };
    };
    return { favorite: read('fav-btn'), download: read('download-btn') };
  });
  assert.equal(primaryActions.favorite.inControlMain, true);
  assert.equal(primaryActions.download.inControlMain, true);
  assert.equal(primaryActions.favorite.visible, true);
  assert.equal(primaryActions.download.visible, true);
  assert.ok(primaryActions.favorite.left >= 0 && primaryActions.download.right <= 485);
  const ringLayout = await page.locator('#lyrics-lines').evaluate(el => {
    const active = el.querySelector('.lyrics-line.active');
    if (!active) return null;
    const anchor = Number(active.dataset.index);
    const read = index => {
      const line = el.querySelector(`.lyrics-line[data-index="${index}"]`);
      if (!line) return null;
      const style = line.style;
      const number = property => Number.parseFloat(style.getPropertyValue(property));
      const lastChar = line.querySelector('.lyric-char:last-child')?.getBoundingClientRect();
      const textBox = line.querySelector('.lyric-text')?.getBoundingClientRect();
      return {
        x: number('--ring-x'), y: number('--ring-y'), z: number('--ring-z'), scale: number('--ring-scale'),
        dist: number('--dist'),
        opacity: number('--ring-opacity'), tiltX: number('--ring-tilt-x'),
        tiltY: number('--ring-rotate'), tiltZ: number('--ring-tilt-z'),
        originX: style.getPropertyValue('--ring-origin-x'), originY: style.getPropertyValue('--ring-origin-y'),
        fontSize: parseFloat(getComputedStyle(line).fontSize), width: line.getBoundingClientRect().width,
        rowWidth: number('--ring-line-width'), centerX: number('--ring-center-x'),
        coverDistance: number('--cover-distance'),
        lastCharLeft: lastChar?.left || 0, lastCharRight: lastChar?.right || 0,
        textRight: textBox?.right || 0
      };
    };
    const visible = [...el.querySelectorAll('.lyrics-line.ring-visible')].map(line => ({
      x: Number.parseFloat(line.style.getPropertyValue('--ring-x')),
      dist: Number.parseFloat(line.style.getPropertyValue('--dist')),
      z: Number.parseFloat(line.style.getPropertyValue('--ring-z')),
      scale: Number.parseFloat(line.style.getPropertyValue('--ring-scale')),
      opacity: Number.parseFloat(line.style.getPropertyValue('--ring-opacity')),
      tiltX: Number.parseFloat(line.style.getPropertyValue('--ring-tilt-x')),
      tiltY: Number.parseFloat(line.style.getPropertyValue('--ring-rotate')),
      tiltZ: Number.parseFloat(line.style.getPropertyValue('--ring-tilt-z')),
      fontSize: parseFloat(getComputedStyle(line).fontSize),
      width: line.getBoundingClientRect().width,
      rowWidth: Number.parseFloat(line.style.getPropertyValue('--ring-line-width')),
      centerX: Number.parseFloat(line.style.getPropertyValue('--ring-center-x')),
      centerY: Number.parseFloat(line.style.getPropertyValue('--ring-center-y')),
      coverDistance: Number.parseFloat(line.style.getPropertyValue('--cover-distance')),
      declaredFontSize: Number.parseFloat(line.style.getPropertyValue(
        line === active ? '--ring-active-font-size' : '--ring-font-size'
      )),
      active: line === active,
      charRect: (() => {
        const boxes = [...line.querySelectorAll('.lyric-char')]
          .map(char => char.getBoundingClientRect())
          .filter(box => box.width > 0 && box.height > 0);
        if (!boxes.length) return null;
        return {
          left: Math.min(...boxes.map(box => box.left)),
          right: Math.max(...boxes.map(box => box.right)),
          top: Math.min(...boxes.map(box => box.top)),
          bottom: Math.max(...boxes.map(box => box.bottom))
        };
      })(),
      rect: (() => {
        const box = line.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
      })()
    }));
    const coverBox = el.closest('#lyrics-inner').querySelector('.cover-wrapper').getBoundingClientRect();
    return {
      before: read(anchor - 1), after: read(anchor + 1), visible,
      activeFontSize: parseFloat(getComputedStyle(active).fontSize),
      perspectiveX: parseFloat(el.parentElement.style.getPropertyValue('--ring-perspective-x')),
      perspectiveY: parseFloat(el.parentElement.style.getPropertyValue('--ring-perspective-y')),
      coverRect: { left: coverBox.left, right: coverBox.right, top: coverBox.top, bottom: coverBox.bottom }
    };
  });
  assert.ok(ringLayout?.before && ringLayout?.after, 'Lyrics exist on both sides of the active line');
  assert.ok(Math.abs(ringLayout.before.x - ringLayout.after.x) < .01,
    'The matching rows above and below share one column curvature');
  assert.equal(ringLayout.before.z, ringLayout.after.z, 'Depth is symmetric');
  assert.equal(ringLayout.before.scale, ringLayout.after.scale, 'Scale is symmetric');
  assert.equal(ringLayout.before.opacity, ringLayout.after.opacity,
    `Opacity is symmetric: ${JSON.stringify({ before: ringLayout.before, after: ringLayout.after })}`);
  assert.equal(ringLayout.before.dist, ringLayout.after.dist, 'Matching rows share the same diagonal pixel offset');
  assert.ok(ringLayout.before.dist > 0, 'Rows farther from center move together toward the lower-right');
  assert.ok(ringLayout.before.lastCharRight > 0 && ringLayout.after.lastCharRight > 0);
  assert.ok(Math.abs(ringLayout.before.lastCharRight - ringLayout.after.lastCharRight) < 1.2,
    `Matching rows end on the same circular lyric boundary: ${JSON.stringify({
      before: ringLayout.before.lastCharRight,
      after: ringLayout.after.lastCharRight,
      textBefore: ringLayout.before.textRight,
      textAfter: ringLayout.after.textRight
    })}`);
  assert.ok(ringLayout.before.tiltZ > 0 && ringLayout.after.tiltZ > 0, 'Matching rows share one tilt direction');
  assert.ok(ringLayout.before.tiltX > 0 && ringLayout.after.tiltX > 0, 'Matching rows share one perspective direction');
  assert.equal(ringLayout.before.originY, '50%');
  assert.equal(ringLayout.after.originY, '50%');
  assert.ok(ringLayout.after.y - ringLayout.before.y >= 118, 'Active lyric keeps a larger gap to both neighbors');
  assert.ok(ringLayout.perspectiveX > 60 && ringLayout.perspectiveY > 0 && ringLayout.perspectiveY < 100);
  assert.ok(ringLayout.visible.some(row => Math.abs(row.tiltZ) > 3), 'Vertical extremes use stronger tilt');
  assert.ok(ringLayout.visible.every(row =>
    Math.abs(row.x) <= 10.01 && row.z >= -210 && row.z <= 96 && row.scale >= .7 &&
    row.scale <= 1.06 && row.opacity >= .2 && row.opacity <= 1 && Math.abs(row.tiltZ) <= 14.01 &&
    Math.abs(row.tiltX) <= 9.81 && Math.abs(row.tiltY) <= 7.01
  ), 'All lyric transforms stay inside their visual bounds');
  assert.ok(ringLayout.visible.every(row =>
    !row.charRect ||
    row.charRect.bottom <= ringLayout.coverRect.top + .5 ||
    row.charRect.top >= ringLayout.coverRect.bottom - .5 ||
    row.charRect.right <= ringLayout.coverRect.left + .5
  ), `Lyric rows follow the circular cover clearance: ${JSON.stringify({
    cover: ringLayout.coverRect,
    rows: ringLayout.visible.map(row => ({ box: row.rect, chars: row.charRect }))
  })}`);
  const lyricTypography = await page.evaluate(() => {
    const active = document.querySelector('.lyrics-line.active');
    const text = active.querySelector('.lyric-text');
    const probe = document.createElement('div');
    probe.className = 'lyrics-line active';
    probe.style.width = '150px';
    const probeText = document.createElement('span');
    probeText.className = 'lyric-text';
    probeText.textContent = '这是一句明显超过容器宽度的正在播放歌词用来验证自动换行';
    probe.appendChild(probeText);
    document.querySelector('#lyrics-lines').appendChild(probe);
    const range = document.createRange();
    range.selectNodeContents(probeText);
    const rows = new Set([...range.getClientRects()].map(rect => Math.round(rect.top * 10) / 10));
    const result = {
      configuredSize: window.__playerTest.appSettings.lyricsFontSize,
      activeSize: Number.parseFloat(getComputedStyle(active).fontSize),
      textTransform: getComputedStyle(text).transform,
      whiteSpace: getComputedStyle(text).whiteSpace,
      wrappedRows: rows.size
    };
    probe.remove();
    return result;
  });
  assert.ok(Math.abs(lyricTypography.activeSize - lyricTypography.configuredSize) < .05,
    `The active lyric uses the configured size exactly: ${JSON.stringify(lyricTypography)}`);
  assert.equal(lyricTypography.textTransform, 'none');
  assert.equal(lyricTypography.whiteSpace, 'normal');
  assert.ok(lyricTypography.wrappedRows > 1,
    `Long active lyrics wrap instead of shrinking or clipping: ${JSON.stringify(lyricTypography)}`);
  await page.locator('#audio').evaluate(el => el.pause());
  await page.waitForTimeout(80);
  await page.evaluate(() => window.__playerTest.updateLyricsHighlight(49, false));
  const lyricPaint = await page.locator('.lyrics-line.active .lyric-char.is-current').first()
    .evaluate(el => {
      const active = getComputedStyle(el);
      const playedElement = el.parentElement.querySelector('.lyric-char.is-played');
      const played = getComputedStyle(playedElement);
      const text = el.parentElement;
      const paint = getComputedStyle(text, '::after');
      const charPaint = getComputedStyle(el, '::after');
      const row = text.closest('.lyrics-line');
      const rowStyle = getComputedStyle(row);
      const resolveVar = name => {
        const probe = document.createElement('span');
        probe.style.color = `var(${name})`;
        text.appendChild(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      };
      return {
        active: active.color,
        played: played.color,
        unplayedColor: resolveVar('--lyric-unplayed-color'),
        playedColor: resolveVar('--lyric-played-color'),
        pseudoColor: paint.color,
        pseudoTextShadow: paint.textShadow,
        transitionDuration: active.transitionDuration,
        progress: row.style.getPropertyValue('--lyric-progress'),
        playedStop: row.style.getPropertyValue('--lyric-played-stop'),
        background: paint.backgroundImage,
        charBackground: active.backgroundImage,
        charTextFill: active.webkitTextFillColor,
        charTransform: active.transform,
        charAnimation: active.animationName,
        fillStart: el.style.getPropertyValue('--lyric-fill-start'),
        fillEnd: el.style.getPropertyValue('--lyric-fill-end'),
        filter: paint.filter,
        rowBackground: rowStyle.backgroundImage,
        rowBlendMode: rowStyle.mixBlendMode,
        rowFilter: rowStyle.filter,
        rowTextFill: rowStyle.getPropertyValue('-webkit-text-fill-color'),
        rowTextShadow: rowStyle.textShadow,
        clipPath: paint.clipPath,
        charPaintContent: charPaint.content,
        charPaintBackground: charPaint.backgroundImage
      };
    });
  assert.equal(lyricPaint.active, lyricPaint.unplayedColor,
    'The current character keeps the configured unplayed fallback color');
  assert.equal(lyricPaint.played, lyricPaint.playedColor, 'Completed characters use the configured played color');
  assert.equal(lyricPaint.charTextFill, 'rgba(0, 0, 0, 0)');
  assert.match(lyricPaint.charBackground, /linear-gradient/);
  assert.ok(Number.parseFloat(lyricPaint.fillStart) < Number.parseFloat(lyricPaint.fillEnd),
    'The current character has a feathered progress edge');
  assert.equal(lyricPaint.charTransform, 'none');
  assert.equal(lyricPaint.charAnimation, 'none');
  assert.ok(Number.parseFloat(lyricPaint.transitionDuration) < .01,
    'Characters no longer accumulate staggered color transitions');
  assert.ok(['none', 'normal', '""'].includes(lyricPaint.charPaintContent),
    `Current character is not painted twice: ${JSON.stringify(lyricPaint)}`);
  assert.equal(lyricPaint.charPaintBackground, 'none',
    'Characters are not repainted with a second lyric color gradient');
  assert.equal(lyricPaint.background, 'none',
    'No duplicate sentence overlay repaints the single glyph layer');
  assert.equal(lyricPaint.filter, 'none',
    'The played lyric overlay does not create a separate filtered white layer');
  assert.equal(lyricPaint.pseudoTextShadow, 'none');
  assert.equal(lyricPaint.rowBackground, 'none');
  assert.equal(lyricPaint.rowBlendMode, 'normal');
  assert.equal(lyricPaint.rowFilter, 'none');
  assert.equal(lyricPaint.rowTextShadow, 'none');
  assert.doesNotMatch(lyricPaint.rowTextFill, /255,\s*255,\s*255|#fff/i,
    `Active lyric text fill must not fall back to white: ${lyricPaint.rowTextFill}`);
  assert.equal(lyricPaint.clipPath, 'none');
  assert.equal(lyricPaint.playedStop, '', 'The obsolete second-layer clipping position is removed');
  assert.equal(lyricPaint.progress, '', 'The obsolete sentence paint ticker is removed');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const currentWordMotion = await page.evaluate(() => {
    const keyframes = [...document.styleSheets]
      .flatMap(sheet => {
        try { return [...sheet.cssRules]; } catch { return []; }
      })
      .find(rule => rule.type === CSSRule.KEYFRAMES_RULE && rule.name === 'lyric-current-word-lift');
    const values = keyframes
      ? [...keyframes.cssRules].flatMap(rule => [rule.style.transform]).filter(Boolean)
      : [];
    return {
      animationName: getComputedStyle(
        document.querySelector('.lyrics-line.active .lyric-char.is-current')
      ).animationName,
      values
    };
  });
  assert.equal(currentWordMotion.animationName, 'active-lyric-bounce');
  assert.deepEqual(currentWordMotion.values, [], 'The obsolete gray-base lyric animation remains removed');
  const glyphFrames = await page.evaluate(() => {
    const t = window.__playerTest;
    const index = t.state.currentLyricIndex;
    const char = t.state.lyricLines[index].chars.find(item => item.end - item.start > .05);
    const frames = [];
    for (const fraction of [.01, .25, .5, .75, .99]) {
      t.updateLyricsHighlight(char.start + (char.end - char.start) * fraction, false);
      const glyph = document.querySelector('.lyrics-line.active .lyric-char.is-current');
      const style = getComputedStyle(glyph);
      frames.push({
        start: parseFloat(glyph.style.getPropertyValue('--lyric-fill-start')),
        end: parseFloat(glyph.style.getPropertyValue('--lyric-fill-end')),
        animationName: style.animationName,
        overlay: getComputedStyle(glyph.parentElement, '::after').content
      });
    }
    t.updateLyricsHighlight(49, false);
    return frames;
  });
  assert.ok(glyphFrames.every((frame, index) => frame.animationName === 'active-lyric-bounce' &&
    frame.overlay === 'none' &&
    (index === 0 || (frame.start >= glyphFrames[index - 1].start && frame.end >= glyphFrames[index - 1].end))),
  `The gradient advances continuously while the active glyph bounces: ${JSON.stringify(glyphFrames)}`);
  await page.screenshot({ path: resolve(output, 'lyrics-single-layer-gradient.png') });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#audio').evaluate(el => el.play());
  const idleRows = ringLayout.visible.filter(row => !row.active).sort((left, right) => left.dist - right.dist);
  const nearestRows = idleRows.slice(0, 2);
  const farthestRows = idleRows.slice(-2);
  assert.ok(nearestRows.length && farthestRows.length &&
    Math.max(...farthestRows.map(row => row.declaredFontSize)) >
      Math.min(...nearestRows.map(row => row.declaredFontSize)),
  `Lyrics nearest the cover render smaller while farther rows grow progressively: ${JSON.stringify(
    idleRows.map(row => ({ rowWidth: row.rowWidth, fontSize: row.declaredFontSize, dist: row.dist }))
  )}`);
  const activeRowWidth = ringLayout.visible.find(row => row.active)?.rowWidth || 0;
  assert.ok(idleRows.every(row => row.rowWidth >= activeRowWidth - .5),
    `The row beside the cover is narrower than every outer circular band: ${JSON.stringify(
      { activeRowWidth, idle: idleRows.map(row => ({ dist: row.dist, rowWidth: row.rowWidth })) }
    )}`);
  const bars = await page.locator('.cover-wave-bar').evaluateAll(els => els.map(el => parseFloat(el.style.getPropertyValue('--bar-height'))));
  assert.ok(Math.max(...bars) <= 14, 'Continuous waveform bars stay short');
  const continuousBar = await page.locator('.cover-wave-bar').first().evaluate(el => ({
    width: Number.parseFloat(getComputedStyle(el).width),
    shadow: getComputedStyle(el, '::before').boxShadow
  }));
  assert.ok(continuousBar.width >= 2.4, `Continuous waveform bars remain visible: ${continuousBar.width}px`);
  assert.ok(!/0px 0px 0px/.test(continuousBar.shadow), `Continuous waveform bars have no outline: ${continuousBar.shadow}`);

  const progress = await page.locator('#progress-bar-wrapper').boundingBox();
  await page.locator('#audio').evaluate(el => el.pause());
  await page.evaluate(() => {
    window.__seekEvents = [];
    const wrapper = document.querySelector('#progress-bar-wrapper');
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) {
      wrapper.addEventListener(type, event => window.__seekEvents.push({
        type,
        pointerType: event.pointerType,
        clientX: event.clientX
      }));
    }
  });
  await touch(page, progress.x + progress.width * .2, progress.y + progress.height / 2,
    progress.x + progress.width * .65, progress.y + progress.height / 2);
  await page.waitForTimeout(650);
  const seekState = await page.evaluate(() => {
    const audio = document.querySelector('#audio');
    const wrapper = document.querySelector('#progress-bar-wrapper');
    const rect = wrapper.getBoundingClientRect();
    return {
      position: audio.currentTime,
      duration: audio.duration,
      ariaValue: wrapper.getAttribute('aria-valuenow'),
      rect: { left: rect.left, width: rect.width },
      events: window.__seekEvents
    };
  });
  assert.ok(seekState.position > 77 && seekState.position < 81,
    `Touch seek should reach 78 seconds, got ${JSON.stringify(seekState)}`);
  let position = seekState.position;
  console.log('PASS real audio touch progress seek');

  await page.locator('#audio').evaluate(el => el.pause());
  await page.waitForTimeout(150);
  let active = page.locator('.lyrics-line.active');
  const activeBox = await active.boundingBox();
  await touch(page, activeBox.x + activeBox.width / 2, activeBox.y + activeBox.height / 2,
    activeBox.x + activeBox.width / 2, activeBox.y + activeBox.height / 2 - 100);
  await page.waitForTimeout(650);
  const selected = await page.locator('.lyrics-line.selected').getAttribute('data-index');
  assert.ok(Number(selected) > 19, 'Dragging selects a later lyric');
  await page.screenshot({ path: resolve(output, 'lyric-selected.png') });
  const play = await page.locator('.lyrics-line.selected .lyrics-line-play').boundingBox();
  assert.equal(await page.evaluate(({ x, y, width, height }) =>
    document.elementFromPoint(x + width / 2, y + height / 2)?.closest('button')?.className, play),
  'lyrics-line-play', 'The cover must not intercept lyric play taps');
  await touch(page, play.x + play.width / 2, play.y + play.height / 2);
  await page.waitForTimeout(650);
  position = await page.locator('#audio').evaluate(el => el.currentTime);
  assert.ok(Math.abs(position - Number(selected) * 4) < 2, `Lyric seek reached ${position}`);
  assert.equal(await page.locator('#audio').evaluate(el => el.paused), false);
  console.log('PASS touch lyric drag and play from selected lyric');

  await page.locator('#audio').evaluate(el => el.pause());
  await touch(page, progress.x + progress.width * .25, progress.y + progress.height / 2);
  await page.waitForTimeout(650);
  assert.equal(await page.locator('#audio').evaluate(el => el.paused), true);
  assert.ok(Math.abs(await page.locator('#audio').evaluate(el => el.currentTime) - 30) < 1);
  console.log('PASS seeking preserves paused state');
  await page.locator('#lyrics-lines').focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => document.querySelector('#lyrics-lines')?.contains(
    document.querySelector('.lyrics-line.selected')));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  const keyboardPlayback = await page.evaluate(() => ({
    paused: document.querySelector('#audio').paused,
    activeElement: document.activeElement?.id,
    selectedIndex: window.__playerTest.state.selectedLyricIndex,
    currentTime: document.querySelector('#audio').currentTime
  }));
  assert.equal(keyboardPlayback.paused, false,
    `Keyboard lyric selection resumes paused audio: ${JSON.stringify(keyboardPlayback)}`);
  await page.locator('#audio').evaluate(el => el.pause());
  console.log('PASS play from lyric resumes paused audio');

  await page.evaluate(() => {
    const t = window.__playerTest;
    t.dom.audio.currentTime = 48;
    t.dom.audio.dispatchEvent(new Event('timeupdate'));
  });
  await page.waitForTimeout(700);
  const lines = await page.locator('.lyrics-line.ring-visible').evaluateAll(els => els.map(el => ({
    width: el.getBoundingClientRect().width, y: el.getBoundingClientRect().y,
    height: el.getBoundingClientRect().height
  })));
  assert.ok(lines.length >= 5, `Expected a spacious lyric field, got ${lines.length} visible lines`);
  assert.ok(lines.some(line => line.width > 270), 'Lyrics span space above or below the cover');
  await page.screenshot({ path: resolve(output, 'player-mobile-485.png') });
  console.log('PASS expanded lyric area and shortened waveform');

  assert.equal(await page.locator('#playback-timer-button').count(), 0);
  assert.equal(await page.locator('#playback-timer-modal').count(), 0);
  assert.equal(await page.evaluate(() => 'playbackTimer' in window.__playerTest.appSettings), false);
  console.log('PASS playback timer feature is absent from the UI and runtime settings');
  const lifecycleChecks = await page.evaluate(async () => {
    const t = window.__playerTest;
    await t.dom.audio.play();
    const playing = t.getSchedulingState();
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    const hidden = t.getSchedulingState();
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
    const visible = t.getSchedulingState();
    await new Promise(done => {
      t.dom.audio.addEventListener('pause', done, { once: true });
      t.dom.audio.pause();
    });
    const paused = t.getSchedulingState();
    window.dispatchEvent(new Event('pagehide'));
    const unloaded = t.getSchedulingState();
    window.dispatchEvent(new Event('pageshow'));
    const restored = t.getSchedulingState();
    return { playing, hidden, visible, paused, unloaded, restored };
  });
  assert.notEqual(lifecycleChecks.playing.lyricSyncFrame, null);
  assert.equal(lifecycleChecks.hidden.lyricSyncFrame, null);
  assert.notEqual(lifecycleChecks.visible.lyricSyncFrame, null);
  assert.equal(lifecycleChecks.paused.lyricSyncFrame, null);
  assert.deepEqual(lifecycleChecks.unloaded, { lyricSyncFrame: null });
  assert.deepEqual(lifecycleChecks.restored, { lyricSyncFrame: null });
  console.log('PASS lyric task cleanup on pause, hidden page, unload, and page restoration');

  await page.evaluate(() => {
    const t = window.__playerTest;
    window.__nativeSeeks = [];
    window.MusicSquare = { seekTo: async request => window.__nativeSeeks.push(request) };
    t.state.nativePlayback = true;
    t.state.nativeDuration = 120000;
    t.state.nativePosition = 30000;
  });
  await touch(page, progress.x + progress.width * .73, progress.y + progress.height / 2);
  await page.waitForTimeout(400);
  const nativeSeek = await page.evaluate(() => window.__nativeSeeks.at(-1));
  assert.ok(Number.isInteger(nativeSeek.positionMs) && nativeSeek.positionMs > 87000 && nativeSeek.positionMs < 89000);
  await page.evaluate(() => {
    const t = window.__playerTest;
    t.onNativePlaybackState({ title: t.state.currentTrack.title, position: 0, duration: 120000, playing: false });
  });
  assert.equal(await page.locator('#current-time').textContent(), '01:27');
  await page.evaluate(request => {
    const t = window.__playerTest;
    t.onNativePlaybackState({
      title: t.state.currentTrack.title, position: request.positionMs, duration: 120000,
      playing: false, seekAcknowledged: true, seekId: request.seekId
    });
  }, nativeSeek);
  assert.equal(await page.evaluate(() => window.__playerTest.state.nativeSeekTarget), null);
  console.log('PASS integer native bridge request and stale progress suppression');

  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(750);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    const control = await page.locator('#player-stage-bottom-toggle').boundingBox();
    assert.ok(control.x >= 0 && control.x + control.width <= viewport.width);
    assert.ok(control.y >= 0 && control.y + control.height <= viewport.height);
    const cover = await page.locator('#track-info-tile .cover-wrapper').evaluate(el => ({
      width: el.getBoundingClientRect().width,
      desktop: document.body.dataset.desktopWeb
    }));
    if (viewport.width === 390) assert.equal(cover.width, 88);
    if (viewport.width === 844) {
      assert.ok(cover.width > 68 && cover.width <= 108);
      assert.equal(cover.desktop, 'false');
    }
    if (viewport.width === 1280) assert.equal(cover.desktop, 'false');
    await page.screenshot({ path: resolve(output, `player-${viewport.width}x${viewport.height}.png`) });
  }
  assert.deepEqual(errors, [], 'No uncaught browser errors');
  console.log('PASS portrait, landscape, desktop layout and no browser errors');

  const desktopContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const desktopPage = await desktopContext.newPage();
  desktopPage.on('pageerror', error => errors.push(error.message));
  await desktopPage.goto(url, { waitUntil: 'domcontentloaded' });
  await desktopPage.waitForFunction(() => document.body.dataset.desktopWeb === 'true');
  await desktopPage.evaluate(() => { document.body.dataset.view = 'player'; });
  await setupTrack(desktopPage);
  const desktopPlacement = await desktopPage.locator('#track-info-tile').evaluate(el => {
    const tile = el.getBoundingClientRect();
    const stage = el.closest('#lyrics-inner').getBoundingClientRect();
    return {
      tileCenterY: tile.top + tile.height / 2,
      stageCenterY: stage.top + stage.height / 2
    };
  });
  assert.ok(Math.abs(desktopPlacement.tileCenterY - desktopPlacement.stageCenterY) < 2,
    `Desktop cover stays vertically centered like mobile: ${JSON.stringify(desktopPlacement)}`);
  const desktopCoverWidth = await desktopPage.locator('#track-info-tile .cover-wrapper')
    .evaluate(el => el.getBoundingClientRect().width);
  assert.equal(desktopCoverWidth, 150, `Desktop web cover uses the requested 150px size: ${desktopCoverWidth}px`);
  const desktopWaveform = await desktopPage.locator('.cover-wave-bar').evaluateAll(els => {
    const waveform = document.querySelector('#cover-waveform');
    return {
      width: Number.parseFloat(getComputedStyle(els[0]).width),
      diameter: waveform.clientWidth,
      count: els.length,
      scale: Number.parseFloat(getComputedStyle(waveform).getPropertyValue('--cover-wave-scale')),
      maxHeight: Math.max(...els.map(el => Number.parseFloat(el.style.getPropertyValue('--bar-height'))))
    };
  });
  const expectedDesktopBarWidth = Math.max(1.45,
    Math.min(2.7, Math.PI * desktopWaveform.diameter / desktopWaveform.count - 1.05));
  assert.ok(Math.abs(desktopWaveform.width - expectedDesktopBarWidth) < .08,
    `Desktop waveform follows the 150px cover at ${desktopWaveform.width}px bars`);
  assert.ok(Math.abs(desktopWaveform.scale - 150 / 88) < .02,
    `Desktop waveform uses the cover-relative scale: ${desktopWaveform.scale}`);
  assert.ok(desktopWaveform.maxHeight >= 18, `Desktop waveform height follows the 150px cover at ${desktopWaveform.maxHeight}px`);
  const desktopRingCoverWidth = await desktopPage.locator('#lyrics-inner')
    .evaluate(el => Number.parseFloat(el.style.getPropertyValue('--ring-cover-width')));
  await desktopPage.locator('#track-info-tile .cover-wrapper').evaluate(el => { el.style.width = '120px'; });
  await desktopPage.waitForFunction(() => Math.abs(
    Number.parseFloat(getComputedStyle(document.querySelector('#cover-waveform')).getPropertyValue('--cover-wave-scale')) - 120 / 88
  ) < .02);
  const resizedWaveform = await desktopPage.locator('.cover-wave-bar').evaluateAll(els => ({
    width: Number.parseFloat(getComputedStyle(els[0]).width),
    scale: Number.parseFloat(getComputedStyle(document.querySelector('#cover-waveform')).getPropertyValue('--cover-wave-scale'))
  }));
  const resizedRingCoverWidth = await desktopPage.locator('#lyrics-inner')
    .evaluate(el => Number.parseFloat(el.style.getPropertyValue('--ring-cover-width')));
  assert.ok(resizedWaveform.width < desktopWaveform.width,
    `Cover ResizeObserver immediately rescales the waveform: ${JSON.stringify({ desktopWaveform, resizedWaveform })}`);
  assert.ok(Math.abs(resizedRingCoverWidth - desktopRingCoverWidth) > 25,
    `Cover ResizeObserver immediately repositions lyrics: ${JSON.stringify({ desktopRingCoverWidth, resizedRingCoverWidth })}`);
  await desktopPage.locator('#track-info-tile .cover-wrapper').evaluate(el => { el.style.removeProperty('width'); });
  await desktopPage.waitForFunction(() => document.querySelector('#track-info-tile .cover-wrapper').getBoundingClientRect().width === 150);
  await desktopPage.screenshot({ path: resolve(output, 'player-desktop-cover.png') });
  await desktopContext.close();
  console.log('PASS desktop 150px cover, live resize relayout, and proportional waveform; mobile cover remains 88px');

  const narrowDesktopContext = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const narrowDesktopPage = await narrowDesktopContext.newPage();
  narrowDesktopPage.on('pageerror', error => errors.push(error.message));
  await narrowDesktopPage.goto(url, { waitUntil: 'domcontentloaded' });
  await narrowDesktopPage.waitForFunction(() => document.body.dataset.desktopWeb === 'true');
  await narrowDesktopPage.evaluate(() => { document.body.dataset.view = 'player'; });
  await setupTrack(narrowDesktopPage);
  const narrowCover = await narrowDesktopPage.locator('#track-info-tile .cover-wrapper')
    .evaluate(el => el.getBoundingClientRect().width);
  const narrowWaveform = await narrowDesktopPage.locator('.cover-wave-bar').evaluateAll(els => ({
    width: Number.parseFloat(getComputedStyle(els[0]).width),
    scale: Number.parseFloat(getComputedStyle(document.querySelector('#cover-waveform'))
      .getPropertyValue('--cover-wave-scale')),
    maxHeight: Math.max(...els.map(el => Number.parseFloat(el.style.getPropertyValue('--bar-height'))))
  }));
  assert.equal(narrowCover, 150, `Narrow desktop web uses the same 150px cover: ${narrowCover}px`);
  assert.ok(narrowWaveform.width > 2.3, `Narrow desktop waveform remains visible: ${narrowWaveform.width}px`);
  assert.ok(Math.abs(narrowWaveform.scale - 150 / 88) < .02,
    `Narrow desktop waveform uses the cover-relative scale: ${narrowWaveform.scale}`);
  await narrowDesktopPage.screenshot({ path: resolve(output, 'player-narrow-desktop-cover.png') });
  await narrowDesktopContext.close();
  console.log('PASS narrow desktop web cover and waveform are enlarged');

  const nativeContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await nativeContext.addInitScript(() => {
    window.__nativeSettingsCalls = [];
    window.__nativeQueueCalls = [];
    window.__ringtoneCalls = [];
    window.__ringtoneApplied = true;
    window.__ringtoneVerified = true;
    window.__deleteLocalCalls = [];
    window.__deleteRingtoneCalls = [];
    window.__nativeTransportCalls = { pause: 0, resume: 0, seek: 0 };
    const native = {
      setPlaybackSettings: async payload => {
        window.__nativeSettingsCalls.push(payload);
        return { overlayPermission: true };
      },
      setPlaybackQueue: async payload => window.__nativeQueueCalls.push(payload),
      getAudioInfo: async () => ({ durationMs: 120000, mimeType: 'audio/mpeg', name: 'local.mp3' }),
      setAsRingtone: async payload => {
        window.__ringtoneCalls.push(payload);
        return {
          uri: `content://media/generated-ringtone-${window.__ringtoneCalls.length}.m4a`,
          applied: window.__ringtoneApplied,
          verified: window.__ringtoneVerified,
          retainedRingtoneUris: window.__ringtoneApplied && window.__ringtoneVerified
            ? [] : payload.replaceRingtoneUris,
          replacedExisting: false
        };
      },
      deleteLocalAudio: async payload => {
        window.__deleteLocalCalls.push(payload);
        return { deleted: true, ringtoneDeleted: true };
      },
      deleteRingtoneCopy: async payload => {
        window.__deleteRingtoneCalls.push(payload);
        return { deleted: true };
      },
      pause: async () => { window.__nativeTransportCalls.pause++; },
      resume: async () => { window.__nativeTransportCalls.resume++; },
      seekTo: async () => { window.__nativeTransportCalls.seek++; }
    };
    window.Capacitor = {
      isNativePlatform: () => true,
      registerPlugin: () => native
    };
    window.__nativePlugin = native;
  });
  const nativePage = await nativeContext.newPage();
  nativePage.on('pageerror', error => errors.push(error.message));
  await nativePage.goto(url, { waitUntil: 'domcontentloaded' });
  await nativePage.waitForFunction(() => document.body.dataset.desktopWeb === 'false');
  const musicFreeFailure = await nativePage.evaluate(() =>
    window.__playerTest.formatMusicFreeSearchFailure('测试音源', new Error('Failed to fetch'))
  );
  assert.match(musicFreeFailure, /网络连接失败/);
  assert.match(musicFreeFailure, /请检查网络连接或音源状态/);
  const initialNativeSettings = await nativePage.evaluate(() => window.__nativeSettingsCalls.at(-1));
  assert.equal(initialNativeSettings.lyricUnplayedColor, '#9d98a0');
  assert.equal(initialNativeSettings.lyricPlayedColor, '#17151a');
  assert.equal('lyricColor1' in initialNativeSettings, false);
  assert.equal('lyricColor3' in initialNativeSettings, false);
  await nativePage.evaluate(() => {
    [['#ff3366', 'unplayed-lyric-color'], ['#5577ee', 'played-lyric-color']].forEach(([value, id]) => {
      const input = document.getElementById(id);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
  await nativePage.waitForFunction(() => window.__nativeSettingsCalls.some(call =>
    call.lyricUnplayedColor === '#ff3366' && call.lyricPlayedColor === '#5577ee'
  ));
  const palette = await nativePage.locator('#floating-lyrics-palette span').evaluateAll(els =>
    els.map(el => getComputedStyle(el).getPropertyValue('--palette-color').trim())
  );
  assert.deepEqual(palette, ['#ff3366', '#5577ee']);
  await nativePage.evaluate(() => { document.body.dataset.view = 'player'; });
  assert.equal(await nativePage.locator('#track-info-tile .cover-wrapper')
    .evaluate(el => el.getBoundingClientRect().width), 200);
  const nativeQueueChecks = await nativePage.evaluate(async () => {
    const t = window.__playerTest;
    const queue = [
      { uid: 'native-1', title: 'Native one', artist: 'Artist', source: 'local', nativeUri: 'file:///one.wav' },
      { uid: 'native-2', title: 'Native two', artist: 'Artist', source: 'local', nativeUri: 'file:///two.wav' },
      { uid: 'native-3', title: 'Native three', artist: 'Artist', source: 'local', nativeUri: 'file:///three.wav' }
    ];
    t.state.favorites = queue;
    t.state.currentTrack = queue[0];
    t.state.playContext = { type: 'favorites', index: 0, playlistId: null };
    t.state.playMode = 'list';
    t.state.nativePlayback = true;
    window.__nativeQueueCalls.length = 0;
    await t.syncNativePlaybackQueue(t.state.playRequestId);
    const call = window.__nativeQueueCalls.at(-1);
    const entries = JSON.parse(call.queue);
    t.onNativePlaybackState({
      trackUid: 'native-2', title: 'Native two', artist: 'Artist',
      queueIndex: 1, queueSize: entries.length, playing: true,
      position: 1000, duration: 120000
    });
    return {
      call, entries,
      currentUid: t.state.currentTrack?.uid,
      queueIndex: t.state.nativeQueueIndex,
      hasTimerSetting: 'playbackTimer' in t.appSettings,
      transport: window.__nativeTransportCalls
    };
  });
  assert.equal(nativeQueueChecks.entries.length, 3);
  assert.deepEqual(nativeQueueChecks.entries.map(track => track.uid),
    ['native-1', 'native-2', 'native-3']);
  assert.equal(nativeQueueChecks.call.index, 0);
  assert.equal(nativeQueueChecks.call.append, false);
  assert.equal(nativeQueueChecks.call.playMode, 'list');
  assert.equal(nativeQueueChecks.currentUid, 'native-2');
  assert.equal(nativeQueueChecks.queueIndex, 1);
  assert.equal(nativeQueueChecks.hasTimerSetting, false);
  assert.deepEqual(nativeQueueChecks.transport, { pause: 0, resume: 0, seek: 0 },
    'The native queue advances without extra JavaScript transport commands');
  const longQueueChecks = await nativePage.evaluate(async () => {
    const t = window.__playerTest;
    const queue = Array.from({ length: 45 }, (_, index) => ({
      uid: `long-${index}`,
      title: `Long queue ${index}`,
      artist: 'Artist',
      source: 'local',
      nativeUri: `file:///long-${index}.wav`
    }));
    t.state.favorites = queue;
    t.state.currentTrack = queue[0];
    t.state.playContext = { type: 'favorites', index: 0, playlistId: null };
    t.state.nativePlayback = true;
    window.__nativeQueueCalls.length = 0;
    await t.syncNativePlaybackQueue(t.state.playRequestId);
    return window.__nativeQueueCalls.map(call => {
      const entries = JSON.parse(call.queue);
      return {
        append: call.append,
        count: entries.length,
        first: entries[0].uid,
        last: entries.at(-1).uid
      };
    });
  });
  assert.equal(longQueueChecks.reduce((sum, call) => sum + call.count, 0), 45,
    'Every track in a queue longer than forty is handed to native playback');
  assert.deepEqual(longQueueChecks.map(call => call.append), [false, true, true],
    'The first queue chunk replaces stale state and later chunks append');
  assert.equal(longQueueChecks[0].first, 'long-0');
  assert.equal(longQueueChecks.at(-1).last, 'long-44');
  const ringtoneUi = await nativePage.evaluate(async () => {
    const t = window.__playerTest;
    const track = {
      uid: 'ringtone-local',
      source: 'local',
      title: '区间铃声测试',
      artist: '测试歌手',
      nativeUri: 'content://media/ringtone-test.mp3',
      lrc: [
        '[00:00.00]第一句铃声歌词',
        '[00:20.00]第二句铃声歌词',
        '[00:40.00]第三句铃声歌词',
        '[01:00.00]第四句铃声歌词'
      ].join('\n')
    };
    await t.openRingtoneRangePicker(track);
    const panel = document.getElementById('ringtone-range-panel');
    const selected = document.getElementById('ringtone-range-selected');
    return {
      visible: document.getElementById('ringtone-range-backdrop').classList.contains('show'),
      durationMs: t.getRingtonePickerState()?.durationMs,
      startMs: t.getRingtonePickerState()?.startMs,
      endMs: t.getRingtonePickerState()?.endMs,
      titleText: document.getElementById('ringtone-range-title').textContent,
      lyricCount: document.querySelectorAll('#ringtone-range-lyrics .ringtone-range-lyric').length,
      lyricText: document.getElementById('ringtone-range-lyrics').textContent,
      selectedLeft: selected.style.left,
      selectedWidth: selected.style.width,
      selectedBackground: getComputedStyle(selected).backgroundColor,
      panelRect: panel.getBoundingClientRect().toJSON(),
      coverCount: panel.querySelectorAll('.cover-wrapper').length,
      playerControlCount: panel.querySelectorAll('.player-controls,.control-row').length,
      exitVisible: Boolean(document.getElementById('ringtone-range-exit').offsetParent),
      resizeVisible: Boolean(document.getElementById('ringtone-range-resize').offsetParent),
      confirmBackground: getComputedStyle(document.getElementById('ringtone-range-confirm')).backgroundColor
    };
  });
  assert.equal(ringtoneUi.visible, true);
  assert.equal(ringtoneUi.durationMs, 120000);
  assert.deepEqual([ringtoneUi.startMs, ringtoneUi.endMs], [0, 30000]);
  assert.equal(ringtoneUi.titleText, '第一次点击选择开始时间');
  assert.equal(ringtoneUi.lyricCount, 4, 'Ringtone picker replaces the song title with selectable lyric lines');
  assert.match(ringtoneUi.lyricText, /第三句铃声歌词/);
  assert.equal(ringtoneUi.selectedLeft, '0%');
  assert.equal(ringtoneUi.selectedWidth, '25%');
  assert.match(ringtoneUi.selectedBackground, /^(?:rgb|color)/,
    'The complete selected ringtone interval uses a gray surface');
  assert.equal(ringtoneUi.coverCount, 0, 'Ringtone picker omits the player cover');
  assert.equal(ringtoneUi.playerControlCount, 0, 'Ringtone picker omits the player control bar');
  assert.equal(ringtoneUi.exitVisible, true);
  assert.equal(ringtoneUi.resizeVisible, true);
  assert.match(ringtoneUi.confirmBackground, /^(?:rgba\(0, 0, 0, 0\)|transparent)$/,
    'The set-ringtone button has no filled background');
  await nativePage.locator('[data-ringtone-lyric-index="2"]').click();
  const firstLyricSelection = await nativePage.evaluate(() => ({
    startMs: window.__playerTest.getRingtonePickerState()?.startMs,
    endMs: window.__playerTest.getRingtonePickerState()?.endMs,
    startLine: document.querySelector('#ringtone-range-lyrics .is-start')?.textContent,
    title: document.getElementById('ringtone-range-title').textContent
  }));
  assert.deepEqual([firstLyricSelection.startMs, firstLyricSelection.endMs], [40000, 70000],
    'The first lyric click selects the ringtone start');
  assert.match(firstLyricSelection.startLine, /第三句铃声歌词/);
  assert.equal(firstLyricSelection.title, '第二次点击选择结束时间');

  await nativePage.locator('[data-ringtone-lyric-index="1"]').click();
  const secondLyricSelection = await nativePage.evaluate(() => ({
    startMs: window.__playerTest.getRingtonePickerState()?.startMs,
    endMs: window.__playerTest.getRingtonePickerState()?.endMs,
    startLine: document.querySelector('#ringtone-range-lyrics .is-start')?.textContent,
    endLine: document.querySelector('#ringtone-range-lyrics .is-end')?.textContent
  }));
  assert.deepEqual([secondLyricSelection.startMs, secondLyricSelection.endMs], [20000, 40000],
    'The second lyric click sets the end and sorts an earlier lyric as the start');
  assert.match(secondLyricSelection.startLine, /第二句铃声歌词/);
  assert.match(secondLyricSelection.endLine, /第三句铃声歌词/);

  await nativePage.locator('[data-ringtone-lyric-index="3"]').click();
  const thirdLyricSelection = await nativePage.evaluate(() => ({
    startMs: window.__playerTest.getRingtonePickerState()?.startMs,
    endMs: window.__playerTest.getRingtonePickerState()?.endMs
  }));
  assert.deepEqual([thirdLyricSelection.startMs, thirdLyricSelection.endMs], [20000, 60000],
    'The third lyric click replaces the first pick and re-sorts both boundaries');

  await nativePage.locator('[data-ringtone-lyric-index="0"]').click();
  const fourthLyricSelection = await nativePage.evaluate(() => ({
    startMs: window.__playerTest.getRingtonePickerState()?.startMs,
    endMs: window.__playerTest.getRingtonePickerState()?.endMs,
    startLine: document.querySelector('#ringtone-range-lyrics .is-start')?.textContent,
    endLine: document.querySelector('#ringtone-range-lyrics .is-end')?.textContent
  }));
  assert.deepEqual([fourthLyricSelection.startMs, fourthLyricSelection.endMs], [0, 60000],
    'The fourth lyric click replaces the second pick and re-sorts both boundaries');
  assert.match(fourthLyricSelection.startLine, /第一句铃声歌词/);
  assert.match(fourthLyricSelection.endLine, /第四句铃声歌词/);
  await nativePage.waitForTimeout(260);
  const panelBeforeResize = await nativePage.locator('#ringtone-range-panel').evaluate(el => ({
    width: el.getBoundingClientRect().width,
    height: el.getBoundingClientRect().height
  }));
  const resizeBox = await nativePage.locator('#ringtone-range-resize').boundingBox();
  await nativePage.evaluate(({ x, y }) => {
    const target = document.getElementById('ringtone-range-resize');
    target.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, pointerId: 41, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y
    }));
    window.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true, pointerId: 41, pointerType: 'touch', isPrimary: true, buttons: 1,
      clientX: x + 80, clientY: y + 50
    }));
    window.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true, pointerId: 41, pointerType: 'touch', isPrimary: true, button: 0,
      clientX: x + 80, clientY: y + 50
    }));
  }, { x: resizeBox.x + resizeBox.width / 2, y: resizeBox.y + resizeBox.height / 2 });
  await nativePage.waitForTimeout(120);
  const resizedPanel = await nativePage.locator('#ringtone-range-panel').evaluate(el => ({
    width: el.getBoundingClientRect().width,
    height: el.getBoundingClientRect().height,
    widthVar: el.style.getPropertyValue('--ringtone-panel-width'),
    heightVar: el.style.getPropertyValue('--ringtone-panel-height'),
    computedWidth: getComputedStyle(el).width,
    computedHeight: getComputedStyle(el).height,
    transform: getComputedStyle(el).transform,
    backdropClass: el.parentElement.className,
    resizeState: window.__playerTest.getRingtonePickerState()?.resize
  }));
  assert.ok(resizedPanel.width > panelBeforeResize.width + 20,
    `Dragging the size control expands the ringtone picker: ${JSON.stringify({ before: panelBeforeResize, after: resizedPanel })}`);
  assert.ok(resizedPanel.height > panelBeforeResize.height + 20,
    'Dragging the size control also expands the ringtone picker height');
  await nativePage.locator('#ringtone-range-exit').click();
  assert.equal(await nativePage.locator('#ringtone-range-backdrop').getAttribute('aria-hidden'), 'true',
    'Exit closes the floating ringtone picker');
  await nativePage.evaluate(async () => {
    const t = window.__playerTest;
    await t.openRingtoneRangePicker({
      uid: 'ringtone-local-2',
      source: 'local',
      title: '区间铃声确认',
      nativeUri: 'content://media/ringtone-test-2.mp3'
    });
    const picker = t.getRingtonePickerState();
    const emptyLyrics = document.getElementById('ringtone-range-lyrics').textContent;
    picker.startMs = 15000;
    picker.endMs = 45000;
    t.renderRingtoneRangePicker();
    return emptyLyrics;
  });
  assert.match(await nativePage.evaluate(() => document.getElementById('ringtone-range-lyrics').textContent),
    /未获取到歌词/);
  await nativePage.locator('#ringtone-range-confirm').click();
  await nativePage.waitForFunction(() => window.__ringtoneCalls.length === 1);
  const ringtoneCall = await nativePage.evaluate(() => window.__ringtoneCalls[0]);
  assert.equal(ringtoneCall.uri, 'content://media/ringtone-test-2.mp3');
  assert.deepEqual([ringtoneCall.startMs, ringtoneCall.endMs], [15000, 45000]);
  assert.equal(ringtoneCall.replaceRingtoneUri, '',
    'The first generated ringtone needs no previous local clip replacement');
  assert.deepEqual(ringtoneCall.replaceRingtoneUris, []);
  assert.equal(await nativePage.locator('#ringtone-range-backdrop').getAttribute('aria-hidden'), 'true');
  assert.match(await nativePage.locator('#toast').textContent(), /已设为来电铃声/);
  await nativePage.evaluate(async () => {
    const t = window.__playerTest;
    const track = {
      uid: 'ringtone-fallback',
      source: 'local',
      title: '保留旧铃声测试',
      nativeUri: 'content://media/ringtone-fallback.mp3',
      ringtoneUri: 'content://media/previous-ringtone.m4a',
      ringtoneCopyUris: [
        'content://media/previous-ringtone.m4a',
        'content://media/older-ringtone.m4a',
        'content://media/oldest-ringtone.m4a'
      ]
    };
    window.__ringtoneFallbackTrack = track;
    window.__ringtoneApplied = false;
    window.__ringtoneVerified = false;
    await t.openRingtoneRangePicker(track);
    const picker = t.getRingtonePickerState();
    picker.startMs = 10000;
    picker.endMs = 40000;
    t.renderRingtoneRangePicker();
  });
  await nativePage.locator('#ringtone-range-confirm').click();
  await nativePage.waitForFunction(() => window.__ringtoneCalls.length === 2);
  const fallbackRingtone = await nativePage.evaluate(() => ({
    call: window.__ringtoneCalls.at(-1),
    track: window.__playerTest.serializeTrack(window.__ringtoneFallbackTrack),
    toast: document.getElementById('toast').textContent
  }));
  assert.equal(fallbackRingtone.call.replaceRingtoneUri, 'content://media/previous-ringtone.m4a');
  assert.deepEqual(fallbackRingtone.call.replaceRingtoneUris, [
    'content://media/previous-ringtone.m4a',
    'content://media/older-ringtone.m4a',
    'content://media/oldest-ringtone.m4a'
  ]);
  assert.equal(fallbackRingtone.track.ringtoneUri, 'content://media/generated-ringtone-2.m4a');
  assert.deepEqual(fallbackRingtone.track.ringtoneCopyUris, [
    'content://media/generated-ringtone-2.m4a',
    ...fallbackRingtone.call.replaceRingtoneUris
  ], 'All unapplied ringtone copies remain associated across repeated attempts');
  assert.match(fallbackRingtone.toast, /系统未确认应用/);
  await nativePage.evaluate(async () => {
    window.__ringtoneApplied = true;
    window.__ringtoneVerified = false;
    await window.__playerTest.openRingtoneRangePicker(window.__ringtoneFallbackTrack);
  });
  await nativePage.locator('#ringtone-range-confirm').click();
  await nativePage.waitForFunction(() => window.__ringtoneCalls.length === 3);
  assert.match(await nativePage.locator('#toast').textContent(), /系统未确认应用/,
    'A written setting without a verified playable default never displays success');
  const repeatedCopies = await nativePage.evaluate(() => window.__ringtoneFallbackTrack.ringtoneCopyUris);
  assert.equal(repeatedCopies.length, 5, 'Repeated unsuccessful applications do not lose older copies');
  await nativePage.evaluate(() => window.__playerTest.openLocalDeleteDialog(
    window.__ringtoneFallbackTrack, 'playlists'
  ));
  await nativePage.locator('#local-delete-ringtone').click();
  await nativePage.waitForFunction(() => window.__deleteRingtoneCalls.length === 5);
  assert.deepEqual(await nativePage.evaluate(() => window.__deleteRingtoneCalls.map(call => call.uri)),
    repeatedCopies, 'Deleting a ringtone cleans every retained copy exactly once');
  assert.equal(await nativePage.evaluate(() => window.__ringtoneFallbackTrack.ringtoneCopyUris), undefined);
  await nativePage.evaluate(() => {
    window.__deleteRingtoneCalls = [];
    window.__ringtoneApplied = true;
    window.__ringtoneVerified = true;
  });
  const persistedRingtone = await nativePage.evaluate(() => window.__playerTest.serializeTrack({
    uid: 'ringtone-persistence',
    source: 'local',
    title: '铃声关联测试',
    nativeUri: 'content://media/ringtone-persistence.mp3',
    ringtoneUri: 'content://media/ringtone-persistence.m4a',
    ringtoneCopyUris: ['content://media/ringtone-persistence.m4a', 'content://media/old-copy.m4a'],
    ringtoneStartMs: 15000,
    ringtoneEndMs: 45000
  }));
  assert.deepEqual(
    [persistedRingtone.ringtoneUri, persistedRingtone.ringtoneStartMs, persistedRingtone.ringtoneEndMs],
    ['content://media/ringtone-persistence.m4a', 15000, 45000],
    'Generated ringtone metadata stays attached to the local song across saves'
  );
  assert.deepEqual(persistedRingtone.ringtoneCopyUris, [
    'content://media/ringtone-persistence.m4a', 'content://media/old-copy.m4a'
  ], 'Retained ringtone copies survive serialization');

  const localDeleteUi = await nativePage.evaluate(() => {
    const t = window.__playerTest;
    document.querySelectorAll('.playlist-tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.tab === 'playlists');
    });
    const track = {
      uid: 'delete-local-track',
      source: 'local',
      title: '待删除本地歌曲',
      artist: '测试歌手',
      nativeUri: 'content://media/delete-local.mp3',
      localFileName: 'delete-local.mp3',
      ringtoneUri: 'content://media/generated-delete-ringtone.m4a'
    };
    t.state.playlists = [{ id: 'delete-local-list', name: '本地歌曲', tracks: [track] }];
    t.state.selectedPlaylistId = 'delete-local-list';
    t.state.playContext = { type: 'playlist', index: 0, playlistId: 'delete-local-list' };
    t.state.searchResults = [];
    t.state.favorites = [];
    t.openTrackActions(track);
    const ringtoneVisible = !document.getElementById('sheet-ringtone').hidden;
    const deleteLabel = document.querySelector('#sheet-remove span').textContent;
    document.getElementById('sheet-remove').click();
    return {
      ringtoneVisible,
      deleteLabel,
      modalVisible: document.getElementById('local-delete-modal').classList.contains('show'),
      fileDeleteEnabled: !document.getElementById('local-delete-with-file').disabled,
      ringtoneDeleteVisible: !document.getElementById('local-delete-ringtone').hidden,
      fileHint: document.getElementById('local-delete-file-hint').textContent
    };
  });
  assert.equal(localDeleteUi.ringtoneVisible, true);
  assert.equal(localDeleteUi.deleteLabel, '删除本地歌曲');
  assert.equal(localDeleteUi.modalVisible, true);
  assert.equal(localDeleteUi.fileDeleteEnabled, true,
    'Local tracks offer an explicit option to delete the phone file');
  assert.equal(localDeleteUi.ringtoneDeleteVisible, true,
    'Local tracks expose a separate generated-ringtone delete action');
  assert.match(localDeleteUi.fileHint, /铃声副本/,
    'Deleting a local file also discloses that its generated ringtone will be removed');
  await nativePage.locator('#local-delete-ringtone').click();
  await nativePage.waitForFunction(() => window.__deleteRingtoneCalls.length === 1);
  const ringtoneDeleteResult = await nativePage.evaluate(() => {
    const track = window.__playerTest.state.playlists[0].tracks[0];
    return {
      call: window.__deleteRingtoneCalls[0],
      fileDeleteCalls: window.__deleteLocalCalls.length,
      playlistSizes: window.__playerTest.state.playlists.map(playlist => playlist.tracks.length),
      ringtoneUri: track.ringtoneUri,
      ringtoneStartMs: track.ringtoneStartMs,
      modalVisible: document.getElementById('local-delete-modal').classList.contains('show')
    };
  });
  assert.deepEqual(ringtoneDeleteResult.call, {
    uri: 'content://media/generated-delete-ringtone.m4a'
  });
  assert.equal(ringtoneDeleteResult.fileDeleteCalls, 0,
    'Deleting only the ringtone copy never removes the source song');
  assert.deepEqual(ringtoneDeleteResult.playlistSizes, [1]);
  assert.equal(ringtoneDeleteResult.ringtoneUri, undefined);
  assert.equal(ringtoneDeleteResult.ringtoneStartMs, undefined);
  assert.equal(ringtoneDeleteResult.modalVisible, false);
  await nativePage.evaluate(() => {
    const t = window.__playerTest;
    const track = t.state.playlists[0].tracks[0];
    Object.assign(track, {
      ringtoneUri: 'content://media/generated-delete-ringtone.m4a',
      ringtoneStartMs: 12000,
      ringtoneEndMs: 42000
    });
    t.openLocalDeleteDialog(track, 'playlists');
  });
  await nativePage.locator('#local-delete-with-file').click();
  await nativePage.waitForFunction(() => window.__deleteLocalCalls.length === 1);
  const localDeleteResult = await nativePage.evaluate(() => ({
    call: window.__deleteLocalCalls[0],
    playlistSizes: window.__playerTest.state.playlists.map(playlist => playlist.tracks.length),
    modalVisible: document.getElementById('local-delete-modal').classList.contains('show')
  }));
  assert.deepEqual(localDeleteResult.call, {
    uri: 'content://media/delete-local.mp3',
    ringtoneUri: 'content://media/generated-delete-ringtone.m4a'
  });
  assert.deepEqual(localDeleteResult.playlistSizes, [0]);
  assert.equal(localDeleteResult.modalVisible, false);
  const nativeEndChecks = await nativePage.evaluate(() => {
    const t = window.__playerTest;
    const current = t.state.currentTrack;
    t.state.favorites = [current];
    t.state.playContext = { type: 'favorites', index: 0 };
    t.state.playMode = 'single';
    t.state.nativeEndHandled = false;
    const payload = {
      trackUid: current.uid, title: current.title, artist: current.artist,
      playing: false, position: 120000, duration: 120000
    };
    t.onNativePlaybackState(payload);
    const atDuration = { ...window.__nativeTransportCalls };
    t.onNativePlaybackState({ ...payload, title: 'Previous track', ended: true });
    const staleTrack = { ...window.__nativeTransportCalls };
    t.onNativePlaybackState({ ...payload, ended: true });
    t.onNativePlaybackState(payload);
    t.onNativePlaybackState({ ...payload, ended: true });
    t.dom.audio.dispatchEvent(new Event('ended'));
    return { atDuration, staleTrack, afterEnded: window.__nativeTransportCalls };
  });
  assert.deepEqual(nativeEndChecks.atDuration, { pause: 0, resume: 0, seek: 0 },
    'A position equal to duration does not infer an ended event');
  assert.deepEqual(nativeEndChecks.staleTrack, nativeEndChecks.atDuration);
  assert.deepEqual(nativeEndChecks.afterEnded, { pause: 0, resume: 1, seek: 1 },
    'Duplicate native ended states and inactive HTML audio cannot advance playback twice');
  console.log('PASS native queue ownership, track handoff, and single ended authority');
  await nativeContext.close();
  console.log('PASS native layout excluded from desktop cover sizing and two-state lyric bridge');

  const filePage = await context.newPage();
  filePage.on('pageerror', error => errors.push(error.message));
  await filePage.route('https://u.y.qq.com/**', async route => {
    const requestUrl = new URL(route.request().url());
    const callback = requestUrl.searchParams.get('callback');
    const data = JSON.parse(requestUrl.searchParams.get('data'));
    qqJsonpRequests.push({
      method: route.request().method(),
      format: requestUrl.searchParams.get('format'),
      callback,
      data
    });
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript; charset=utf-8',
      body: `${callback}(${JSON.stringify({ code: 0, received: data.req.method })})`
    });
  });
  await filePage.addInitScript(() => {
    window.__MUSIC_SQUARE_TEST_BRIDGE__ = true;
  });
  await filePage.goto(pathToFileURL(resolve(root, 'index.html')).href);
  await filePage.waitForFunction(() => document.body.dataset.materialStyle);
  await filePage.evaluate(() => document.querySelector('#import-netease-btn').click());
  assert.equal(await filePage.locator('#playlist-import-modal').isVisible(), true);
  await filePage.locator('#playlist-import-cancel').click();
  assert.equal(await filePage.locator('#playlist-import-modal').isVisible(), false);
  await filePage.locator('#playlist-settings-btn').click();
  await filePage.locator('#lyrics-font-slider').evaluate(el => {
    el.value = '27';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await filePage.reload();
  await filePage.waitForFunction(() => document.documentElement.style.getPropertyValue('--app-font-scale') === '1.5');
  assert.equal(await filePage.locator('#lyrics-font-slider').inputValue(), '27');
  const qqPayload = {
    comm: { ct: '24', cv: '0' },
    req: {
      module: 'music.adaptor.SearchAdaptor',
      method: 'do_search_v2',
      param: { query: '晴天', search_type: 0, page_num: 1, num_per_page: 20 }
    }
  };
  const qqJsonpResponse = await filePage.evaluate(config =>
    window.__playerTest.musicFreeHostRequest(config), {
    url: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(qqPayload)
  });
  assert.deepEqual(JSON.parse(qqJsonpResponse.body), {
    code: 0,
    received: 'do_search_v2'
  });
  assert.equal(qqJsonpRequests.length, 1);
  assert.equal(qqJsonpRequests[0].method, 'GET');
  assert.equal(qqJsonpRequests[0].format, 'jsonp');
  assert.match(qqJsonpRequests[0].callback, /^__musicsquare_musicfree_jsonp_/);
  assert.deepEqual(qqJsonpRequests[0].data, qqPayload,
    'QQ browser searches convert the POST payload to a GET JSONP request');
  await filePage.evaluate(proxyBase => {
    window.MUSICFREE_CORS_PROXIES = [`${proxyBase}/cors-proxy?url={url}`];
  }, url);
  const proxyResponse = await filePage.evaluate(() =>
    window.__playerTest.musicFreeHostRequest({
      url: 'https://source.example/search?q=a%26b',
      method: 'GET'
    })
  );
  assert.deepEqual(JSON.parse(proxyResponse.body), { ok: true });
  assert.deepEqual(proxyRequests.at(-1), {
    target: 'https://source.example/search?q=a%26b',
    method: 'GET'
  }, 'file:// MusicFree GET requests are forwarded through the configured CORS proxy');
  assert.deepEqual(errors, []);
  console.log('PASS original file URL reload, settings persistence, and MusicFree CORS proxy');
} catch (error) {
  console.error('Browser errors:', errors);
  throw error;
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
}
