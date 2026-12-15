import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, extname } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, '.qa-mobile-controls');
await mkdir(output, { recursive: true });

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.xz': 'application/octet-stream'
};
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!file.startsWith(root + '\\') && !file.startsWith(root + '/')) throw new Error('bad path');
    response.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
    response.end(await readFile(file));
  } catch {
    response.writeHead(404).end('Not found');
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
});
const errors = [];
const newPage = async ({ mobile, compact }) => {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce'
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::/.test(message.text())) {
      errors.push(message.text());
    }
  });
  await page.addInitScript(compact => {
    localStorage.setItem('musicsquare-app-settings-v1', JSON.stringify({ compactHome: compact }));
    localStorage.setItem('pikachu-music-library-v1', JSON.stringify({
      playlists: [{ id: 'pl-a', name: '测试歌单', tracks: [] }],
      favorites: []
    }));
  }, Boolean(compact));
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.dataset.materialStyle);
  await page.waitForTimeout(350);
  return page;
};

try {
  // 1. Non-compact home on mobile: filter picker opens above the bottom dock and shows every source.
  const mobile = await newPage({ mobile: true, compact: false });
  assert.equal(await mobile.locator('#search-sources-toggle').isVisible(), true,
    'Non-compact mobile still exposes the source filter toggle');
  await mobile.locator('#search-sources-toggle').click();
  await mobile.waitForFunction(() => document.querySelector('#dock-search-slot')?.classList.contains('sources-open'));
  const mobileSources = await mobile.evaluate(() => {
    const rect = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
    const row = document.querySelector('#dock-search-slot .source-row');
    const searchRow = document.querySelector('#dock-search-slot .search-row');
    return {
      innerWidth,
      innerHeight,
      row: rect(row),
      searchRow: rect(searchRow),
      chips: [...row.querySelectorAll('.source-chip')].map(el => ({ text: el.innerText.trim(), ...rect(el) })),
      importButton: rect(row.querySelector('.musicfree-source-import')),
      bodyScrollWidth: document.documentElement.scrollWidth,
      display: getComputedStyle(row).display
    };
  });
  assert.equal(mobileSources.display, 'flex');
  assert.equal(mobileSources.chips.length, 5, 'All five search sources are present');
  assert.deepEqual(mobileSources.chips.map(item => item.text), ['网易云', 'QQ', '酷我', 'JOOX', 'MusicFree']);
  for (const item of [...mobileSources.chips, mobileSources.importButton]) {
    assert.ok(item.x >= 0 && item.right <= mobileSources.innerWidth,
      `${item.text || 'import'} is inside the horizontal viewport: ${JSON.stringify(item)}`);
    assert.ok(item.y >= 0 && item.bottom <= mobileSources.innerHeight,
      `${item.text || 'import'} is fully visible vertically on mobile: ${JSON.stringify(item)}`);
  }
  assert.ok(mobileSources.row.bottom <= mobileSources.searchRow.y,
    `Source picker opens above the dock search row (${mobileSources.row.bottom} <= ${mobileSources.searchRow.y})`);
  assert.equal(mobileSources.bodyScrollWidth, mobileSources.innerWidth, 'No horizontal page overflow');
  await mobile.screenshot({ path: resolve(output, 'mobile-noncompact-sources.png') });
  await mobile.locator('#search-sources-toggle').click();
  console.log('PASS mobile non-compact source picker shows all five sources inside the viewport');

  // 2. Desktop non-compact: picker also opens upward, no clipping.
  const desktop = await newPage({ mobile: false, compact: false });
  await desktop.locator('#search-sources-toggle').click();
  await desktop.waitForFunction(() => document.querySelector('#dock-search-slot')?.classList.contains('sources-open'));
  const desktopSources = await desktop.evaluate(() => {
    const rect = el => { const r = el.getBoundingClientRect(); return { y: Math.round(r.y), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
    const row = document.querySelector('#dock-search-slot .source-row');
    return {
      innerHeight,
      innerWidth,
      row: rect(row),
      searchRow: rect(document.querySelector('#dock-search-slot .search-row')),
      chips: [...row.querySelectorAll('.source-chip')].map(el => ({ text: el.innerText.trim(), ...rect(el) })),
      importButton: rect(row.querySelector('.musicfree-source-import'))
    };
  });
  assert.equal(desktopSources.chips.length, 5);
  for (const item of [...desktopSources.chips, desktopSources.importButton]) {
    assert.ok(item.y >= 0 && item.bottom <= desktopSources.innerHeight,
      `${item.text || 'import'} is fully visible on desktop: ${JSON.stringify(item)}`);
  }
  assert.ok(desktopSources.row.bottom <= desktopSources.searchRow.y,
    'Desktop non-compact source picker also opens above the dock row');
  await desktop.screenshot({ path: resolve(output, 'desktop-noncompact-sources.png') });
  await desktop.close();
  console.log('PASS desktop non-compact source picker stays above the dock and fully visible');

  // 3. Compact home: plain text search action (no fill, glow, or shadow) and complete source picker.
  const compact = await newPage({ mobile: true, compact: true });
  assert.equal(await compact.locator('#dock-search-toggle').isVisible(), true);
  await compact.locator('#dock-search-toggle').click();
  await compact.waitForFunction(() => {
    const host = document.getElementById('compact-search-host');
    return host && !host.hidden && host.querySelector('.search-row');
  });
  await compact.locator('#search-input').fill('测试文字');
  await compact.waitForTimeout(250);
  const compactState = await compact.evaluate(() => {
    const host = document.getElementById('compact-search-host');
    const button = host.querySelector('.search-row .btn');
    const style = getComputedStyle(button);
    const input = document.getElementById('search-input');
    const inputStyle = getComputedStyle(input);
    const prefix = host.querySelector('.search-prefix');
    const prefixStyle = getComputedStyle(prefix.querySelector('.icon') || prefix);
    const dockSearch = document.getElementById('dock-search-toggle');
    const dockStyle = getComputedStyle(dockSearch.querySelector('.icon') || dockSearch);
    return {
      hostHidden: host.hidden,
      buttonText: button.innerText.trim(),
      buttonColor: style.color,
      backgroundImage: style.backgroundImage,
      backgroundColor: style.backgroundColor,
      boxShadow: style.boxShadow,
      textShadow: style.textShadow,
      filter: style.filter,
      borderStyle: style.borderStyle,
      borderWidth: style.borderWidth,
      inputValue: input.value,
      inputColor: inputStyle.color,
      inputFillColor: inputStyle.webkitTextFillColor || inputStyle.getPropertyValue('-webkit-text-fill-color'),
      caretColor: inputStyle.caretColor,
      prefixColor: prefixStyle.color,
      prefixTextShadow: prefixStyle.textShadow,
      dockSearchColor: dockStyle.color
    };
  });
  assert.equal(compactState.hostHidden, false);
  assert.equal(compactState.buttonText, '搜索');
  assert.equal(compactState.backgroundImage, 'none', 'Compact search action has no gradient/pill background');
  assert.equal(compactState.backgroundColor, 'rgba(0, 0, 0, 0)', 'Compact search action has a transparent background');
  assert.equal(compactState.boxShadow, 'none', 'Compact search action has no glow or shadow');
  assert.equal(compactState.textShadow, 'none', 'Compact search action has no text glow');
  assert.equal(compactState.filter, 'none', 'Compact search action has no glow filter');
  assert.equal(compactState.borderWidth, '0px', 'Compact search action has no border');
  assert.equal(compactState.inputValue, '测试文字');
  assert.equal(compactState.inputColor, 'rgb(0, 0, 0)',
    'Compact search input text is black and readable on the light row');
  assert.equal(compactState.caretColor, 'rgb(0, 0, 0)', 'Compact search caret is black');
  assert.equal(compactState.prefixTextShadow, 'none', 'Compact search icon has no yellow glow');
  assert.equal(compactState.prefixColor, compactState.dockSearchColor,
    `Compact search icon matches the dock search button color (${compactState.prefixColor})`);
  assert.notEqual(compactState.prefixColor, 'rgb(255, 221, 85)',
    'Compact search icon no longer uses the yellow accent-strong color');
  console.log('PASS compact search input text is black and its icon matches the dock search button color');
  await compact.locator('#search-sources-toggle').click();
  await compact.waitForFunction(() => document.getElementById('compact-search-host').classList.contains('sources-open'));
  const compactSources = await compact.evaluate(() => {
    const rect = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
    const row = document.querySelector('#compact-search-host .source-row');
    return {
      innerWidth,
      innerHeight,
      chips: [...row.querySelectorAll('.source-chip')].map(el => ({ text: el.innerText.trim(), ...rect(el) })),
      importButton: rect(row.querySelector('.musicfree-source-import'))
    };
  });
  assert.equal(compactSources.chips.length, 5);
  for (const item of [...compactSources.chips, compactSources.importButton]) {
    assert.ok(item.x >= 0 && item.right <= compactSources.innerWidth &&
      item.y >= 0 && item.bottom <= compactSources.innerHeight,
      `Compact picker item ${item.text || 'import'} is fully visible: ${JSON.stringify(item)}`);
  }
  await compact.screenshot({ path: resolve(output, 'compact-plain-search-and-sources.png') });
  console.log('PASS compact search text has no background/glow/shadow and its source picker shows all five sources');

  // 4. In-playlist song search is only available for a concrete self-created playlist.
  const playlistPage = await newPage({ mobile: false, compact: false });
  const initialSearchState = await playlistPage.evaluate(() => ({
    tab: document.querySelector('.playlist-tab.active')?.dataset.tab || '',
    visible: Boolean(document.getElementById('playlist-song-search-btn')?.offsetParent),
    display: getComputedStyle(document.getElementById('playlist-song-search-btn')).display,
    inputHidden: document.getElementById('playlist-song-search-input').hidden
  }));
  assert.equal(initialSearchState.tab, 'results');
  assert.equal(initialSearchState.visible, false, 'Search results hide the playlist song search button');
  assert.equal(initialSearchState.display, 'none', 'Hidden search button is actually display:none');
  assert.equal(initialSearchState.inputHidden, true);
  await playlistPage.evaluate(() => {
    const t = window.__playerTest || {};
    state.favorites = [
      { uid: 'fav-search-a', title: '晴天', artist: '测试歌手', source: 'local' },
      { uid: 'fav-search-b', title: '夜曲', artist: '测试歌手', source: 'local' }
    ];
    state.playlists = [{
      id: 'pl-search',
      name: '歌单搜索测试',
      tracks: [
        { uid: 'pl-search-a', title: '晴天', artist: '测试歌手', source: 'local' },
        { uid: 'pl-search-b', title: '夜曲', artist: '测试歌手', source: 'local' }
      ]
    }];
    selectLibrary('favorites');
  });
  assert.equal(await playlistPage.locator('#playlist-song-search-btn').isVisible(), false,
    'Favorites are not a concrete playlist, so the search button stays hidden');
  assert.equal(await playlistPage.locator('#playlist-song-search-input').isVisible(), false);
  await playlistPage.evaluate(() => selectLibrary('playlist', 'pl-search'));
  assert.equal(await playlistPage.locator('#playlist-song-search-btn').isVisible(), true,
    'A concrete playlist exposes the in-playlist search button');
  await playlistPage.locator('#playlist-song-search-btn').click();
  await playlistPage.waitForFunction(() => !document.getElementById('playlist-song-search-input').hidden);
  await playlistPage.locator('#playlist-song-search-input').fill('夜曲');
  assert.equal(await playlistPage.locator('.playlist-list .track-item').count(), 1);
  assert.match(await playlistPage.locator('.playlist-list .track-item').textContent(), /夜曲/);
  assert.equal(await playlistPage.locator('#playlist-song-search-input').getAttribute('placeholder'), '搜索歌名');
  // Switching to favorites while the search field is open must hide both button and field.
  await playlistPage.evaluate(() => selectLibrary('favorites'));
  assert.equal(await playlistPage.locator('#playlist-song-search-btn').isVisible(), false,
    'Leaving the concrete playlist hides the search button');
  assert.equal(await playlistPage.locator('#playlist-song-search-input').isVisible(), false,
    'Leaving the concrete playlist closes the in-playlist search field');
  assert.equal(await playlistPage.locator('#playlist-song-search-btn').getAttribute('aria-expanded'), 'false');
  await playlistPage.evaluate(() => selectLibrary('results'));
  assert.equal(await playlistPage.locator('#playlist-song-search-btn').isVisible(), false,
    'Switching back to search results hides the playlist search button');
  // No playlists at all: even the playlist tab must not show the search button.
  await playlistPage.evaluate(() => {
    state.playlists = [];
    state.selectedPlaylistId = '';
    selectLibrary('playlists');
  });
  assert.equal(await playlistPage.locator('#playlist-song-search-btn').isVisible(), false,
    'With no playlists, the playlist song search button stays hidden');
  assert.equal(await playlistPage.locator('#playlist-song-search-input').isVisible(), false);
  await playlistPage.close();
  console.log('PASS in-playlist song search only appears for a concrete playlist, not results/favorites/no-playlist');

  // 5. Memory mode and its settings are gone; player falls back to the normal vinyl layout.
  const settingsAndPlayer = await newPage({ mobile: false, compact: false });
  const removed = await settingsAndPlayer.evaluate(() => ({
    gallery: Boolean(document.getElementById('memory-gallery')),
    galleryStage: Boolean(document.getElementById('memory-gallery-stage')),
    memorySettings: Boolean(document.getElementById('memory-mode-settings')),
    memoryPhotoButton: Boolean(document.getElementById('memory-photo-btn')),
    memoryPhotoInput: Boolean(document.getElementById('memory-photo-input')),
    playerModeButtons: document.querySelectorAll('[data-player-mode]').length,
    bodyMode: document.body.dataset.playerVisualMode ?? null
  }));
  assert.deepEqual(removed, {
    gallery: false,
    galleryStage: false,
    memorySettings: false,
    memoryPhotoButton: false,
    memoryPhotoInput: false,
    playerModeButtons: 0,
    bodyMode: null
  }, 'Memory-mode markup is fully removed');
  await settingsAndPlayer.locator('#playlist-settings-btn').click();
  await settingsAndPlayer.waitForFunction(() => document.getElementById('settings-modal')?.classList.contains('show'));
  const settingsText = await settingsAndPlayer.locator('#settings-modal').innerText();
  assert.doesNotMatch(settingsText, /回忆模式|回忆照片|播放器视觉模式/, 'Settings no longer expose memory-mode controls');
  await settingsAndPlayer.locator('#settings-close').click();
  await settingsAndPlayer.evaluate(() => { setPlayerStage(true); });
  await settingsAndPlayer.waitForFunction(() => document.body.dataset.view === 'player');
  const playerState = await settingsAndPlayer.evaluate(() => ({
    view: document.body.dataset.view,
    visualMode: document.body.dataset.playerVisualMode ?? null,
    mainDisplay: getComputedStyle(document.querySelector('.player-main')).display,
    mainColumns: getComputedStyle(document.querySelector('.player-main')).gridTemplateColumns,
    lyricsDisplay: getComputedStyle(document.querySelector('.lyrics-container')).display,
    gallery: Boolean(document.getElementById('memory-gallery'))
  }));
  assert.equal(playerState.view, 'player');
  assert.equal(playerState.visualMode, null);
  assert.equal(playerState.gallery, false);
  assert.notEqual(playerState.mainDisplay, 'grid', 'Player uses the default non-memory layout');
  assert.notEqual(playerState.lyricsDisplay, 'none', 'Lyrics remain visible in the default player layout');
  await settingsAndPlayer.close();
  console.log('PASS memory mode and related settings are removed; player uses the default layout');

  if (errors.length) throw new Error(`Browser errors: ${errors.join(' | ')}`);
  console.log('PASS mobile source picker, compact plain search, and memory-mode removal');
} finally {
  await browser.close();
  server.close();
}
