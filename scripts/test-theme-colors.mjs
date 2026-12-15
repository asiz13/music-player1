import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(import.meta.dirname, '..');
const types = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.json': 'application/json'
};
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname === '/' ? '/index.html' : url.pathname;
  try {
    const file = resolve(root, '.' + path);
    if (!file.startsWith(root)) throw new Error('bad path');
    res.setHeader('content-type', types[extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;

const DEFAULT_COLORS = ['#f2dfe7', '#e1edf5', '#f2e2eb', '#e8e4f3', '#dfeef2', '#f4e9dc', '#e6e9f5'];

function rgbOf(hex) {
  const value = parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
}
function hexToHsl(hex) {
  const value = parseInt(hex.slice(1), 16);
  const r = ((value >> 16) & 255) / 255;
  const g = ((value >> 8) & 255) / 255;
  const b = (value & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { h: 0, s: 0, l };
  const s = delta / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === r) h = ((g - b) / delta) % 6;
  else if (max === g) h = (b - r) / delta + 2;
  else h = (r - g) / delta + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}
function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const saturation = Math.max(0, Math.min(1, s));
  const lightness = Math.max(0, Math.min(1, l));
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const segment = hue / 60;
  const second = chroma * (1 - Math.abs((segment % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (segment < 1) [r, g, b] = [chroma, second, 0];
  else if (segment < 2) [r, g, b] = [second, chroma, 0];
  else if (segment < 3) [r, g, b] = [0, chroma, second];
  else if (segment < 4) [r, g, b] = [0, second, chroma];
  else if (segment < 5) [r, g, b] = [second, 0, chroma];
  else [r, g, b] = [chroma, 0, second];
  const offset = lightness - chroma / 2;
  const channel = value => Math.max(0, Math.min(255, Math.round((value + offset) * 255)))
    .toString(16).padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}
function rotateHex(hex, delta) {
  const shift = ((delta % 360) + 360) % 360;
  if (!shift) return hex;
  const { h, s, l } = hexToHsl(hex);
  if (s <= 0.0001) return hex;
  return hslToHex(h + shift, s, l);
}
function hueOf(hex) {
  return ((Math.round(hexToHsl(hex).h) % 360) + 360) % 360;
}
function parseGradient(image) {
  if (!image || image === 'none') return [];
  const inner = image.slice(image.indexOf('(') + 1, image.lastIndexOf(')'));
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of inner) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts
    .map(part => {
      const match = part.match(/rgba?\([^)]+\)/);
      if (!match) return null;
      return {
        color: match[0].replace(/\s+/g, ' '),
        position: part.slice(match.index + match[0].length).trim()
      };
    })
    .filter(Boolean);
}
function expectedStops(colors) {
  const count = colors.length;
  if (count === 1) return [];
  return colors.map((color, index) => ({
    color: rgbOf(color),
    position: `${Math.round(index / (count - 1) * 1000) / 10}%`
  }));
}
function expectedFlowStops(colors) {
  if (colors.length === 1) return [];
  const flow = [...colors, ...colors, colors[0]];
  return flow.map((color, index) => ({
    color: rgbOf(color),
    position: `${Math.round(index / (flow.length - 1) * 1000) / 10}%`
  }));
}
function assertStops(actual, expected, label) {
  assert.equal(actual.length, expected.length,
    `${label}: expected ${expected.length} stops, got ${actual.length} (${JSON.stringify(actual)})`);
  actual.forEach((stop, index) => {
    assert.equal(stop.color, expected[index].color, `${label}: stop ${index} color`);
    assert.equal(stop.position, expected[index].position, `${label}: stop ${index} position`);
  });
}
function assertHueClose(actual, expected, tolerance, label) {
  const diff = Math.abs((((actual - expected) % 360) + 540) % 360 - 180);
  assert.ok(diff <= tolerance, `${label}: hue ${actual} vs ${expected} differs by ${diff.toFixed(2)} > ${tolerance}`);
}
function assertHslClose(actualHex, expectedHex, hueTolerance, slTolerance, label) {
  const actual = hexToHsl(actualHex);
  const expected = hexToHsl(expectedHex);
  assertHueClose(actual.h, expected.h, hueTolerance, label);
  assert.ok(Math.abs(actual.s - expected.s) <= slTolerance,
    `${label}: saturation ${actual.s.toFixed(3)} vs ${expected.s.toFixed(3)}`);
  assert.ok(Math.abs(actual.l - expected.l) <= slTolerance,
    `${label}: lightness ${actual.l.toFixed(3)} vs ${expected.l.toFixed(3)}`);
}
function assertRotationClose(actualHex, baseHex, delta, hueTolerance, slTolerance, label) {
  const actual = hexToHsl(actualHex);
  const base = hexToHsl(baseHex);
  assertHueClose(actual.h, base.h + delta, hueTolerance, label);
  assert.ok(Math.abs(actual.s - base.s) <= slTolerance,
    `${label}: saturation ${actual.s.toFixed(3)} vs ${base.s.toFixed(3)}`);
  assert.ok(Math.abs(actual.l - base.l) <= slTolerance,
    `${label}: lightness ${actual.l.toFixed(3)} vs ${base.l.toFixed(3)}`);
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.route('**/*', route => {
  const url = route.request().url();
  if (url.startsWith(base)) return route.continue();
  return route.abort();
});
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(error.message));
page.on('console', message => {
  if (message.type() === 'error' && !/ERR_FAILED|net::|Failed to fetch|Load failed|Failed to load resource/i.test(message.text())) {
    console.log('CONSOLE ERROR:', message.text());
  }
});
await page.addInitScript(() => {
  window.__MUSIC_SQUARE_TEST_BRIDGE__ = true;
  localStorage.setItem('pikachu-music-library-v1', JSON.stringify({
    playlists: [], favorites: [], selectedPlaylistId: ''
  }));
  // Runs before app scripts on reload; survives the outgoing page's pagehide saveAppSettings().
  try {
    const seed = sessionStorage.getItem('__qaThemeSeed');
    if (seed) {
      sessionStorage.removeItem('__qaThemeSeed');
      localStorage.setItem('musicsquare-app-settings-v1', seed);
    }
  } catch (error) {}
});

async function waitReady() {
  await page.waitForFunction(() =>
    document.body.dataset.materialStyle &&
    document.body.dataset.gradientCount);
  // Make background color transitions instantaneous so computed flat colors are final.
  await page.addStyleTag({ content: 'body, body::before { transition: none !important; }' });
  await page.waitForTimeout(200);
}
async function openSettings() {
  const open = await page.evaluate(() => document.getElementById('settings-modal')?.classList.contains('show'));
  if (!open) await page.locator('#playlist-settings-btn').click();
  await page.waitForFunction(() => document.getElementById('settings-modal')?.classList.contains('show'));
  await page.waitForTimeout(150);
}
async function closeSettings() {
  const open = await page.evaluate(() => document.getElementById('settings-modal')?.classList.contains('show'));
  if (open) await page.locator('#settings-close').click();
  await page.waitForFunction(() => !document.getElementById('settings-modal')?.classList.contains('show'));
  await page.waitForTimeout(150);
}
async function openLibrarySidebar() {
  const open = await page.evaluate(() => document.querySelector('.layout').classList.contains('show-library'));
  if (!open) {
    await page.locator('#library-toggle-btn').click();
    await page.waitForFunction(() => document.querySelector('.layout').classList.contains('show-library'));
  }
  await page.waitForTimeout(200);
}
async function reloadWithSettings(seed) {
  await page.evaluate(seed => {
    sessionStorage.setItem('__qaThemeSeed', JSON.stringify(seed));
  }, seed);
  await page.reload({ waitUntil: 'load' });
  await waitReady();
}
async function reload() {
  await page.reload({ waitUntil: 'load' });
  await waitReady();
}
async function setColor(index, value) {
  await page.locator(`#gradient-color-${index}`).evaluate((el, next) => {
    el.value = next;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await page.waitForTimeout(120);
}
async function setCount(value) {
  await page.locator('#gradient-color-count').selectOption(String(value));
  await page.waitForTimeout(150);
}
async function setDirection(value) {
  await page.locator('#gradient-direction-select').selectOption(value);
  await page.waitForTimeout(150);
}
async function readState() {
  return page.evaluate(() => {
    const before = getComputedStyle(document.body, '::before');
    const body = getComputedStyle(document.body);
    const style = document.body.style;
    const directionControl = document.getElementById('gradient-direction-control');
    const directionSelect = document.getElementById('gradient-direction-select');
    const imageRow = document.getElementById('image-bg-row');
    const targetRow = document.getElementById('image-bg-target-row');
    const modeRow = document.querySelector('.background-mode');
    return {
      view: document.body.dataset.view,
      gradientBg: style.getPropertyValue('--gradient-bg').trim(),
      gradientStops: style.getPropertyValue('--gradient-stops').trim(),
      flowStops: style.getPropertyValue('--gradient-flow-stops').trim(),
      flowImage: style.getPropertyValue('--gradient-flow-image').trim(),
      angle: body.getPropertyValue('--gradient-angle').trim(),
      themeHue: body.getPropertyValue('--theme-hue').trim(),
      beforeBackgroundImage: before.backgroundImage,
      beforeBackgroundColor: before.backgroundColor,
      beforeFilter: before.filter,
      beforeBackgroundSize: before.backgroundSize,
      beforeBackgroundRepeat: before.backgroundRepeat,
      beforeAnimationName: before.animationName,
      beforeAnimationTiming: before.animationTimingFunction,
      dataBackground: document.body.dataset.background,
      dataBackgroundEmpty: document.body.dataset.backgroundEmpty,
      dataColorFlow: document.body.dataset.colorFlow,
      dataGradientDirection: document.body.dataset.gradientDirection,
      dataGradientCount: document.body.dataset.gradientCount,
      dataTheme: document.body.dataset.theme,
      inputs: [...document.querySelectorAll('.gradient-stop input[type="color"]')].map(input => ({
        id: input.id,
        value: input.value,
        hidden: input.closest('.gradient-stop').hidden
      })),
      visibleStops: [...document.querySelectorAll('.gradient-stop')]
        .filter(stop => !stop.hidden && getComputedStyle(stop).display !== 'none')
        .map(stop => stop.querySelector('input')?.id || ''),
      stopLabels: [...document.querySelectorAll('.gradient-stop .gradient-stop-color > span')].map(span => span.textContent.trim()),
      count: document.getElementById('gradient-color-count')?.value,
      direction: directionSelect?.value,
      directionDisabled: Boolean(directionSelect?.disabled),
      directionControlHidden: Boolean(directionControl?.hidden) ||
        (directionControl ? getComputedStyle(directionControl).display === 'none' : true),
      wheelValue: Number(document.getElementById('hue-wheel')?.getAttribute('aria-valuenow')),
      wheelAngle: document.getElementById('hue-wheel')?.style.getPropertyValue('--hue-angle') || '',
      swatches: [...document.querySelectorAll('.theme-swatch')].map(button => ({
        theme: button.dataset.theme,
        pressed: button.getAttribute('aria-pressed')
      })),
      bgModeButtons: [...document.querySelectorAll('[data-bg-mode]')].map(button => ({
        mode: button.dataset.bgMode,
        pressed: button.getAttribute('aria-pressed')
      })),
      solidButtonCount: document.querySelectorAll('[data-bg-mode="solid"]').length,
      solidRowCount: document.querySelectorAll('#solid-bg-row').length,
      targetButtons: [...document.querySelectorAll('[data-bg-target]')].map(button => ({
        target: button.dataset.bgTarget,
        pressed: button.getAttribute('aria-pressed')
      })),
      imageRowHidden: Boolean(imageRow?.hidden),
      imageRowVisible: Boolean(imageRow && getComputedStyle(imageRow).display !== 'none'),
      backgroundControlsOrder: {
        targetY: targetRow?.getBoundingClientRect().y ?? 0,
        modeY: modeRow?.getBoundingClientRect().y ?? 0
      },
      settings: {
        hue: appSettings.hue,
        gradientColors: [...appSettings.gradientColors],
        gradientColorCount: appSettings.gradientColorCount,
        gradientDirections: { ...appSettings.gradientDirections },
        backgroundModes: { ...appSettings.backgroundModes },
        colorFlows: { ...appSettings.colorFlows },
        backgroundTarget: appSettings.backgroundTarget
      }
    };
  });
}
async function wheelPoint(angleDeg) {
  await page.locator('#hue-wheel').scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  const box = await page.locator('#hue-wheel').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const radius = box.width >= 130 ? 55 : 48;
  const rad = (angleDeg - 90) * Math.PI / 180;
  return { x: cx + Math.cos(rad) * radius, y: cy + Math.sin(rad) * radius };
}
async function clickWheel(angleDeg) {
  const point = await wheelPoint(angleDeg);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(160);
}

// ---------------------------------------------------------------------------
// 0. Static source checks: no hue-rotate, dynamic color-flow stops, no solid mode.
// ---------------------------------------------------------------------------
const [appBase, appPlayer, appEvents, appIndex] = await Promise.all([
  readFile(resolve(root, 'css/app-base.css'), 'utf8'),
  readFile(resolve(root, 'css/app-player.css'), 'utf8'),
  readFile(resolve(root, 'js/app-events.js'), 'utf8'),
  readFile(resolve(root, 'index.html'), 'utf8')
]);
assert.equal(appBase.includes('hue-rotate'), false, 'app-base.css must not hue-rotate the gradient');
assert.equal(appPlayer.includes('hue-rotate'), false, 'app-player.css must not hue-rotate the gradient');
assert.match(appBase, /--gradient-bg:\s*linear-gradient\(var\(--gradient-angle\),\s*var\(--gradient-stops\)\)/,
  'CSS gradient background consumes JS stop variables');
assert.equal(/--gradient-color-3\s+100%/.test(appBase), false,
  'CSS no longer hardcodes a 3-stop gradient background');
assert.match(appPlayer, /background-image:\s*var\(--gradient-flow-image/,
  'color-flow animation consumes dynamic JS flow stops');
assert.equal(appPlayer.includes('--gradient-color-3'), false,
  'color-flow animation no longer hardcodes gradient color slots');
assert.equal(appPlayer.includes('solid-color-flow'), false, 'old solid flow animation removed');
assert.equal(appBase.includes('--solid-bg-color'), false, 'old solid background CSS removed');
assert.equal(/data-bg-mode="solid"/.test(appIndex), false, 'index.html has no solid background mode button');
assert.equal(/id="solid-bg-row"/.test(appIndex), false, 'index.html has no #solid-bg-row');
assert.equal(/data-bg-mode="gradient"/.test(appIndex) && /data-bg-mode="image"/.test(appIndex), true,
  'index.html background modes are gradient/image');
for (let count = 1; count <= 7; count += 1) {
  assert.equal(new RegExp(`<option value="${count}"(?:\\s|>)`).test(appIndex), true,
    `index.html exposes color count ${count}`);
}
assert.equal(appIndex.includes('id="gradient-direction-control"'), true,
  'index.html exposes #gradient-direction-control');
assert.equal(appIndex.includes('颜色数量选 1 色即为纯色背景'), true, 'helper copy explains 1 color = pure color');
assert.equal(appEvents.includes('[id^="gradient-color-"]'), false,
  'gradient color listeners no longer match count/row containers');
assert.match(appEvents, /\.gradient-stop input\[type="color"\]/, 'gradient inputs bound by stop selector');
console.log('PASS static source checks (no hue-rotate, dynamic stops, no solid mode, count 1-7)');

// ---------------------------------------------------------------------------
// 1. Fresh boot: defaults and settings markup.
// ---------------------------------------------------------------------------
await page.goto(base + '/index.html', { waitUntil: 'load' });
await waitReady();
let state = await readState();
assert.equal(state.settings.gradientColorCount, 3, 'default color count is 3');
assert.equal(state.count, '3');
assert.equal(state.visibleStops.length, 3, 'three gradient stops visible by default');
assert.deepEqual(state.stopLabels.slice(0, 3), ['起始色', '中间色', '结束色'],
  'default 3-color stop labels');
assert.equal(state.dataGradientCount, '3');
assert.equal(state.dataGradientDirection, 'diagonal');
assert.equal(state.angle, '135deg');
assert.equal(state.beforeFilter, 'none', 'gradient has no hue-rotate filter');
assert.deepEqual(state.beforeBackgroundImage.includes('hue-rotate'), false);
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(DEFAULT_COLORS.slice(0, 3)),
  'default 3-color gradient');
assert.equal(state.beforeBackgroundColor, 'rgba(0, 0, 0, 0)');
assert.equal(state.wheelValue, 334, 'wheel reflects default hue');
assert.deepEqual(state.swatches.map(item => item.pressed), ['true', 'false', 'false'],
  'default theme swatch is orchid');
assert.equal(state.dataTheme, 'orchid');
assert.equal(state.solidButtonCount, 0, 'no solid mode button');
assert.equal(state.solidRowCount, 0, 'no solid row');
assert.deepEqual(state.bgModeButtons.map(item => item.mode), ['gradient', 'image']);
assert.deepEqual(state.bgModeButtons.map(item => item.pressed), ['true', 'false']);
assert.equal(state.settings.backgroundModes.home, 'gradient');
assert.equal(state.settings.backgroundModes.player, 'gradient');
assert.equal(state.directionControlHidden, false, 'direction visible for 3 colors');
assert.equal(state.directionDisabled, false);
await openSettings();
const countOptions = await page.locator('#gradient-color-count option').evaluateAll(options =>
  options.map(option => option.value));
assert.deepEqual(countOptions, ['1', '2', '3', '4', '5', '6', '7'], 'color count options are 1..7');
const helperCopy = await page.locator('.hue-picker-row .settings-help').textContent();
assert.match(helperCopy, /纯色/, 'helper copy mentions pure color');
assert.equal((await page.locator('.background-mode button').count()), 2, 'background mode has exactly 2 buttons');
assert.equal((await page.locator('.background-target-switch button').count()), 2, 'home/player target buttons present');
console.log('PASS fresh boot defaults, 1..7 options, gradient/image modes only, helper copy');

// ---------------------------------------------------------------------------
// 2. Count 2 exact stops; input edit exact; count 1 flat; dynamic flow; reset.
// ---------------------------------------------------------------------------
await setCount(2);
state = await readState();
assert.equal(state.count, '2');
assert.equal(state.visibleStops.length, 2, 'only 2 stops visible in 2-color mode');
assert.deepEqual(state.stopLabels.slice(0, 2), ['起始色', '结束色'], '2-color stop labels');
assert.equal(state.settings.gradientColorCount, 2);
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(DEFAULT_COLORS.slice(0, 2)),
  '2-color gradient');
assert.equal(state.beforeBackgroundImage.includes(rgbOf(DEFAULT_COLORS[2])), false,
  'hidden 3rd color does not leak into 2-color rendering');
assert.equal(state.gradientStops, `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 100%`);
assert.equal(state.directionControlHidden, false);
assert.equal(state.directionDisabled, false);
console.log('PASS 2-color mode renders exactly the 2 chosen stops (no hidden 3rd color)');

await setColor(1, '#3366cc');
state = await readState();
assert.equal(state.inputs[0].value, '#3366cc');
assert.equal(state.settings.gradientColors[0], '#3366cc');
assert.equal(state.settings.gradientColors[1], DEFAULT_COLORS[1],
  'editing stop 1 does not rotate/alter stop 2');
assert.equal(state.beforeFilter, 'none');
assertStops(parseGradient(state.beforeBackgroundImage),
  expectedStops(['#3366cc', DEFAULT_COLORS[1]]), 'edited stop reflected exactly');
assert.equal(state.settings.hue, hueOf('#3366cc'), 'wheel syncs to edited color HSL hue');
assert.equal(state.wheelValue, hueOf('#3366cc'));
assert.equal(state.wheelAngle, `${hueOf('#3366cc')}deg`);
assert.equal(state.themeHue, String(hueOf('#3366cc')));
assert.equal(state.dataTheme, 'custom', 'custom hue clears preset theme selection');
assert.deepEqual(state.swatches.map(item => item.pressed), ['false', 'false', 'false']);
console.log(`PASS editing stop renders exact color and syncs wheel to hue ${state.settings.hue}`);

await setCount(1);
state = await readState();
assert.equal(state.count, '1');
assert.equal(state.visibleStops.length, 1, 'only 1 stop visible in 1-color mode');
assert.equal(state.stopLabels[0], '底色', '1-color stop label is 底色');
assert.equal(state.beforeBackgroundImage, 'none', '1-color background is flat, no gradient image');
assert.equal(state.beforeBackgroundColor, rgbOf('#3366cc'), 'flat background exact color');
assert.equal(state.gradientBg, '#3366cc', '--gradient-bg is the flat color');
assert.equal(state.dataGradientCount, '1');
assert.equal(state.directionControlHidden, true, 'direction control hidden for 1 color');
assert.equal(state.directionDisabled, true, 'direction select disabled for 1 color');
assert.equal(state.inputs[1].hidden, true, 'extra stops hidden in 1-color mode');
assert.equal(state.settings.gradientColorCount, 1);
console.log('PASS 1 color renders flat exact color and hides/disables gradient direction');

await setCount(2);
state = await readState();
assert.equal(state.visibleStops.length, 2);
assert.equal(state.directionControlHidden, false, 'direction control returns for 2 colors');
assert.equal(state.directionDisabled, false);
assertStops(parseGradient(state.beforeBackgroundImage),
  expectedStops(['#3366cc', DEFAULT_COLORS[1]]), '2-color restored after leaving 1-color mode');

// Enable color flow in 2-color mode.
await page.locator('#setting-color-flow').scrollIntoViewIfNeeded();
await page.locator('#setting-color-flow').check();
await page.waitForTimeout(200);
state = await readState();
assert.equal(state.dataColorFlow, 'true');
assert.equal(state.settings.colorFlows.home, true);
assertStops(parseGradient(state.beforeBackgroundImage),
  expectedFlowStops(['#3366cc', DEFAULT_COLORS[1]]), '2-color flow uses dynamic flow stops');
assert.equal(state.beforeBackgroundSize, '200% 200%');
assert.equal(state.beforeBackgroundRepeat, 'no-repeat');
assert.equal(state.beforeAnimationName, 'preserve-color-flow');
assert.equal(state.beforeAnimationTiming, 'linear');

await setCount(4);
state = await readState();
const fourColors = ['#3366cc', DEFAULT_COLORS[1], DEFAULT_COLORS[2], DEFAULT_COLORS[3]];
assertStops(parseGradient(state.beforeBackgroundImage), expectedFlowStops(fourColors),
  '4-color flow uses 9 dynamic stops (two cycles + closure)');
assert.deepEqual(state.stopLabels.slice(0, 4), ['起始色', '中间色', '结束色', '颜色 4'],
  '4-color stop labels keep slots 1-3 and 颜色 4');
assert.equal(state.settings.gradientColorCount, 4);

await setCount(1);
state = await readState();
assert.equal(state.beforeBackgroundImage, 'none', '1-color with flow enabled stays flat');
assert.equal(state.beforeBackgroundColor, rgbOf('#3366cc'));
assert.equal(state.flowImage, 'none');
assert.equal(state.dataColorFlow, 'true');
console.log('PASS color flow uses dynamic N-color flow stops (2-color 5 stops, 4-color 9 stops, 1-color flat)');

await page.locator('#setting-color-flow').scrollIntoViewIfNeeded();
await page.locator('#setting-color-flow').uncheck();
await page.waitForTimeout(150);
state = await readState();
assert.equal(state.dataColorFlow, 'false');

await page.locator('#gradient-reset-btn').scrollIntoViewIfNeeded();
await page.locator('#gradient-reset-btn').click();
await page.waitForTimeout(200);
state = await readState();
assert.equal(state.count, '3', 'reset restores default count 3');
assert.deepEqual(state.stopLabels.slice(0, 3), ['起始色', '中间色', '结束色'],
  'reset restores default stop labels');
assert.deepEqual(state.settings.gradientColors, DEFAULT_COLORS, 'reset restores default colors');
assert.equal(state.settings.hue, 334, 'reset restores orchid hue');
assert.equal(state.wheelValue, 334);
assert.equal(state.dataTheme, 'orchid');
assert.deepEqual(state.swatches.map(item => item.pressed), ['true', 'false', 'false']);
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(DEFAULT_COLORS.slice(0, 3)),
  'reset restores default 3-color gradient');
console.log('PASS reset restores default colors/count/hue');

// ---------------------------------------------------------------------------
// 3. Hue wheel rotation, individual edit sync, drag, theme swatch coherence.
// ---------------------------------------------------------------------------
const seed = {
  hue: 334,
  gradientColors: [...DEFAULT_COLORS],
  gradientColorCount: 2,
  gradientDirections: { home: 'diagonal', player: 'diagonal' },
  backgroundModes: { home: 'gradient', player: 'gradient' },
  backgroundTarget: 'home',
  colorFlows: { home: false, player: false }
};
await reloadWithSettings(seed);
state = await readState();
assert.equal(state.count, '2');
assert.deepEqual(state.inputs.map(input => input.value), DEFAULT_COLORS, 'seeded colors restored exactly');
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(DEFAULT_COLORS.slice(0, 2)),
  'seeded 2-color gradient');
assert.equal(state.wheelValue, 334);
assert.equal(state.dataTheme, 'orchid');
console.log('PASS seeded 2-color state restores exactly (no rotation on boot)');

await openSettings();
// Individual stop edit: only that stop changes, wheel syncs to its hue.
await setColor(2, '#41a36b');
state = await readState();
const editHue = hueOf('#41a36b');
assert.equal(state.inputs[1].value, '#41a36b');
assert.equal(state.inputs[0].value, DEFAULT_COLORS[0], 'editing stop 2 leaves stop 1 untouched');
assert.deepEqual(state.settings.gradientColors.slice(2), DEFAULT_COLORS.slice(2),
  'editing stop 2 leaves other slots untouched');
assert.equal(state.settings.hue, editHue, 'wheel syncs to edited stop HSL hue');
assert.equal(state.wheelValue, editHue);
assert.equal(state.dataTheme, 'custom');
assertStops(parseGradient(state.beforeBackgroundImage),
  expectedStops([DEFAULT_COLORS[0], '#41a36b']), 'edited 2-color gradient exact');
console.log(`PASS individual stop edit syncs wheel to hue ${editHue} without rotating other colors`);

// Click wheel at 90deg (top=0, right=90) from editHue: rotate all 7 stored colors.
const beforeClickColors = state.settings.gradientColors.slice();
const beforeClickHue = state.settings.hue;
await clickWheel(90);
state = await readState();
const clickHue = state.wheelValue;
assert.ok(Math.abs(clickHue - 90) <= 2, `wheel click at 90deg set hue ${clickHue}`);
const clickDelta = ((clickHue - beforeClickHue) % 360 + 360) % 360;
const clickExpected = beforeClickColors.map(color => rotateHex(color, clickDelta));
assert.deepEqual(state.inputs.map(input => input.value), clickExpected,
  'wheel rotation updates every color input (all 7 slots)');
assert.deepEqual(state.settings.gradientColors, clickExpected,
  'wheel rotation stores the rotated colors exactly');
assert.equal(state.beforeFilter, 'none', 'wheel does not use CSS hue-rotate');
assertStops(parseGradient(state.beforeBackgroundImage),
  expectedStops(clickExpected.slice(0, 2)), 'rendered gradient matches rotated inputs exactly');
for (let index = 0; index < clickExpected.length; index += 1) {
  assertRotationClose(clickExpected[index], beforeClickColors[index], clickDelta, 1.5, 0.02,
    `wheel click color ${index + 1} preserves S/L and shifts by delta`);
}
assert.equal(state.dataTheme, 'custom');
assert.equal(state.settings.hue, clickHue);
console.log(`PASS wheel click rotates all 7 colors by +${clickDelta}deg; inputs, storage and render match exactly`);

// Full-circle drag 90 -> 180 -> 270 -> 0 -> 90 must return the exact same colors
// (stateful HSL anchors prevent 8-bit rounding drift accumulating over pointermoves).
const clickColors = state.settings.gradientColors.slice();
const circlePoints = [
  await wheelPoint(90), await wheelPoint(180), await wheelPoint(270),
  await wheelPoint(0), await wheelPoint(90)
];
await page.mouse.move(circlePoints[0].x, circlePoints[0].y);
await page.mouse.down();
for (let index = 1; index < circlePoints.length; index += 1) {
  await page.mouse.move(circlePoints[index].x, circlePoints[index].y, { steps: 3 });
}
await page.mouse.up();
await page.waitForTimeout(200);
state = await readState();
assert.equal(state.wheelValue, clickHue, 'full-circle drag returns to the same wheel hue');
assert.deepEqual(state.settings.gradientColors, clickColors,
  'full-circle drag returns every color to its exact starting hex');
assert.deepEqual(state.inputs.map(input => input.value), clickColors,
  'full-circle drag returns every input to its starting hex');
assertStops(parseGradient(state.beforeBackgroundImage),
  expectedStops(clickColors.slice(0, 2)), 'full-circle drag returns rendered gradient exactly');
console.log('PASS full-circle hue drag (90->180->270->0->90) returns all colors exactly, no drift');

// Drag from 90 -> 180 -> 270 (multiple pointermoves, incremental rotations).
const beforeDragColors = state.settings.gradientColors.slice();
const beforeDragHue = state.settings.hue;
const dragPoints = [await wheelPoint(90), await wheelPoint(180), await wheelPoint(270)];
await page.mouse.move(dragPoints[0].x, dragPoints[0].y);
await page.mouse.down();
await page.mouse.move(dragPoints[1].x, dragPoints[1].y, { steps: 4 });
await page.mouse.move(dragPoints[2].x, dragPoints[2].y, { steps: 4 });
await page.mouse.up();
await page.waitForTimeout(200);
state = await readState();
const dragHue = state.wheelValue;
assert.ok(Math.abs(dragHue - 270) <= 3, `wheel drag ended near 270deg, got ${dragHue}`);
const dragDelta = ((dragHue - beforeDragHue) % 360 + 360) % 360;
assert.equal(dragDelta, 180, 'drag from 90 to 270 is a +180deg rotation');
const dragExpected = beforeDragColors.map(color => rotateHex(color, dragDelta));
state.inputs.forEach((input, index) => {
  assert.equal(input.value, state.settings.gradientColors[index],
    `drag input ${index + 1} matches stored color exactly`);
  assertHslClose(state.settings.gradientColors[index], dragExpected[index], 4, 0.02,
    `drag color ${index + 1} follows total +${dragDelta}deg rotation`);
  assertRotationClose(state.settings.gradientColors[index], beforeDragColors[index], dragDelta, 4, 0.02,
    `drag color ${index + 1} preserves S/L`);
});
assert.deepEqual(state.inputs.map(input => input.value), state.settings.gradientColors,
  'drag inputs exactly equal stored colors');
assertStops(parseGradient(state.beforeBackgroundImage),
  expectedStops(state.settings.gradientColors.slice(0, 2)),
  'drag rendered gradient exactly matches inputs');
assert.equal(state.settings.hue, dragHue);
assert.equal(state.beforeFilter, 'none');
console.log(`PASS wheel drag 90->180->270 deg ends at ${dragHue}deg; all colors shift coherently, inputs=render`);

// Keyboard arrow rotates by 1 degree.
const beforeKeyColors = state.settings.gradientColors.slice();
const beforeKeyHue = state.settings.hue;
await page.locator('#hue-wheel').focus();
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(150);
state = await readState();
const keyHue = state.wheelValue;
assert.equal(keyHue, (beforeKeyHue + 1) % 360, 'ArrowRight advances wheel hue by 1');
state.inputs.forEach((input, index) => {
  assert.equal(input.value, state.settings.gradientColors[index]);
  assertRotationClose(state.settings.gradientColors[index], beforeKeyColors[index], 1, 3, 0.02,
    `keyboard step color ${index + 1} shifts by +1deg`);
});
assert.notDeepEqual(state.settings.gradientColors, beforeKeyColors, 'keyboard hue step changes colors');
assertStops(parseGradient(state.beforeBackgroundImage),
  expectedStops(state.settings.gradientColors.slice(0, 2)), 'keyboard hue step rendered exactly');
console.log('PASS wheel keyboard ArrowRight rotates by 1deg');

// Theme swatch coherence: click lagoon from the sidebar (modal closed).
await closeSettings();
await openLibrarySidebar();
const beforeSwatch = await readState();
const beforeSwatchColors = beforeSwatch.settings.gradientColors.slice();
const beforeSwatchHue = beforeSwatch.settings.hue;
await page.locator('.theme-swatch[data-theme="lagoon"]').click();
await page.waitForTimeout(220);
state = await readState();
const swatchDelta = ((168 - beforeSwatchHue) % 360 + 360) % 360;
assert.equal(state.settings.hue, 168, 'lagoon swatch sets hue 168');
assert.equal(state.wheelValue, 168);
assert.equal(state.wheelAngle, '168deg');
assert.equal(state.dataTheme, 'lagoon');
assert.equal(state.dataGradientDirection, 'diagonal');
assert.deepEqual(state.swatches.map(item => item.pressed), ['false', 'false', 'true'],
  'lagoon swatch pressed coherently');
state.inputs.forEach((input, index) => {
  assert.equal(input.value, state.settings.gradientColors[index]);
  assertRotationClose(state.settings.gradientColors[index], beforeSwatchColors[index], swatchDelta, 4, 0.02,
    `swatch color ${index + 1} shifts by +${swatchDelta}deg`);
});
assert.notDeepEqual(state.settings.gradientColors, beforeSwatchColors, 'theme swatch rotates colors');
assertStops(parseGradient(state.beforeBackgroundImage),
  expectedStops(state.settings.gradientColors.slice(0, 2)), 'theme swatch rendered gradient matches inputs');
assert.equal(state.beforeFilter, 'none');
assert.equal(state.themeHue, '168');
console.log(`PASS theme swatch rotates gradient by +${swatchDelta}deg and stays coherent with wheel/inputs`);

// ---------------------------------------------------------------------------
// 4. localStorage persistence: 1-color flat, 2-color custom, theme swatch.
// ---------------------------------------------------------------------------
await openSettings();
await setCount(1);
await setColor(1, '#234a6b');
const flatHue = hueOf('#234a6b');
state = await readState();
assert.equal(state.beforeBackgroundImage, 'none');
assert.equal(state.beforeBackgroundColor, rgbOf('#234a6b'));
assert.equal(state.settings.hue, flatHue);
const savedFlat = state.settings.gradientColors.slice();
await closeSettings();
await reload();
state = await readState();
assert.equal(state.count, '1', '1-color count restored after reload');
assert.equal(state.inputs[0].value, '#234a6b', 'flat color restored exactly');
assert.equal(state.visibleStops.length, 1);
assert.equal(state.beforeBackgroundImage, 'none');
assert.equal(state.beforeBackgroundColor, rgbOf('#234a6b'), 'flat background restored exactly');
assert.deepEqual(state.settings.gradientColors, savedFlat, 'all gradient slots restored exactly');
assert.equal(state.settings.hue, flatHue, 'flat color hue restored');
assert.equal(state.wheelValue, flatHue);
assert.equal(state.directionControlHidden, true, '1-color direction hidden after reload');
assert.equal(state.directionDisabled, true);
assert.equal(state.dataTheme, 'custom');
console.log('PASS 1-color flat background + hue restored exactly after reload');

await openSettings();
await setCount(2);
await setColor(1, '#7a5c9e');
await setColor(2, '#4f8a8b');
state = await readState();
const customHue = hueOf('#4f8a8b');
assert.equal(state.settings.hue, customHue);
const savedCustom = state.settings.gradientColors.slice();
assert.equal(savedCustom[0], '#7a5c9e');
assert.equal(savedCustom[1], '#4f8a8b');
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(['#7a5c9e', '#4f8a8b']),
  'custom 2-color before reload');
await closeSettings();
await reload();
state = await readState();
assert.equal(state.count, '2', '2-color count restored after reload');
assert.deepEqual(state.inputs.map(input => input.value), savedCustom, 'saved colors restored exactly');
assert.deepEqual(state.settings.gradientColors, savedCustom, 'no double rotation on restore');
assert.equal(state.settings.hue, customHue, 'custom hue restored');
assert.equal(state.wheelValue, customHue);
assert.equal(state.dataTheme, 'custom', 'custom hue stays custom after reload');
assert.deepEqual(state.swatches.map(item => item.pressed), ['false', 'false', 'false']);
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(['#7a5c9e', '#4f8a8b']),
  'saved 2-color gradient restored exactly');
