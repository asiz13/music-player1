import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, resolve, sep } from 'node:path';
import './build-pages.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '..', '.pages-dist');
const output = resolve(import.meta.dirname, '..', '.qa-web-branding');
await mkdir(output, { recursive: true });

const obsoleteBranding = /皮卡丘|宝可梦|pikachu|pokemon|Zhenchao Jin|GPT 5\.1/i;
const html = await readFile(resolve(root, 'app/index.html'), 'utf8');
assert.doesNotMatch(html, obsoleteBranding);
assert.match(html, /<h1 data-i18n="appTitle">六日<\/h1>/);
const styles = await readFile(resolve(root, 'app/css/app-base.css'), 'utf8');
assert.doesNotMatch(styles, /pikachu|pika-float/i);
await assert.rejects(access(resolve(root, 'app/pikachu.gif')), { code: 'ENOENT' });

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png'
};
const server = createServer(async (request, response) => {
  try {
    let pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = resolve(root, pathname.replace(/^\/+/, ''));
    if (!file.startsWith(root + sep)) throw new Error('Invalid path');
    const body = await readFile(file);
    response.setHeader('Content-Type', contentTypes[extname(file)] || 'application/octet-stream');
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/app/`;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  });
  for (const [mode, viewport] of [
    ['desktop', { width: 1440, height: 900 }],
    ['mobile', { width: 390, height: 844 }]
  ]) {
    const context = await browser.newContext({
      viewport, isMobile: mode === 'mobile', hasTouch: mode === 'mobile', reducedMotion: 'reduce'
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.__MUSIC_SQUARE_TEST_BRIDGE__ = true;
      localStorage.setItem('pikachu-music-lang', 'en');
      localStorage.setItem('pikachu-music-tree-collapsed', 'true');
      localStorage.setItem('pikachu-music-library-v1', JSON.stringify({
        favorites: [],
        playlists: [{
          id: 'branding-regression', name: 'Saved library',
          tracks: [{ uid: 'saved-track', source: 'netease', title: 'Saved song', artist: 'Test' }]
        }]
      }));
    });
    await page.goto(url);
    await page.waitForFunction(() => document.body.dataset.materialStyle && state.language === 'en');
    const restored = await page.evaluate(() => ({
      language: state.language,
      playlist: state.playlists[0]?.name,
      track: state.playlists[0]?.tracks[0]?.title,
      collapsed: document.getElementById('tree-toggle').dataset.collapsed
    }));
    assert.deepEqual(restored, {
      language: 'en', playlist: 'Saved library', track: 'Saved song', collapsed: 'true'
    });
    for (const language of ['zh', 'en']) {
      await page.evaluate(language => setLanguage(language), language);
      assert.equal(await page.locator('[data-i18n="appTitle"]').textContent(), '六日');
      assert.doesNotMatch(await page.locator('body').textContent(), obsoleteBranding);
      assert.doesNotMatch(await page.locator('#playlist-name-input').getAttribute('placeholder'), obsoleteBranding);
    }

    const downloadReady = page.waitForEvent('download');
    await page.locator('#export-playlist-btn').dispatchEvent('click');
    const download = await downloadReady;
    assert.match(download.suggestedFilename(), /^six-days-music-playlists-\d{4}-\d{2}-\d{2}\.json$/);
    const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(exported.playlists[0].name, 'Saved library');
    assert.equal(exported.playlists[0].tracks[0].title, 'Saved song');
    assert.doesNotMatch(await page.locator('body').textContent(), obsoleteBranding);

    await page.screenshot({ path: resolve(output, `${mode}.png`), fullPage: true });
    await page.locator('#shortcut-toggle-btn').dispatchEvent('click');
    assert.equal(await page.locator('#shortcut-modal.show').count(), 1);
    assert.doesNotMatch(await page.locator('#shortcut-modal').textContent(), obsoleteBranding);
    await page.screenshot({ path: resolve(output, `${mode}-shortcuts.png`), fullPage: true });
    assert.deepEqual(errors, []);
    console.log(`PASS ${mode}: branding, both languages, saved library, export, and shortcuts`);
    await context.close();
  }
  console.log('PASS Pages excludes the obsolete mascot asset');
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
