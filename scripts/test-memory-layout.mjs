/* Focused Playwright regression test for the memory-mode player layout.
 *
 * Requirement: in body[data-player-visual-mode="memory"] the player always shows
 * two equal-width columns: lyrics on the LEFT, cover/photo gallery on the RIGHT.
 * It must never stack top/bottom, including portrait phones and short landscape
 * screens, and the fixed transport bar must not cover the gallery.
 *
 * Run: node scripts/test-memory-layout.mjs [--extra] [--only=390x844,844x390]
 * Screenshots: .qa-memory-test-<viewport>-{fallback,photos,carousel,vinyl}.png
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
const onlyArg = args.find(arg => arg.startsWith('--only='));
const only = onlyArg ? onlyArg.slice('--only='.length).split(',') : null;
const types = {
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.gif': 'image/gif',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.wav': 'audio/wav'
};
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/musicfree-proxy')) {
    res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return;
  }
  const path = url.pathname === '/' ? '/index.html' : url.pathname;
  try {
    const file = resolve(root, '.' + path);
    if (!file.startsWith(root)) throw new Error('bad path');
    res.setHeader('content-type', types[extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;

const POOL = [
  { width: 1440, height: 900, mobile: false },
  { width: 820, height: 1180, mobile: false },
  { width: 720, height: 900, mobile: false },
  { width: 390, height: 844, mobile: true },
  { width: 844, height: 390, mobile: true },
  // Extra edge sizes (opt in with --extra): smallest phone + two short landscapes.
  { width: 320, height: 568, mobile: true, extra: true },
  { width: 667, height: 375, mobile: true, extra: true },
  { width: 480, height: 320, mobile: true, extra: true }
];
const viewports = POOL.filter(v =>
  (flag('extra') || !v.extra || (only && only.includes(`${v.width}x${v.height}`)))
  && (!only || only.includes(`${v.width}x${v.height}`))
);
const screenshot = name => `.qa-memory-test-${name}.png`;
const results = [];
const failures = [];

async function boot(context) {
  const page = await context.newPage();
  await page.addInitScript(() => {
    const now = Date.now();
    const tracks = [
      ['回忆模式布局验证', '六日测试歌手', 'netease'],
      ['左侧歌词右侧封面', '六日测试歌手', 'qq'],
      ['等宽两列', '六日测试歌手', 'kuwo']
    ].map(([title, artist, source], i) => ({
      uid: `seed-${i}`, source, title, artist, album: '测试专辑', duration: 240,
      displayIndex: i + 1, playlistAddedAt: now - (3 - i) * 60000
    }));
    localStorage.setItem('pikachu-music-library-v1', JSON.stringify({
      playlists: [{ id: 'pl-a', name: '测试歌单', tracks }],
      favorites: tracks.slice(0, 2),
      selectedPlaylistId: 'pl-a'
    }));
    localStorage.setItem('musicsquare-app-settings-v1', JSON.stringify({ gradientColorCount: 3 }));
  });
  await page.goto(base + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() =>
    document.body.dataset.materialStyle && document.querySelectorAll('.playlist-tree-row').length > 0
  , null, { timeout: 20000 });
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const track = {
      uid: 'qa-memory-track', title: '回忆模式 · 左歌词右封面 · 窄屏等宽两列布局验证', artist: '六日测试歌手',
      album: '布局验证', source: 'local', duration: 240, displayIndex: 1, cover: '/app-icon.png'
    };
    state.currentTrack = track;
    const lines = [
      '第一句 风吹过旧日的街角', '第二句 回忆在唱片上轻轻转', '第三句 左边是歌词 右边是封面',
      '第四句 两列等宽 不上下堆叠', '第五句 窄屏手机也并排显示', '第六句 一盏灯照亮回来的路',
      '第七句 我们把夏天留在歌里', '第八句 直到下一次重逢的时候', '第九句 黑胶的纹路一圈又一圈',
      '第十句 照片里的笑容没有褪色', '第十一句 如果时间可以慢一点', '第十二句 就让这首歌再唱一遍'
    ];
    state.lyricLines = parseLRC(lines.map((text, i) => `[00:${String(i * 5).padStart(2, '0')}.00]${text}`).join('\n'));
    dom.trackTitle.textContent = track.title;
    dom.trackArtist.textContent = track.artist;
    renderLyrics();
    setPlayerVisualMode('memory', false);
    setPlayerStage(true);
    updateLyricsHighlight(7, false);
  });
  await page.waitForFunction(() => {
    const gallery = document.querySelector('#memory-gallery');
    return gallery && !gallery.hidden && gallery.querySelector('.memory-cover-fallback, .memory-photo-card');
  }, null, { timeout: 10000 });
  await page.waitForTimeout(600);
  return page;
}

async function measure(page) {
  return page.evaluate(() => {
    const R = sel => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom,
        display: cs.display, scrollW: el.scrollWidth, clientW: el.clientWidth,
        scrollH: el.scrollHeight, clientH: el.clientHeight, fontSize: cs.fontSize,
        hidden: el.hidden
      };
    };
    const activeCard = document.querySelector('.memory-photo-card.is-active');
    const discSel = activeCard ? '.memory-photo-card.is-active .memory-photo-disc' : '.memory-cover-fallback';
    const main = document.querySelector('.player-main');
    const mainCs = getComputedStyle(main);
    const activeLine = document.querySelector('.lyrics-line.active');
    const activeText = document.querySelector('.lyrics-line.active .lyric-text');
    const activeImg = document.querySelector('.memory-photo-card.is-active img');
    const dots = document.querySelector('.memory-gallery-dots');
    return {
      body: { view: document.body.dataset.view, mode: document.body.dataset.playerVisualMode, desktopWeb: document.body.dataset.desktopWeb },
      grid: {
        display: mainCs.display,
        columns: mainCs.gridTemplateColumns.trim().split(/\s+/).filter(Boolean),
        rows: mainCs.gridTemplateRows.trim().split(/\s+/).filter(Boolean),
        gap: mainCs.gap
      },
      viewport: { w: innerWidth, h: innerHeight },
      doc: {
        scrollW: document.documentElement.scrollWidth,
        bodyScrollW: document.body.scrollWidth,
        overflowX: document.documentElement.scrollWidth - innerWidth
      },
      panel: R('.player-panel'),
      lyrics: R('.lyrics-container'),
      lyricsInner: R('.lyrics-inner'),
      trackInfo: R('#track-info-tile'),
      trackInfoCopy: R('#track-info-tile .track-info-copy'),
      trackTitle: R('#track-title'),
      lyricsLines: R('.lyrics-lines'),
      activeLine: activeLine ? { w: activeLine.getBoundingClientRect().width, h: activeLine.getBoundingClientRect().height, fontSize: getComputedStyle(activeLine).fontSize } : null,
      activeText: activeText ? { w: activeText.getBoundingClientRect().width, scrollW: activeText.scrollWidth, clientW: activeText.clientWidth } : null,
      lineFonts: [...new Set([...document.querySelectorAll('.lyrics-line')].map(el => getComputedStyle(el).fontSize))],
      gallery: R('#memory-gallery'),
      stage: R('.memory-gallery-stage'),
      card: activeCard ? R('.memory-photo-card.is-active') : null,
      disc: R(discSel),
      discImg: R(activeCard ? '.memory-photo-card.is-active .memory-photo-disc img' : '.memory-cover-fallback img'),
      fallback: activeCard ? null : R('.memory-cover-fallback'),
      figcaption: activeCard ? R('.memory-photo-card.is-active figcaption') : null,
      caption: R('.memory-gallery-caption'),
      captionTitle: R('#memory-gallery-title'),
      captionSubtitle: R('#memory-gallery-subtitle'),
      dots: R('.memory-gallery-dots'),
      dotsHidden: dots ? dots.hidden : null,
      dotCount: document.querySelectorAll('.memory-gallery-dot').length,
      activeDotIndex: [...document.querySelectorAll('.memory-gallery-dot')].findIndex(dot => dot.classList.contains('is-active')),
      photoCards: document.querySelectorAll('.memory-photo-card').length,
      activePhotoIndex: activeCard ? Number(activeCard.dataset.photoIndex) : null,
      activeImgLoaded: activeImg ? activeImg.complete && activeImg.naturalWidth > 0 : null,
      controls: R('.player-controls'),
      galleryTitle: document.querySelector('#memory-gallery-title')?.textContent || '',
      gallerySubtitle: document.querySelector('#memory-gallery-subtitle')?.textContent || ''
    };
  });
}

const near = (a, b, tolerance = 1) => Math.abs(a - b) <= tolerance;

function collectProblems(m, kind, viewport) {
  const problems = [];
  const tol = 1;
  if (!m.lyrics || !m.gallery) return ['missing .lyrics-container or #memory-gallery'];

  if (kind === 'vinyl') {
    if (m.body.mode !== 'vinyl') problems.push(`mode is ${m.body.mode}, not vinyl`);
    if (m.gallery.display !== 'none' && !m.gallery.hidden) problems.push('memory gallery is still visible in vinyl mode');
    if (m.gallery.w > 0) problems.push(`memory gallery still occupies ${m.gallery.w}px in vinyl mode`);
    if (m.grid.display === 'grid') problems.push('player-main is still a grid in vinyl mode');
    if (m.doc.overflowX > tol) problems.push(`horizontal page overflow ${m.doc.overflowX}px`);
    if (m.trackInfo && m.controls && m.trackInfo.bottom > m.controls.bottom) problems.push('track info extends behind the transport bar');
    if (m.trackInfo && m.trackInfo.bottom > m.controls.y + tol && m.trackInfo.top < m.controls.y) problems.push('track info overlapped by transport bar');
    return problems;
  }

  // --- memory mode: left lyrics / right gallery, equal width, single row ---
  if (m.body.mode !== 'memory') problems.push(`mode is ${m.body.mode}, not memory`);
  if (!(m.lyrics.x < m.gallery.x)) problems.push(`lyrics not left of gallery (x ${m.lyrics.x.toFixed(1)} vs ${m.gallery.x.toFixed(1)})`);
  if (!near(m.lyrics.w, m.gallery.w, 1)) problems.push(`column widths differ: ${m.lyrics.w.toFixed(2)} vs ${m.gallery.w.toFixed(2)}`);
  if (!near(m.lyrics.y, m.gallery.y, 1)) problems.push(`row tops differ: ${m.lyrics.y.toFixed(2)} vs ${m.gallery.y.toFixed(2)}`);
  if (!near(m.lyrics.h, m.gallery.h, 1)) problems.push(`column heights differ: ${m.lyrics.h.toFixed(2)} vs ${m.gallery.h.toFixed(2)}`);
  if (m.gallery.x < m.lyrics.right - 0.5) problems.push(`columns overlap: lyrics right ${m.lyrics.right.toFixed(2)} > gallery x ${m.gallery.x.toFixed(2)}`);
  if (m.gallery.y >= m.lyrics.bottom - 0.5) problems.push('gallery is stacked below lyrics');
  if (m.grid.display !== 'grid') problems.push(`player-main display is ${m.grid.display}, expected grid`);
  if (m.grid.columns.length !== 2) problems.push(`grid has ${m.grid.columns.length} columns (${m.grid.columns.join(' ')})`);
  if (m.grid.rows.length !== 1) problems.push(`grid has ${m.grid.rows.length} rows (${m.grid.rows.join(' / ')})`);
  if (m.grid.columns.length === 2) {
    const [a, b] = m.grid.columns.map(parseFloat);
    if (!(Math.abs(a - b) <= 1)) problems.push(`grid column tracks differ: ${m.grid.columns.join(' / ')}`);
  }
  if (m.lyrics.w < 140) problems.push(`lyrics column too narrow: ${m.lyrics.w.toFixed(1)}px`);
  if (m.doc.overflowX > tol || m.doc.bodyScrollW > m.viewport.w + tol) problems.push(`horizontal page overflow ${m.doc.overflowX}px`);
  if (m.panel.scrollW - m.panel.clientW > 1) problems.push(`player-panel horizontal overflow ${m.panel.scrollW - m.panel.clientW}px`);
  if (m.lyrics.scrollW - m.lyrics.clientW > 1) problems.push(`lyrics-container horizontal overflow ${m.lyrics.scrollW - m.lyrics.clientW}px`);
  if (m.gallery.scrollW - m.gallery.clientW > 1) problems.push(`gallery horizontal overflow ${m.gallery.scrollW - m.gallery.clientW}px`);

  // Track info sits in normal flow at the top of the left column (not sticky/floating).
  if (m.trackInfo) {
    if (m.trackInfo.x < m.lyrics.x - 1 || m.trackInfo.right > m.lyrics.right + 1) problems.push(`track info outside lyrics column (${m.trackInfo.x.toFixed(1)}..${m.trackInfo.right.toFixed(1)} vs ${m.lyrics.x.toFixed(1)}..${m.lyrics.right.toFixed(1)})`);
    if (m.trackInfo.y - m.lyrics.y > 40) problems.push(`track info pushed down (y ${m.trackInfo.y.toFixed(1)} vs lyrics y ${m.lyrics.y.toFixed(1)})`);
    if (m.lyricsLines && m.trackInfo.bottom > m.lyricsLines.y + 2) problems.push('track info overlaps the lyrics list');
  }
  if (m.trackTitle) {
    if (m.trackTitle.x < m.lyrics.x - 1 || m.trackTitle.right > m.lyrics.right + 1) problems.push('track title outside lyrics column');
    if (m.trackTitle.w < 100) problems.push(`track title squashed to ${m.trackTitle.w.toFixed(1)}px`);
  }
  if (m.trackInfoCopy && m.trackInfo && (m.trackInfoCopy.x < m.trackInfo.x - 1 || m.trackInfoCopy.right > m.trackInfo.right + 1)) problems.push('track copy outside track info');
  if (m.controls && m.lyrics.bottom > m.controls.y + 1) problems.push(`lyrics bottom ${m.lyrics.bottom.toFixed(1)} behind controls top ${m.controls.y.toFixed(1)}`);
  if (m.controls && m.gallery.bottom > m.controls.y + 1) problems.push(`gallery bottom ${m.gallery.bottom.toFixed(1)} behind controls top ${m.controls.y.toFixed(1)}`);

  // Lyrics remain readable: >= 12px, active line is larger, text wraps without clipping.
  if (m.activeLine && parseFloat(m.activeLine.fontSize) < 14) problems.push(`active lyric font too small: ${m.activeLine.fontSize}`);
  if (m.lineFonts.some(size => parseFloat(size) < 12)) problems.push(`lyric font too small: ${m.lineFonts.join(', ')}`);
  if (m.activeText) {
    if (m.activeText.w < 100) problems.push(`active lyric text too narrow: ${m.activeText.w.toFixed(1)}px`);
    if (m.activeText.scrollW - m.activeText.clientW > 1) problems.push(`active lyric text clipped horizontally (${m.activeText.scrollW} > ${m.activeText.clientW})`);
  }
  if (m.activeLine && m.lyrics && (m.activeLine.w < 100 || m.activeLine.y < m.lyrics.y - 1 || m.activeLine.y > m.controls.y)) problems.push('active lyric line is not visible in the lyrics column');

  // Gallery: cover/photo disc is square, inside the gallery, and above the transport bar.
  const disc = m.disc;
  if (!disc) problems.push('no cover/photo disc');
  else {
    if (disc.w < 80 || disc.h < 80) problems.push(`disc too small ${disc.w.toFixed(1)}x${disc.h.toFixed(1)}`);
    if (!near(disc.w, disc.h, 3)) problems.push(`disc not square ${disc.w.toFixed(1)}x${disc.h.toFixed(1)}`);
    if (disc.x < m.gallery.x - 1 || disc.right > m.gallery.right + 1 || disc.y < m.gallery.y - 1 || disc.bottom > m.gallery.bottom + 1) problems.push('disc is clipped by the gallery');
    if (disc.bottom > m.controls.y + 1) problems.push('disc is behind the transport bar');
    if (disc.right > m.viewport.w + 0.5 || disc.x < -0.5) problems.push('disc overflows the viewport horizontally');
  }
  if (m.discImg && (m.discImg.w < 20 || m.discImg.h < 20)) problems.push(`disc image too small ${m.discImg.w}x${m.discImg.h}`);
  if (m.figcaption && m.disc && m.figcaption.y < m.disc.bottom - 0.5) problems.push(`figcaption overlaps disc (caption y ${m.figcaption.y.toFixed(1)} vs disc bottom ${m.disc.bottom.toFixed(1)})`);
  if (m.caption) {
    if (m.caption.w < 80 || m.caption.h < 20) problems.push(`gallery caption collapsed (${m.caption.w.toFixed(1)}x${m.caption.h.toFixed(1)})`);
    if (m.caption.x < m.gallery.x - 1 || m.caption.right > m.gallery.right + 1) problems.push('gallery caption overflows the gallery column');
    if (m.caption.bottom > m.controls.y + 1) problems.push('gallery caption behind the transport bar');
  }
  if (m.dotsHidden) {
    if (m.dots && m.dots.display !== 'none' && m.dots.h > 0) problems.push('empty dots row is still rendered in fallback mode');
  } else if (m.dots) {
    if (m.dots.x < m.gallery.x - 1 || m.dots.right > m.gallery.right + 1) problems.push('gallery dots outside the gallery column');
    if (m.dots.bottom > m.controls.y + 1) problems.push('gallery dots behind the transport bar');
  }

  // Mode-specific content.
  if (kind === 'fallback') {
    if (!m.fallback) problems.push('cover fallback is not rendered');
    if (m.photoCards !== 0) problems.push(`unexpected photo cards in fallback mode: ${m.photoCards}`);
    if (!m.dotsHidden) problems.push('dots should be hidden when there are no photos');
    if (m.galleryTitle !== '当前音乐封面') problems.push(`fallback title is "${m.galleryTitle}"`);
    if (m.fallback && (m.fallback.w < 80 || m.fallback.h < 80)) problems.push('cover fallback disc is too small');
  } else {
    if (m.fallback) problems.push('cover fallback still rendered in photo mode');
    if (m.photoCards < 2) problems.push(`expected 2 photo cards, got ${m.photoCards}`);
    if (m.dotCount !== m.photoCards) problems.push(`dot count ${m.dotCount} does not match photos ${m.photoCards}`);
    if (m.activeImgLoaded !== true) problems.push('active photo image did not load');
    if (!m.figcaption || m.figcaption.h < 8) problems.push('photo caption is not visible');
    if (kind === 'carousel' && m.activePhotoIndex !== 1) problems.push(`second dot did not activate photo index 1 (got ${m.activePhotoIndex})`);
    if (kind === 'carousel' && m.activeDotIndex !== 1) problems.push(`second dot is not marked active (got ${m.activeDotIndex})`);
    if (kind === 'photos' && m.activePhotoIndex !== 0) problems.push(`first photo should be active initially (got ${m.activePhotoIndex})`);
  }
  return problems;
}

function summaryLine(m, kind, viewport) {
  const f = value => value == null ? 'n/a' : `${value.x.toFixed(1)},${value.y.toFixed(1)} ${value.w.toFixed(2)}x${value.h.toFixed(2)}`;
  return `[${viewport.width}x${viewport.height}] ${kind}: lyrics ${f(m.lyrics)} | gallery ${f(m.gallery)} | rows ${m.grid.rows.join(' ') || 'none'} | disc ${f(m.disc)} | caption ${m.caption ? `${m.caption.y.toFixed(0)}+${m.caption.h.toFixed(0)}` : 'n/a'} | controls.y ${m.controls ? m.controls.y.toFixed(0) : 'n/a'} | lyricsFonts ${m.lineFonts.join('/')}`;
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
});

try {
  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.mobile, hasTouch: viewport.mobile, deviceScaleFactor: 1,
      // Real phones report a mobile UA (data-desktop-web=false); verify that path too.
      ...(viewport.mobile ? { userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36' } : {})
    });
    const label = `${viewport.width}x${viewport.height}`;
    try {
      const page = await boot(context);
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));

      // 1) Fallback cover (no memory photos selected).
      const fallback = await measure(page);
      await page.screenshot({ path: screenshot(`${label}-fallback`) });
      const fallbackProblems = collectProblems(fallback, 'fallback', viewport);
      results.push({ viewport: label, kind: 'fallback', problems: fallbackProblems, summary: summaryLine(fallback, 'fallback', viewport) });
      console.log(summaryLine(fallback, 'fallback', viewport));
      assert.deepEqual(fallbackProblems, [], `[${label}] fallback: ${fallbackProblems.join(' | ')}`);

      // 2) Two photos: carousel dots + layout.
      await page.evaluate(async () => {
        const [a, b] = await Promise.all(['/app-icon.png', '/drop1.png'].map(url => fetch(url).then(r => r.blob())));
        await importMemoryPhotos([
          new File([a], '回忆照片一.png', { type: 'image/png' }),
          new File([b], '回忆照片二.png', { type: 'image/png' })
        ]);
      });
      await page.waitForFunction(() => {
        const cards = [...document.querySelectorAll('.memory-photo-card')];
        return cards.length === 2 && cards.some(card => card.classList.contains('is-active'));
      }, null, { timeout: 10000 });
      await page.waitForFunction(() => {
        const img = document.querySelector('.memory-photo-card.is-active img');
        return img && img.complete && img.naturalWidth > 0;
      }, null, { timeout: 10000 });
      await page.waitForTimeout(650);
      const photos = await measure(page);
      await page.screenshot({ path: screenshot(`${label}-photos`) });
      const photoProblems = collectProblems(photos, 'photos', viewport);
      results.push({ viewport: label, kind: 'photos', problems: photoProblems, summary: summaryLine(photos, 'photos', viewport) });
      console.log(summaryLine(photos, 'photos', viewport));
      assert.deepEqual(photoProblems, [], `[${label}] photos: ${photoProblems.join(' | ')}`);

      // Real pointer click on the second dot: also proves it is not covered by the transport bar.
      const dots = page.locator('.memory-gallery-dot');
      await dots.nth(1).click({ timeout: 4000 });
      await page.waitForTimeout(700);
      const carousel = await measure(page);
      await page.screenshot({ path: screenshot(`${label}-carousel`) });
      const carouselProblems = collectProblems(carousel, 'carousel', viewport);
      results.push({ viewport: label, kind: 'carousel', problems: carouselProblems, summary: summaryLine(carousel, 'carousel', viewport) });
      console.log(summaryLine(carousel, 'carousel', viewport));
      assert.deepEqual(carouselProblems, [], `[${label}] carousel: ${carouselProblems.join(' | ')}`);
      await dots.nth(0).click({ timeout: 4000 });
      await page.waitForTimeout(300);

      // 3) Vinyl regression: gallery hidden, single-column player untouched.
      await page.evaluate(() => setPlayerVisualMode('vinyl', false));
      await page.waitForTimeout(450);
      const vinyl = await measure(page);
      await page.screenshot({ path: screenshot(`${label}-vinyl`) });
      const vinylProblems = collectProblems(vinyl, 'vinyl', viewport);
      results.push({ viewport: label, kind: 'vinyl', problems: vinylProblems, summary: summaryLine(vinyl, 'vinyl', viewport) });
      console.log(summaryLine(vinyl, 'vinyl', viewport));
      assert.deepEqual(vinylProblems, [], `[${label}] vinyl: ${vinylProblems.join(' | ')}`);
      assert.deepEqual(pageErrors, [], `[${label}] page errors: ${pageErrors.join(' | ')}`);
    } catch (error) {
      failures.push(error.message);
      console.error(`FAIL [${label}] ${error.message}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}

const checked = results.length;
if (failures.length) {
  console.error(`\nMemory layout test FAILED: ${failures.length} failure(s) across ${viewports.length} viewport(s).`);
  failures.forEach(failure => console.error(' - ' + failure.split('\n')[0]));
  process.exitCode = 1;
} else {
  console.log(`\nMemory layout test PASSED: ${checked} checks across ${viewports.length} viewport(s) (${viewports.map(v => `${v.width}x${v.height}`).join(', ')}).`);
}