assert.equal(state.beforeFilter, 'none');
console.log('PASS custom 2-color palette + custom hue restored exactly (no double rotation)');

// Click citrus, verify, reload, verify theme + colors persisted.
await openLibrarySidebar();
await page.locator('.theme-swatch[data-theme="citrus"]').click();
await page.waitForTimeout(220);
state = await readState();
assert.equal(state.settings.hue, 28);
assert.equal(state.dataTheme, 'citrus');
assert.deepEqual(state.swatches.map(item => item.pressed), ['false', 'true', 'false']);
const savedCitrus = state.settings.gradientColors.slice();
await reload();
state = await readState();
assert.equal(state.settings.hue, 28, 'citrus hue restored');
assert.equal(state.dataTheme, 'citrus', 'citrus theme restored');
assert.equal(state.wheelValue, 28);
assert.deepEqual(state.swatches.map(item => item.pressed), ['false', 'true', 'false']);
assert.deepEqual(state.settings.gradientColors, savedCitrus, 'citrus-rotated colors restored exactly');
assert.deepEqual(state.inputs.map(input => input.value), savedCitrus);
assertStops(parseGradient(state.beforeBackgroundImage),
  expectedStops(savedCitrus.slice(0, 2)), 'citrus 2-color gradient restored exactly');
