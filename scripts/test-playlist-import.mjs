import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, extname } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '..');
const output = resolve(root, '.qa-playlist-import');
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
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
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
    response.writeHead(404).end();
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' });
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
    localStorage.setItem('pikachu-music-library-v1', JSON.stringify({
      playlists: [{ id: 'existing', name: '已有歌单', tracks: [] }],
      favorites: []
    }));
    localStorage.setItem('musicsquare-app-settings-v1', JSON.stringify({
      musicFreePlugins: [{
        id: 'test-source', name: '测试音源', version: '1.0.0', status: 'installed', category: 'common',
        downloadUrl: 'https://raw.githubusercontent.com/test/plugins/main/test-source.plugin.js'
      }]
    }));
    const T = (name, artist, extra = {}) => ({
      name, artist, album: '测试专辑', pic: 'https://img.example.invalid/cover.jpg',
      url: 'https://media.example.invalid/song.mp3', lrc: '', duration: 240, ...extra
    });
    const respond = payload => ({
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    window.__importRequests = [];
    window.MusicSquare = {
      musicFreeRequest: async config => {
        const requestUrl = new URL(config.url);
        window.__importRequests.push({
          url: config.url,
          method: config.method || 'GET',
          body: config.body ?? null
        });
        if (requestUrl.hostname === 'api.qijieya.cn') {
          const type = requestUrl.searchParams.get('type');
          if (type === 'playlist') {
            return respond([
              T('网易云导入歌曲 A', '测试歌手 A', { url: 'https://media.example.invalid/netease-a.mp3?id=111' }),
              T('网易云导入歌曲 B', '测试歌手 B', { url: 'https://media.example.invalid/netease-b.mp3?id=222' })
            ]);
          }
          return respond([]);
        }
        if (requestUrl.hostname === 'music.163.com') {
          const params = new URLSearchParams(String(config.body || ''));
          if (params.get('type') === '1000') {
            return respond({
              result: {
                playlists: [{
                  id: 987654, name: '周杰伦精选歌单', coverImgUrl: 'https://img.example.invalid/pl.jpg',
                  trackCount: 25, creator: { nickname: '测试创建者' }
                }]
              }
            });
          }
          return respond({ result: { songs: [] } });
        }
        if (requestUrl.hostname === 'c.y.qq.com' && requestUrl.pathname.includes('fcg_ucc_getcdinfo_byids_cp')) {
          return respond({
            cdlist: [{
              dissname: 'QQ 导入歌单',
              songlist: [{
                songmid: 'qq-mid-1', songname: 'QQ 导入歌曲', singer: [{ name: 'QQ 歌手' }],
                albummid: 'album-mid', albumname: 'QQ 专辑', songid: 1001
              }]
            }]
          });
        }
        if (requestUrl.hostname === 'c.y.qq.com' && requestUrl.pathname.includes('client_search_cp')) {
          return respond({
            data: {
              playlist: {
                list: [{
                  disstid: 555666, dissname: 'QQ 搜索歌单', imgurl: 'https://img.example.invalid/qq-pl.jpg',
                  songnum: 12, creator: { name: 'QQ 创建者' }
                }]
              }
            }
          });
        }
        if (requestUrl.hostname === 'nplserver.kuwo.cn') {
          return respond({
            name: '酷我导入歌单',
            musiclist: [{
              rid: 'kw-1', name: '酷我导入歌曲', artist: '酷我歌手', album: '酷我专辑',
              pic: 'https://img.example.invalid/kuwo.jpg', duration: 201
            }]
          });
        }
        if (requestUrl.hostname === 'search.kuwo.cn') {
          return respond({
            abslist: [{
              playlistid: 777888, name: '酷我搜索歌单', pic: 'https://img.example.invalid/kuwo-pl.jpg',
              songnum: 9, nickname: '酷我创建者'
            }]
          });
        }
        if (requestUrl.hostname === 'apicx.asia' && requestUrl.pathname.includes('joox_playlist')) {
          return respond({
            code: 200,
            data: {
              name: 'JOOX 导入歌单',
              songs: [{
                songmid: 'joox-mid-1', 歌曲名称: 'JOOX 导入歌曲', 歌手: 'JOOX 歌手',
                专辑: 'JOOX 专辑', 歌曲时长: 188
              }]
            }
          });
        }
        if (requestUrl.hostname === 'apicx.asia' && requestUrl.pathname.includes('joox_music')) {
          return respond({
            code: 200,
            data: {
              songs: [{
                songmid: 'joox-search-1', 歌曲名称: 'JOOX 搜索歌曲', 歌手: 'JOOX 歌手',
                专辑: 'JOOX 专辑', 歌曲时长: 199
              }]
            }
          });
        }
        return respond({});
      }
    };
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() =>
    document.body.dataset.materialStyle && document.querySelectorAll('.playlist-tree-row').length > 0
  );
  await page.evaluate(() => {
    window.callMusicFreePlugin = async (action, pluginId) => {
      if (action === 'topLists') {
        return [
          { title: '热门榜单', data: [{ id: 'hot', title: '热门榜单' }] },
          { title: '新歌榜', data: [{ id: 'new', title: '新歌榜' }] }
        ];
      }
      if (action === 'topListDetail') {
        return {
          isEnd: true,
          data: [{
            id: 'mf-1', title: 'MusicFree 榜单歌曲', artist: 'MusicFree 歌手',
            album: 'MusicFree 专辑', cover: 'https://img.example.invalid/mf.jpg', duration: 300000
          }]
        };
      }
      return null;
    };
  });

  // Sidebar exposes all five provider import buttons.
  await page.locator('#library-toggle-btn').click();
  await page.waitForFunction(() => document.querySelector('.layout').classList.contains('show-library'));
  await page.locator('#library-import-toggle').click();
  for (const id of ['import-netease-btn', 'import-qq-btn', 'import-kuwo-btn', 'import-joox-btn', 'import-musicfree-btn']) {
    assert.equal(await page.locator(`#${id}`).isVisible(), true, `${id} is available in the sidebar`);
  }
  await page.screenshot({ path: resolve(output, 'import-actions.png') });

  const openProvider = async provider => {
    await page.locator(`#import-${provider}-btn`).click();
    await page.waitForFunction(() => document.getElementById('playlist-import-modal').classList.contains('show'));
  };
  const activeProvider = () => page.evaluate(() =>
    document.querySelector('#playlist-import-providers [aria-pressed="true"]')?.dataset.importProvider || ''
  );

  // Kuwo link import.
  await openProvider('kuwo');
  assert.equal(await page.locator('#playlist-import-title').textContent(), '导入酷我歌单');
  assert.equal(await activeProvider(), 'kuwo');
  await page.locator('#playlist-import-input').fill('https://www.kuwo.cn/playlist_detail/999888');
  await page.locator('#playlist-import-confirm').click();
  await page.waitForFunction(() =>
    !document.getElementById('playlist-import-modal').classList.contains('show') &&
    state.playlists[0]?.name === '酷我导入歌单'
  );
  const kuwo = await page.evaluate(() => ({
    name: state.playlists[0].name,
    source: state.playlists[0].tracks[0].source,
    title: state.playlists[0].tracks[0].title,
    artist: state.playlists[0].tracks[0].artist,
    rid: state.playlists[0].tracks[0].kuwoRid,
    header: document.getElementById('playlist-header-select').value,
    selectedId: state.selectedPlaylistId,
    activeRow: document.querySelector('.playlist-tree-row.active')?.dataset.playlistId || ''
  }));
  assert.equal(kuwo.source, 'kuwo');
  assert.equal(kuwo.title, '酷我导入歌曲');
  assert.equal(kuwo.artist, '酷我歌手');
  assert.equal(kuwo.rid, 'kw-1');
  assert.equal(kuwo.header, kuwo.selectedId);
  assert.equal(kuwo.activeRow, kuwo.selectedId);
  console.log('PASS Kuwo playlist link import');

  // Provider tabs keep the chosen button and per-provider draft.
  await openProvider('netease');
  assert.equal(await page.locator('#playlist-import-title').textContent(), '导入网易云歌单');
  await page.locator('#playlist-import-input').fill('123456');
  await page.locator('#playlist-import-providers [data-import-provider="qq"]').click();
  await page.waitForFunction(() =>
    document.querySelector('#playlist-import-providers [aria-pressed="true"]')?.dataset.importProvider === 'qq'
  );
  assert.equal(await page.locator('#playlist-import-title').textContent(), '导入QQ 音乐歌单');
  assert.equal(await page.locator('#playlist-import-input').inputValue(), '');
  await page.locator('#playlist-import-providers [data-import-provider="netease"]').click();
  await page.waitForFunction(() =>
    document.querySelector('#playlist-import-providers [aria-pressed="true"]')?.dataset.importProvider === 'netease'
  );
  assert.equal(await page.locator('#playlist-import-input').inputValue(), '123456',
    'Per-provider drafts survive switching tabs without losing the selected provider');
  await page.locator('#playlist-import-input').fill('not-a-playlist-id');
  await page.locator('#playlist-import-confirm').click();
  assert.match(await page.locator('#playlist-import-status').textContent(), /没有识别到有效/);
  await page.screenshot({ path: resolve(output, 'netease-provider-invalid.png') });
  console.log('PASS provider tabs, stability, drafts, and invalid input feedback');

  // NetEase keyword search -> playlist results -> import.
  await page.locator('#playlist-import-input').fill('周杰伦');
  await page.locator('#playlist-import-search').click();
  await page.waitForFunction(() =>
    document.querySelectorAll('#playlist-import-results .playlist-import-result').length === 1
  );
  assert.match(await page.locator('#playlist-import-results .playlist-import-result').innerText(), /周杰伦精选歌单/);
  assert.equal(await activeProvider(), 'netease', 'Searching keeps the selected provider');
  await page.locator('#playlist-import-results .playlist-import-result').click();
  await page.waitForFunction(() =>
    !document.getElementById('playlist-import-modal').classList.contains('show') &&
    state.playlists.some(playlist => playlist.name === '网易云歌单 987654')
  );
  const neteaseSearch = await page.evaluate(() => {
    const playlist = state.playlists.find(item => item.name === '网易云歌单 987654');
    return { tracks: playlist?.tracks.length, source: playlist?.tracks[0]?.source };
  });
  assert.equal(neteaseSearch.tracks, 2);
  assert.equal(neteaseSearch.source, 'netease');
  console.log('PASS NetEase playlist search, result selection, and import');

  // QQ link import.
  await openProvider('qq');
  await page.locator('#playlist-import-input').fill('https://y.qq.com/n/ryqq/playlist/555666');
  await page.locator('#playlist-import-confirm').click();
  await page.waitForFunction(() =>
    !document.getElementById('playlist-import-modal').classList.contains('show') &&
    state.playlists[0]?.name === 'QQ 导入歌单'
  );
  const qq = await page.evaluate(() => ({
    source: state.playlists[0].tracks[0].source,
    title: state.playlists[0].tracks[0].title,
    artist: state.playlists[0].tracks[0].artist,
    mid: state.playlists[0].tracks[0].songMid
  }));
  assert.deepEqual(qq, { source: 'qq', title: 'QQ 导入歌曲', artist: 'QQ 歌手', mid: 'qq-mid-1' });
  console.log('PASS QQ playlist link import');

  // JOOX link import.
  await openProvider('joox');
  assert.equal(await page.locator('#playlist-import-title').textContent(), '导入JOOX 歌单');
  await page.locator('#playlist-import-input').fill('https://www.joox.com/hk/playlist/abc123');
  await page.locator('#playlist-import-confirm').click();
  await page.waitForFunction(() =>
    !document.getElementById('playlist-import-modal').classList.contains('show') &&
    state.playlists[0]?.name === 'JOOX 导入歌单'
  );
  const joox = await page.evaluate(() => ({
    source: state.playlists[0].tracks[0].source,
    title: state.playlists[0].tracks[0].title,
    artist: state.playlists[0].tracks[0].artist
  }));
  assert.deepEqual(joox, { source: 'joox', title: 'JOOX 导入歌曲', artist: 'JOOX 歌手' });
  console.log('PASS JOOX playlist link import');

  // JOOX keyword search imports songs as a playlist.
  await openProvider('joox');
  await page.locator('#playlist-import-input').fill('陈奕迅');
  await page.locator('#playlist-import-search').click();
  await page.waitForFunction(() =>
    document.querySelectorAll('#playlist-import-results .playlist-import-result').length === 1
  );
  await page.locator('#playlist-import-results .playlist-import-result').click();
  await page.waitForFunction(() =>
    state.playlists[0]?.name?.startsWith('JOOX搜索 · 陈奕迅')
  );
  const jooxSearch = await page.evaluate(() => ({
    name: state.playlists[0].name,
    source: state.playlists[0].tracks[0].source,
    title: state.playlists[0].tracks[0].title
  }));
  assert.equal(jooxSearch.source, 'joox');
  assert.equal(jooxSearch.title, 'JOOX 搜索歌曲');
  console.log('PASS JOOX keyword search and song import');

  // MusicFree top lists import.
  await openProvider('musicfree');
  assert.equal(await page.locator('#playlist-import-title').textContent(), '从 MusicFree 音源导入歌单');
  await page.waitForFunction(() =>
    document.querySelectorAll('#playlist-import-musicfree-select option').length === 2
  );
  assert.equal(await page.locator('#playlist-import-input').isVisible(), false,
    'MusicFree import uses the top-list picker instead of a link input');
  assert.equal(await page.locator('#playlist-import-search').isVisible(), false,
    'MusicFree import hides the keyword search button');
  await page.locator('#playlist-import-providers [data-import-provider="netease"]').click();
  await page.waitForFunction(() =>
    document.querySelector('#playlist-import-providers [aria-pressed="true"]')?.dataset.importProvider === 'netease'
  );
  assert.equal(await page.locator('#playlist-import-search').isVisible(), true,
    'Switching away from MusicFree restores the search button and enabled confirm');
  assert.equal(await page.locator('#playlist-import-confirm').isEnabled(), true);
  await page.locator('#playlist-import-providers [data-import-provider="musicfree"]').click();
  await page.waitForFunction(() =>
    document.querySelector('#playlist-import-providers [aria-pressed="true"]')?.dataset.importProvider === 'musicfree'
  );
  await page.waitForFunction(() =>
    document.querySelectorAll('#playlist-import-musicfree-select option').length === 2
  );
  await page.locator('#playlist-import-musicfree-select').selectOption('1');
  await page.locator('#playlist-import-confirm').click();
  await page.waitForFunction(() =>
    !document.getElementById('playlist-import-modal').classList.contains('show') &&
    state.playlists[0]?.name?.includes('新歌榜')
  );
  const musicfree = await page.evaluate(() => ({
    name: state.playlists[0].name,
    source: state.playlists[0].tracks[0].source,
    pluginId: state.playlists[0].tracks[0].musicFreePluginId,
    title: state.playlists[0].tracks[0].title
  }));
  assert.equal(musicfree.source, 'musicfree');
  assert.equal(musicfree.pluginId, 'test-source');
  assert.equal(musicfree.title, 'MusicFree 榜单歌曲');
  assert.match(musicfree.name, /New|新歌榜/);
  console.log('PASS MusicFree top list import');

  if (errors.length) throw new Error(`Browser errors: ${errors.join(' | ')}`);
  console.log('PASS multi-source playlist import');
} finally {
  await browser.close();
  server.close();
}
