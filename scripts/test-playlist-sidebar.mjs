import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, extname } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, '.qa-playlist-sidebar');
await mkdir(output, { recursive: true });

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
  const pathname = new URL(request.url, 'http://localhost').pathname;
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
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) {
      errors.push(message.text());
    }
  });
  await page.addInitScript(() => {
    window.__MUSIC_SQUARE_TEST_BRIDGE__ = true;
    localStorage.setItem('six-days-license-session-v1', JSON.stringify({
      hash: '555270e139c54622721de2bf6d2ac89014a3d3376a97c14bbe0110abfc9723cf'
    }));
    if (localStorage.getItem('pikachu-music-library-v1')) return;
    const now = Date.now();
    const tracks = Array.from({ length: 20 }, (_, index) => ({
      uid: `seed-${index}`,
      source: ['netease', 'qq', 'kuwo', 'joox', 'musicfree'][index % 5],
      title: `测试歌曲 ${index + 1}`,
      artist: '测试歌手',
      album: '测试专辑',
      duration: 240,
      displayIndex: index + 1,
      playlistAddedAt: now - (20 - index) * 60000
    }));
    localStorage.setItem('pikachu-music-library-v1', JSON.stringify({
      playlists: [
        { id: 'pl-a', name: '通勤歌单', tracks: tracks.slice(0, 8) },
        { id: 'pl-b', name: '夜间循环', tracks: tracks.slice(8, 16) },
        { id: 'pl-c', name: '一个名字非常非常长的歌单用来测试截断和符号位置', tracks: tracks.slice(0, 3) }
      ],
      favorites: tracks.slice(0, 5)
    }));
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() =>
    document.body.dataset.materialStyle && document.getElementById('playlist-tree')?.children.length
  );

  assert.equal(await page.locator('.layout').evaluate(el => el.classList.contains('show-library')), false,
    'Sidebar starts collapsed');

  // Sidebar import actions correspond to the five search sources plus local import.
  await page.locator('#library-toggle-btn').click();
  await page.waitForFunction(() => document.querySelector('.layout').classList.contains('show-library'));
  await page.locator('#library-import-toggle').click();
  const importLabels = await page.locator('#library-import-actions .import-label').allTextContents();
  for (const label of ['网易云歌单', 'QQ 音乐歌单', '酷我歌单', 'JOOX 歌单', 'MusicFree 歌单']) {
    assert.ok(importLabels.includes(label), `Import menu lists ${label}`);
  }
  await page.locator('#library-import-toggle').click();

  // Selecting a playlist moves +, delete, and playlist tools into the sidebar.
  await page.locator('.playlist-tree-row[data-playlist-id="pl-a"]').click();
  await page.waitForFunction(() =>
    !document.getElementById('playlist-command-toolbar').hidden &&
    document.getElementById('playlist-header-select').value === 'pl-a'
  );
  const commandPlacement = await page.evaluate(() => {
    const toolbar = document.getElementById('playlist-command-toolbar');
    const center = document.getElementById('library-command-center');
    const sidebar = document.querySelector('.search-panel');
    const rightPanel = document.querySelector('.playlist-panel');
    const ids = ['add-current-btn', 'delete-playlist-btn', 'playlist-bulk-toggle'];
    return {
      inSidebar: center.contains(toolbar),
      buttonsInSidebar: ids.every(id => center.contains(document.getElementById(id))),
      buttonsInRightPanel: ids.some(id => rightPanel.contains(document.getElementById(id))),
      visible: ids.every(id => {
        const rect = document.getElementById(id).getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }),
      oldRowExists: Boolean(document.getElementById('playlist-select-row')),
      toolbarWidth: toolbar.getBoundingClientRect().width,
      sidebarWidth: sidebar.getBoundingClientRect().width,
      bulkInSidebar: center.contains(document.getElementById('bulk-selection-toolbar')),
      activeRow: document.querySelector('.playlist-tree-row.active')?.dataset.playlistId || ''
    };
  });
  assert.equal(commandPlacement.inSidebar, true, 'Playlist command toolbar lives in the sidebar');
  assert.equal(commandPlacement.buttonsInSidebar, true, '+ / delete / playlist tools are in the sidebar');
  assert.equal(commandPlacement.buttonsInRightPanel, false, 'Playlist commands are no longer in the right panel');
  assert.equal(commandPlacement.visible, true, 'Playlist commands are visible for the selected playlist');
  assert.equal(commandPlacement.oldRowExists, false, 'Old right-panel control row removed');
  assert.equal(commandPlacement.bulkInSidebar, true, 'Multi-select toolbar shares the sidebar');
  assert.ok(commandPlacement.toolbarWidth <= commandPlacement.sidebarWidth,
    `Playlist commands fit the sidebar (${commandPlacement.toolbarWidth} <= ${commandPlacement.sidebarWidth})`);
  assert.equal(commandPlacement.activeRow, 'pl-a');
  await page.screenshot({ path: resolve(output, 'sidebar-playlist-commands.png') });

  // Direct playlist selection lives in the list header, with its chevron hugging the name.
  const headerLayout = async () => page.evaluate(() => {
    const select = document.getElementById('playlist-header-select');
    const wrap = select.closest('.playlist-title-select-wrap');
    const chevron = wrap?.querySelector('.playlist-select-chevron');
    const actions = select.closest('.panel-header')?.querySelector('.playlist-header-actions');
    const selectRect = select.getBoundingClientRect();
    const chevronRect = chevron.getBoundingClientRect();
    const actionsRect = actions.getBoundingClientRect();
    const label = select.options[select.selectedIndex]?.textContent || '';
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const style = getComputedStyle(select);
    context.font = `${style.fontStyle !== 'normal' ? style.fontStyle + ' ' : ''}${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return {
      value: select.value,
      label,
      width: Math.round(selectRect.width),
      textWidth: Math.round(context.measureText(label).width),
      chevronGap: Math.round(chevronRect.x - selectRect.right),
      chevronRight: Math.round(chevronRect.right),
      actionsLeft: Math.round(actionsRect.left),
      wrapOverflow: wrap.scrollWidth > wrap.clientWidth + 1,
      activeRow: document.querySelector('.playlist-tree-row.active')?.dataset.playlistId || ''
    };
  });
  let layout = await headerLayout();
  assert.equal(layout.value, 'pl-a');
  assert.equal(layout.label, '通勤歌单');
  assert.equal(layout.activeRow, 'pl-a', 'Selected playlist stays highlighted in the tree');
  assert.ok(layout.chevronGap >= 0 && layout.chevronGap <= 6,
    `Chevron hugs the playlist name (${layout.chevronGap}px gap)`);
  assert.ok(layout.width >= layout.textWidth - 2 && layout.width <= layout.textWidth + 16,
    `Selector width follows the selected name (${layout.width} vs ${layout.textWidth})`);
  assert.ok(layout.chevronRight <= layout.actionsLeft, 'Selector does not collide with header actions');
  assert.equal(layout.wrapOverflow, false);

  await page.locator('#playlist-header-select').selectOption('pl-b');
  await page.waitForFunction(() =>
    document.getElementById('playlist-header-select').value === 'pl-b' &&
    document.querySelector('.playlist-tree-row.active')?.dataset.playlistId === 'pl-b'
  );
  layout = await headerLayout();
  assert.equal(layout.label, '夜间循环');
  assert.equal(layout.activeRow, 'pl-b', 'Direct selection keeps the matching tree row active');
  assert.ok(layout.chevronGap >= 0 && layout.chevronGap <= 6);

  await page.locator('#playlist-header-select').selectOption('pl-c');
  await page.waitForFunction(() =>
    document.getElementById('playlist-header-select').value === 'pl-c' &&
    document.querySelector('.playlist-tree-row.active')?.dataset.playlistId === 'pl-c'
  );
  await page.waitForTimeout(500);
  layout = await headerLayout();
  assert.equal(layout.value, 'pl-c');
  assert.equal(layout.label, '一个名字非常非常长的歌单用来测试截断和符号位置');
  // Allow the sidebar/panel width transition to finish before asserting the expanded selector box.
  assert.ok(layout.width > 160, 'Long playlist names expand the selector instead of staying fixed width');
  assert.ok(layout.chevronRight <= layout.actionsLeft, 'Long playlist name still fits the header');
  assert.ok(layout.actionsLeft >= layout.chevronRight);
  await page.screenshot({ path: resolve(output, 'long-playlist-selector.png') });

  // Playlist tools expand inside the sidebar.
  await page.locator('#playlist-bulk-toggle').click();
  await page.waitForFunction(() => !document.getElementById('playlist-bulk-actions').hidden);
  const expandedTools = await page.evaluate(() => {
    const actions = document.getElementById('playlist-bulk-actions');
    const center = document.getElementById('library-command-center');
    const rects = [...actions.querySelectorAll('button')].map(button => button.getBoundingClientRect());
    return {
      inSidebar: center.contains(actions),
      buttonsVisible: rects.every(rect => rect.width > 0 && rect.height > 0),
      statusInSidebar: center.contains(document.getElementById('playlist-bulk-status'))
    };
  });
  assert.equal(expandedTools.inSidebar, true, 'Playlist tools expand in the sidebar');
  assert.equal(expandedTools.buttonsVisible, true);
  assert.equal(expandedTools.statusInSidebar, true);
  await page.screenshot({ path: resolve(output, 'playlist-tools-expanded.png') });
  await page.locator('#playlist-bulk-toggle').click();

  // Adding the current song keeps the selected playlist and sidebar commands stable.
  const addResult = await page.evaluate(async () => {
    const selected = state.playlists.find(playlist => playlist.id === 'pl-c');
    const before = selected.tracks.length;
    state.currentTrack = { uid: 'current-song', source: 'netease', title: '当前歌曲', artist: '测试歌手' };
    document.getElementById('add-current-btn').click();
    await new Promise(resolve => requestAnimationFrame(resolve));
    return {
      added: selected.tracks.length - before,
      lastUid: selected.tracks.at(-1)?.uid,
      header: document.getElementById('playlist-header-select').value,
      activeRow: document.querySelector('.playlist-tree-row.active')?.dataset.playlistId || '',
      commandVisible: !document.getElementById('playlist-command-toolbar').hidden
    };
  });
  assert.equal(addResult.added, 1);
  assert.equal(addResult.lastUid, 'current-song');
  assert.equal(addResult.header, 'pl-c');
  assert.equal(addResult.activeRow, 'pl-c');
  assert.equal(addResult.commandVisible, true);

  // Multi-select still works from the sidebar and keeps the chosen tracks.
  await page.locator('#selection-toggle-btn').click();
  await page.waitForFunction(() => document.getElementById('selection-count').textContent === '已选 0');
  await page.locator('.playlist-list .track-item').first().click();
  await page.waitForFunction(() => document.getElementById('selection-count').textContent === '已选 1');
  const selectedAfterClick = await page.evaluate(() => ({
    count: document.getElementById('selection-count').textContent,
    checked: document.querySelector('.track-select-checkbox')?.checked,
    activeRow: document.querySelector('.playlist-tree-row.active')?.dataset.playlistId || ''
  }));
  assert.equal(selectedAfterClick.count, '已选 1');
  assert.equal(selectedAfterClick.checked, true);
  assert.equal(selectedAfterClick.activeRow, 'pl-c');
  await page.locator('#selection-toggle-btn').click();

  // Favorites and search results hide playlist-specific commands.
  await page.locator('.playlist-tree-row[data-playlist-id="__favorites__"]').click();
  await page.waitForFunction(() =>
    document.getElementById('playlist-header-select').value === '__favorites__' &&
    document.getElementById('playlist-command-toolbar').hidden
  );
  layout = await headerLayout();
  assert.equal(layout.activeRow, '__favorites__');
  assert.ok(layout.chevronGap >= 0 && layout.chevronGap <= 6);
  await page.locator('[data-library="results"]').click();
  await page.waitForFunction(() =>
    document.getElementById('playlist-header-select').value === '' &&
    document.getElementById('playlist-command-toolbar').hidden
  );
  layout = await headerLayout();
  assert.equal(layout.label, '搜索结果列表');
  assert.equal(layout.commandVisible, undefined);

  // Reload restores the remembered library view and selected playlist.
  await page.locator('.playlist-tree-row[data-playlist-id="pl-b"]').click();
  await page.waitForFunction(() => document.getElementById('playlist-header-select').value === 'pl-b');
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() =>
    document.body.dataset.materialStyle && document.getElementById('playlist-header-select')?.value === 'pl-b'
  );
  assert.equal(await page.locator('#playlist-header-select').inputValue(), 'pl-b',
    'Reload keeps the selected playlist');
  assert.equal(await page.locator('.playlist-tree-row.active').getAttribute('data-playlist-id'), 'pl-b',
    'Reload keeps the matching tree button highlighted');
  await page.locator('#library-toggle-btn').click();
  await page.waitForFunction(() => !document.getElementById('playlist-command-toolbar').hidden);
  assert.equal(await page.locator('#playlist-command-toolbar').isVisible(), true,
    'Playlist commands return with the remembered playlist');

  // Delete confirms and advances to the next playlist without losing the sidebar controls.
  await page.evaluate(() => { window.confirm = () => true; });
  const beforeDelete = await page.evaluate(() => state.playlists.map(playlist => playlist.id));
  await page.locator('#delete-playlist-btn').click();
  await page.waitForFunction(count => state.playlists.length === count, beforeDelete.length - 1);
  const afterDelete = await page.evaluate(() => ({
    ids: state.playlists.map(playlist => playlist.id),
    header: document.getElementById('playlist-header-select').value,
    activeRow: document.querySelector('.playlist-tree-row.active')?.dataset.playlistId || '',
    commandVisible: !document.getElementById('playlist-command-toolbar').hidden
  }));
  assert.ok(!afterDelete.ids.includes('pl-b'), 'Selected playlist deleted');
  assert.equal(afterDelete.ids.includes(afterDelete.header), true, 'Selection advances to a remaining playlist');
  assert.equal(afterDelete.activeRow, afterDelete.header);
  assert.equal(afterDelete.commandVisible, true);

  if (errors.length) {
    throw new Error(`Browser errors: ${errors.join(' | ')}`);
  }
  console.log('PASS sidebar playlist commands, direct selector, selection persistence, and deletion');
} finally {
  await browser.close();
  server.close();
}