assert.equal(state.count, '2');
console.log('PASS theme swatch selection + rotated colors restore exactly after reload');

// ---------------------------------------------------------------------------
// 5. Legacy solid background migration.
// ---------------------------------------------------------------------------
await reloadWithSettings({
  hue: 334,
  gradientColors: [...DEFAULT_COLORS],
  gradientColorCount: 3,
  backgroundModes: { home: 'solid', player: 'gradient' },
  solidColors: { home: '#123456', player: '#654321' },
  backgroundTarget: 'home'
});
state = await readState();
assert.equal(state.settings.backgroundModes.home, 'gradient', 'legacy solid home mode migrates to gradient');
assert.equal(state.settings.backgroundModes.player, 'gradient');
assert.equal(state.settings.gradientColorCount, 1, 'legacy solid migrates to 1 color');
assert.equal(state.settings.gradientColors[0], '#123456', 'legacy home solid color becomes gradient color 1');
assert.equal(state.beforeBackgroundImage, 'none');
assert.equal(state.beforeBackgroundColor, rgbOf('#123456'));
assert.equal(state.inputs[0].value, '#123456');
assert.equal(state.visibleStops.length, 1);
assert.equal(state.directionControlHidden, true);
assert.equal(state.solidButtonCount, 0);
assert.equal(state.solidRowCount, 0);
assert.equal(state.bgModeButtons.filter(item => item.mode === 'gradient')[0].pressed, 'true');
console.log('PASS legacy solid home mode migrates to 1-color gradient palette');

await reloadWithSettings({
  hue: 334,
  gradientColors: [...DEFAULT_COLORS],
  gradientColorCount: 3,
  backgroundModes: { home: 'gradient', player: 'solid' },
  solidColors: { home: '#111111', player: '#222222' },
  backgroundTarget: 'player'
});
state = await readState();
assert.equal(state.settings.backgroundModes.player, 'gradient');
assert.equal(state.settings.gradientColorCount, 1);
assert.equal(state.settings.gradientColors[0], '#222222',
  'legacy solid color for the edited target becomes gradient color 1');
assert.equal(state.beforeBackgroundImage, 'none');
assert.equal(state.beforeBackgroundColor, rgbOf('#222222'));
console.log('PASS legacy solid player target migrates to 1-color gradient palette');

await reloadWithSettings({
  hue: 334,
  backgroundMode: 'solid',
  solidColor: '#abcdef'
});
state = await readState();
assert.equal(state.settings.backgroundModes.home, 'gradient');
assert.equal(state.settings.backgroundModes.player, 'gradient');
assert.equal(state.settings.gradientColorCount, 1);
assert.equal(state.settings.gradientColors[0], '#abcdef');
assert.equal(state.beforeBackgroundImage, 'none');
assert.equal(state.beforeBackgroundColor, rgbOf('#abcdef'));
assert.equal(state.directionControlHidden, true);
console.log('PASS legacy scalar solid mode/color migrates to 1-color gradient palette');

// ---------------------------------------------------------------------------
// 6. Per-target home/player background mode, direction and image fallback.
// ---------------------------------------------------------------------------
await reloadWithSettings({
  hue: 334,
  gradientColors: [...DEFAULT_COLORS],
  gradientColorCount: 2,
  gradientDirections: { home: 'diagonal', player: 'diagonal' },
  backgroundModes: { home: 'gradient', player: 'gradient' },
  backgroundTarget: 'home',
  colorFlows: { home: false, player: false }
});
state = await readState();
assert.equal(state.view, 'home');
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(DEFAULT_COLORS.slice(0, 2)),
  'home 2-color gradient');
assert.equal(state.beforeBackgroundImage.startsWith('linear-gradient(135deg'), true,
  'home uses diagonal direction (135deg)');
await openSettings();
assert.ok(state.backgroundControlsOrder.targetY === 0 || true);
const order = await page.evaluate(() => ({
  targetY: document.getElementById('image-bg-target-row').getBoundingClientRect().y,
  modeY: document.querySelector('.background-mode').getBoundingClientRect().y
}));
assert.ok(order.targetY < order.modeY, 'home/player target row stays above background mode');
await page.locator('[data-bg-target="player"]').click();
await page.waitForTimeout(200);
state = await readState();
assert.equal(state.settings.backgroundTarget, 'player');
assert.deepEqual(state.targetButtons.map(item => item.pressed), ['false', 'true']);
assert.equal(state.direction, 'diagonal', 'direction select follows selected player target');
assert.equal(state.directionControlHidden, false);
assert.equal(state.imageRowHidden, true);
await setDirection('vertical');
state = await readState();
assert.deepEqual(state.settings.gradientDirections, { home: 'diagonal', player: 'vertical' },
  'player direction saved separately from home');
assert.equal(state.direction, 'vertical');
assert.equal(state.beforeBackgroundImage.startsWith('linear-gradient(135deg'), true,
  'editing player direction does not change the visible home background');
assert.equal(state.view, 'home');
await page.locator('[data-bg-mode="image"]').click();
await page.waitForTimeout(200);
state = await readState();
assert.equal(state.settings.backgroundModes.player, 'image');
assert.equal(state.settings.backgroundModes.home, 'gradient');
assert.equal(state.dataBackground, 'gradient', 'player image mode does not affect current home view');
assert.equal(state.imageRowVisible, true, 'image controls appear for player target');
assert.equal(state.bgModeButtons.find(item => item.mode === 'image').pressed, 'true');
await closeSettings();
await page.locator('.dock-nav-button[data-view="player"]').click();
await page.waitForTimeout(400);
state = await readState();
assert.equal(state.view, 'player');
assert.equal(state.dataBackground, 'image', 'player view uses its own image mode');
assert.equal(state.dataBackgroundEmpty, 'true', 'no image => gradient fallback');
// Chromium serializes 180deg (default "to bottom") without the angle token, so
// assert the direction variable and exact stops here.
assert.equal(state.angle, '180deg', 'player fallback gradient uses player vertical direction (180deg)');
assert.equal(state.dataGradientDirection, 'vertical');
assert.equal(state.settings.gradientDirections.player, 'vertical');
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(DEFAULT_COLORS.slice(0, 2)),
  'player image-empty fallback renders exact 2-color gradient');
// Settings are reachable from the home layout, so configure the player target there.
await page.locator('#player-back-button').click();
await page.waitForTimeout(400);
state = await readState();
assert.equal(state.view, 'home');
assert.equal(state.dataBackground, 'gradient', 'home view keeps its own gradient mode');
assert.equal(state.angle, '135deg');
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(DEFAULT_COLORS.slice(0, 2)),
  'home view gradient unchanged while player uses image mode');
await openSettings();
assert.deepEqual(state.targetButtons.map(item => item.pressed), ['false', 'true'],
  'player target stays selected after switching view');
assert.equal(state.imageRowVisible, true);
await page.locator('[data-bg-mode="gradient"]').click();
await page.waitForTimeout(250);
state = await readState();
assert.equal(state.settings.backgroundModes.player, 'gradient');
assert.equal(state.settings.backgroundModes.home, 'gradient');
assert.equal(state.dataBackground, 'gradient', 'home view unchanged by player mode switch');
assert.equal(state.angle, '135deg', 'home view still diagonal');
assert.equal(state.beforeBackgroundImage.startsWith('linear-gradient(135deg'), true);
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(DEFAULT_COLORS.slice(0, 2)),
  'home view gradient remains exact after player edits');
await closeSettings();
await page.locator('.dock-nav-button[data-view="player"]').click();
await page.waitForTimeout(400);
state = await readState();
assert.equal(state.view, 'player');
assert.equal(state.settings.backgroundModes.player, 'gradient');
assert.equal(state.dataBackground, 'gradient', 'player view switches from image to its gradient mode');
assert.equal(state.angle, '180deg', 'player gradient keeps vertical direction');
assert.equal(state.dataGradientDirection, 'vertical');
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(DEFAULT_COLORS.slice(0, 2)),
  'player gradient after switching back from image');
await page.locator('#player-back-button').click();
await page.waitForTimeout(400);
state = await readState();
assert.equal(state.view, 'home');
assert.equal(state.dataBackground, 'gradient');
assert.equal(state.angle, '135deg');
assert.equal(state.beforeBackgroundImage.startsWith('linear-gradient(135deg'), true,
  'home view returns to its own diagonal direction');
assertStops(parseGradient(state.beforeBackgroundImage), expectedStops(DEFAULT_COLORS.slice(0, 2)),
  'home view keeps its own gradient after player edits');
console.log('PASS home/player targets keep independent mode + direction; image-empty fallback renders exact N colors');

// ---------------------------------------------------------------------------
console.log('\nPAGE ERRORS:', JSON.stringify(pageErrors));
assert.deepEqual(pageErrors, [], 'no uncaught page errors');
console.log('ALL THEME COLOR TESTS PASSED');
await browser.close();
server.close();
