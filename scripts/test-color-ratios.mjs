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
const DEFAULT_RATIOS = [34, 33, 33, 25, 20, 17, 15];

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
function equalStaticStops(colors) {
  if (colors.length <= 1) return [];
  return colors.map((color, index) => ({
    color,
    position: `${Math.round(index / (colors.length - 1) * 1000) / 10}%`
  }));
}
function equalFlowStops(colors) {
  if (colors.length <= 1) return [];
  const flow = [...colors, ...colors, colors[0]];
  return flow.map((color, index) => ({
    color,
    position: `${Math.round(index / (flow.length - 1) * 1000) / 10}%`
  }));
}
/* Smooth cumulative-share static stops:
 * c1 0%, c2 s1, c3 s1+s2, ..., cN s1+...+s(N-1), cN 100%. */
function customStaticStops(colors, shares) {
  if (colors.length <= 1) return [];
  const stops = [{ color: colors[0], position: '0%' }];
  let cumulative = 0;
  for (let index = 1; index < colors.length; index += 1) {
    cumulative += shares[index - 1];
    stops.push({
      color: colors[index],
      position: `${Math.round(cumulative * 10) / 10}%`
    });
  }
  stops.push({ color: colors[colors.length - 1], position: '100%' });
  return stops;
}
/* Custom flow: one proportional cycle over 0-50% and a repeated cycle 50-100%. */
function customFlowStops(colors, shares) {
  if (colors.length <= 1) return [];
  const stops = [{ color: colors[0], position: '0%' }];
  let cumulative = 0;
  for (let index = 1; index < colors.length; index += 1) {
    cumulative += shares[index - 1];
    stops.push({
      color: colors[index],
      position: `${Math.round(cumulative * 5) / 10}%`
    });
  }
  stops.push({ color: colors[0], position: '50%' });
  cumulative = 0;
  for (let index = 1; index < colors.length; index += 1) {
    cumulative += shares[index - 1];
    stops.push({
      color: colors[index],
      position: `${Math.round(500 + cumulative * 5) / 10}%`
    });
  }
  stops.push({ color: colors[0], position: '100%' });
  return stops;
}
function computedStops(stops) {
  return stops.map(stop => ({ color: rgbOf(stop.color), position: stop.position }));
}
function varStops(stops) {
  return stops.map(stop => `${stop.color} ${stop.position}`).join(', ');
}
function linearGradient(stops) {
  return `linear-gradient(135deg, ${varStops(stops)})`;
}
function assertStops(actual, expected, label) {
  assert.equal(actual.length, expected.length,
    `${label}: expected ${expected.length} stops, got ${actual.length} (${JSON.stringify(actual)})`);
  actual.forEach((stop, index) => {
    assert.equal(stop.color, expected[index].color, `${label}: stop ${index} color`);
    assert.equal(stop.position, expected[index].position, `${label}: stop ${index} position`);
  });
}
function assertCustomRendering(state, colors, shares, label) {
  const staticStops = customStaticStops(colors, shares);
  const flowStops = customFlowStops(colors, shares);
  assert.equal(state.stops, varStops(staticStops), `${label}: --gradient-stops`);
  assert.equal(state.gradientBg, linearGradient(staticStops), `${label}: --gradient-bg`);
  assert.equal(state.flowStops, varStops(flowStops), `${label}: --gradient-flow-stops`);
  assert.equal(state.flowImage, linearGradient(flowStops), `${label}: --gradient-flow-image`);
  assertStops(parseGradient(state.beforeBackgroundImage), computedStops(staticStops),
    `${label}: ::before static gradient`);
}
function assertEqualRendering(state, colors, label) {
  const staticStops = equalStaticStops(colors);
  const flowStops = equalFlowStops(colors);
  assert.equal(state.stops, varStops(staticStops), `${label}: --gradient-stops`);
  assert.equal(state.gradientBg, linearGradient(staticStops), `${label}: --gradient-bg`);
  assert.equal(state.flowStops, varStops(flowStops), `${label}: --gradient-flow-stops`);
  assert.equal(state.flowImage, linearGradient(flowStops), `${label}: --gradient-flow-image`);
  assertStops(parseGradient(state.beforeBackgroundImage), computedStops(staticStops),
    `${label}: ::before static gradient`);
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
    const seed = sessionStorage.getItem('__qaRatioSeed');
    if (seed) {
      sessionStorage.removeItem('__qaRatioSeed');
      localStorage.setItem('musicsquare-app-settings-v1', seed);
    }
  } catch (error) {}
});

async function waitReady() {
  await page.waitForFunction(() =>
    document.body.dataset.materialStyle &&
    document.body.dataset.gradientCount);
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
  await page.waitForTimeout(220);
}
async function reload() {
  await page.reload({ waitUntil: 'load' });
  await waitReady();
}
async function reloadWithSettings(seed) {
  await page.evaluate(nextSeed => {
    sessionStorage.setItem('__qaRatioSeed', JSON.stringify(nextSeed));
  }, seed);
  await reload();
}
async function setColor(index, value) {
  await page.locator(`#gradient-color-${index}`).evaluate((el, next) => {
    el.value = next;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await page.waitForTimeout(140);
}
async function setCount(value) {
  await page.locator('#gradient-color-count').selectOption(String(value));
  await page.waitForTimeout(180);
}
async function setRatio(index, value, eventName = 'input') {
  await page.locator(`#gradient-ratio-${index}`).evaluate((el, payload) => {
    el.value = payload.value;
    el.dispatchEvent(new Event(payload.eventName, { bubbles: true }));
  }, { value: value === null ? '' : String(value), eventName });
  await page.waitForTimeout(160);
}
async function readState() {
  return page.evaluate(() => {
    const before = getComputedStyle(document.body, '::before');
    const body = getComputedStyle(document.body);
    const style = document.body.style;
    const ratioInputs = [...document.querySelectorAll('.gradient-ratio-input')].map(input => {
      const stop = input.closest('.gradient-stop');
      const row = input.closest('.gradient-ratio');
      return {
        id: input.id,
        value: input.value,
        disabled: input.disabled,
        stopHidden: Boolean(stop?.hidden),
        rowVisible: Boolean(stop && !stop.hidden && row && getComputedStyle(row).display !== 'none'),
        rowOpacity: row ? getComputedStyle(row).opacity : '',
        stopClass: stop?.className || ''
      };
    });
    const count = Number(document.body.dataset.gradientCount || 0);
    return {
      view: document.body.dataset.view,
      gradientBg: style.getPropertyValue('--gradient-bg').trim(),
      stops: style.getPropertyValue('--gradient-stops').trim(),
      flowStops: style.getPropertyValue('--gradient-flow-stops').trim(),
      flowImage: style.getPropertyValue('--gradient-flow-image').trim(),
      angle: body.getPropertyValue('--gradient-angle').trim(),
      beforeBackgroundImage: before.backgroundImage,
      beforeBackgroundColor: before.backgroundColor,
      dataGradientCount: document.body.dataset.gradientCount,
      dataColorFlow: document.body.dataset.colorFlow,
      dataTheme: document.body.dataset.theme,
      dataGradientDirection: document.body.dataset.gradientDirection,
      count: document.getElementById('gradient-color-count')?.value,
      colorFlowChecked: Boolean(document.getElementById('setting-color-flow')?.checked),
      ratioInputs,
      activeRatioInputs: ratioInputs.slice(0, count),
      visibleRatioInputs: ratioInputs.filter(input => input.rowVisible),
      colorInputs: [...document.querySelectorAll('.gradient-stop input[type="color"]')].map(input => ({
        id: input.id,
        value: input.value,
        hidden: input.closest('.gradient-stop').hidden
      })),
      wheelValue: Number(document.getElementById('hue-wheel')?.getAttribute('aria-valuenow')),
      swatches: [...document.querySelectorAll('.theme-swatch')].map(button => ({
        theme: button.dataset.theme,
        pressed: button.getAttribute('aria-pressed')
      })),
      settings: {
        hue: appSettings.hue,
        gradientColors: [...appSettings.gradientColors],
        gradientColorCount: appSettings.gradientColorCount,
        gradientRatios: [...appSettings.gradientRatios],
        gradientRatiosCustom: appSettings.gradientRatiosCustom,
        gradientDirections: { ...appSettings.gradientDirections },
        colorFlows: { ...appSettings.colorFlows },
        backgroundModes: { ...appSettings.backgroundModes },
        backgroundTarget: appSettings.backgroundTarget
      }
    };
  });
}
function assertActiveRatios(state, expected, label) {
  const active = state.settings.gradientRatios.slice(0, state.settings.gradientColorCount);
  assert.deepEqual(active, expected, `${label}: active gradientRatios`);
  assert.equal(active.reduce((sum, value) => sum + value, 0), 100, `${label}: active ratios sum to 100`);
  assert.deepEqual(state.activeRatioInputs.map(input => input.value), expected.map(String),
    `${label}: active ratio inputs show the state shares`);
  state.activeRatioInputs.forEach((input, index) => {
    assert.equal(input.disabled, state.settings.gradientColorCount === 1,
      `${label}: ratio input ${index + 1} enabled/disabled state`);
    assert.equal(input.rowVisible, true, `${label}: ratio input ${index + 1} row visible`);
  });
}

// ---------------------------------------------------------------------------
// 0. Static source checks: state fields, ratio input listeners, markup, CSS.
// ---------------------------------------------------------------------------
const [appState, appSettingsNative, appEvents, appIndex, ratioCss] = await Promise.all([
  readFile(resolve(root, 'js/app-state.js'), 'utf8'),
  readFile(resolve(root, 'js/app-settings-native.js'), 'utf8'),
  readFile(resolve(root, 'js/app-events.js'), 'utf8'),
  readFile(resolve(root, 'index.html'), 'utf8'),
  readFile(resolve(root, 'css/app-color-ratio.css'), 'utf8')
]);
assert.match(appState, /gradientRatios:\s*\[34,\s*33,\s*33,\s*25,\s*20,\s*17,\s*15\]/,
  'appSettings declares the 7 default gradient ratios');
assert.match(appState, /gradientRatiosCustom:\s*false/, 'appSettings declares gradientRatiosCustom');
assert.equal(/playerVisualMode|memoryPhotoKeys|memoryPhotoImages|memoryPhotoObjectUrls/.test(appState), false,
  'memory-mode state fields are removed from app-state.js');
assert.equal(/saved\.(?:playerVisualMode|memoryPhotoKeys|memoryPhotoImages)/.test(appSettingsNative), false,
  'memory-mode saved fields are removed from app-settings-native.js');
assert.equal((appIndex.match(/id="gradient-ratio-\d"/g) || []).length, 7,
  'index.html exposes ratio inputs for all 7 slots');
assert.equal(appEvents.includes('[id^="gradient-color-"]'), false,
  'gradient listeners do not match count/row containers');
assert.match(appEvents, /\.gradient-ratio-input/, 'ratio inputs are bound by class');
assert.match(appEvents, /resetGradientRatios\(/, 'count-change handler resets equal ratios');
assert.match(ratioCss, /\.gradient-stop\.is-single \.gradient-ratio/,
  'CSS dims the ratio row for the single-color stop');
assert.match(ratioCss, /\.gradient-ratio input:disabled/, 'CSS styles disabled ratio inputs');
console.log('PASS static source checks (state defaults, ratio listeners, count reset, single-color CSS)');

// ---------------------------------------------------------------------------
// 1. Fresh boot: default 3-color ratios are equal, custom=false, legacy stops.
// ---------------------------------------------------------------------------
await page.goto(base + '/index.html', { waitUntil: 'load' });
await waitReady();
let state = await readState();
assert.equal(state.settings.gradientColorCount, 3, 'default color count is 3');
assert.equal(state.settings.gradientRatiosCustom, false, 'default gradientRatiosCustom is false');
assert.deepEqual(state.settings.gradientRatios, DEFAULT_RATIOS, 'default 7 ratio slots');
assertActiveRatios(state, [34, 33, 33], 'fresh boot');
assert.equal(state.visibleRatioInputs.length, 3, 'three ratio rows visible for three colors');
assert.equal(state.ratioInputs[3].disabled, true, 'hidden slot ratio input is disabled');
assert.equal(state.ratioInputs[3].rowVisible, false, 'hidden slot ratio row is not visible');
assertEqualRendering(state, DEFAULT_COLORS.slice(0, 3), 'default 3-color equal rendering');
assert.equal(state.stops, `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 50%, ${DEFAULT_COLORS[2]} 100%`,
  'default equal-spacing --gradient-stops unchanged');
assert.equal(state.flowStops,
  `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 16.7%, ${DEFAULT_COLORS[2]} 33.3%, ${DEFAULT_COLORS[0]} 50%, ${DEFAULT_COLORS[1]} 66.7%, ${DEFAULT_COLORS[2]} 83.3%, ${DEFAULT_COLORS[0]} 100%`,
  'default equal-spacing --gradient-flow-stops unchanged');
assert.equal(state.settings.hue, 334, 'default hue is orchid');
await openSettings();
state = await readState();
assert.equal(state.visibleRatioInputs.length, 3, 'visible ratio rows in settings');
assert.equal(state.visibleRatioInputs.every(input => !input.disabled), true, 'active ratio inputs are enabled');
assert.deepEqual(state.visibleRatioInputs.map(input => input.value), ['34', '33', '33'],
  'ratio inputs show default shares');
await closeSettings();
console.log('PASS fresh boot: equal default ratios, custom=false, legacy stops unchanged');

// ---------------------------------------------------------------------------
// 2. 3-color custom ratios: input live edit, redistribution, hue preserved.
// ---------------------------------------------------------------------------
await openSettings();
// Real user typing path: fill fires input events without a change event.
await page.locator('#gradient-ratio-1').fill('60');
await page.waitForTimeout(180);
state = await readState();
assert.equal(state.settings.gradientRatiosCustom, true, 'editing a ratio switches to custom');
assertActiveRatios(state, [60, 20, 20], 'set color 1 share to 60');
assert.equal(state.settings.hue, 334, 'ratio edit does not reset hue');
assert.equal(state.wheelValue, 334, 'wheel still reflects the unchanged hue');
assert.equal(state.dataTheme, 'orchid', 'ratio edit keeps the theme selection');
assertCustomRendering(state, DEFAULT_COLORS.slice(0, 3), [60, 20, 20], '3-color [60,20,20]');
assert.equal(state.stops,
  `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 60%, ${DEFAULT_COLORS[2]} 80%, ${DEFAULT_COLORS[2]} 100%`,
  '3-color [60,20,20] static stop positions');
assert.equal(state.flowStops,
  `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 30%, ${DEFAULT_COLORS[2]} 40%, ${DEFAULT_COLORS[0]} 50%, ${DEFAULT_COLORS[1]} 80%, ${DEFAULT_COLORS[2]} 90%, ${DEFAULT_COLORS[0]} 100%`,
  '3-color [60,20,20] flow stop positions (2N+1)');
console.log('PASS 3-color set share 60 -> [60,20,20], static [0,60,80,100], flow [0,30,40,50,80,90,100], hue kept');

// Proportional redistribution among the two remaining colors: [60,20,20] -> [38,12,50].
await setRatio(3, 50);
state = await readState();
assertActiveRatios(state, [38, 12, 50], 'redistribute others proportionally');
assert.equal(state.settings.gradientRatiosCustom, true);
assertCustomRendering(state, DEFAULT_COLORS.slice(0, 3), [38, 12, 50], '3-color [38,12,50]');
assert.equal(state.stops,
  `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 38%, ${DEFAULT_COLORS[2]} 50%, ${DEFAULT_COLORS[2]} 100%`,
  'redistributed static stops');
console.log('PASS proportional redistribution to other colors: [60,20,20] set #3=50 -> [38,12,50]');

// Zero-sum others fall back to an equal split: [100,0,0] set #1=50 -> [50,25,25].
await setRatio(1, 100);
state = await readState();
assertActiveRatios(state, [100, 0, 0], 'set color 1 share to 100');
assert.equal(state.stops,
  `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 100%, ${DEFAULT_COLORS[2]} 100%, ${DEFAULT_COLORS[2]} 100%`,
  'all-share-100 static stop edge');
await setRatio(1, 50);
state = await readState();
assertActiveRatios(state, [50, 25, 25], 'zero-sum others split equally');
assert.equal(state.settings.gradientRatiosCustom, true);
assertCustomRendering(state, DEFAULT_COLORS.slice(0, 3), [50, 25, 25], '3-color [50,25,25]');
console.log('PASS zero-sum redistribution: [100,0,0] set #1=50 -> [50,25,25]');

// ---------------------------------------------------------------------------
// 3. 2-color mode: 70/30 stops + flow, change event, clamps, empty, single color.
// ---------------------------------------------------------------------------
await setCount(2);
state = await readState();
assert.equal(state.settings.gradientColorCount, 2);
assert.equal(state.settings.gradientRatiosCustom, false, 'count change resets custom=false');
assertActiveRatios(state, [50, 50], '2-color equal defaults after count change');
assert.equal(state.visibleRatioInputs.length, 2, 'two ratio rows visible in 2-color mode');
assert.equal(state.flowStops,
  `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 25%, ${DEFAULT_COLORS[0]} 50%, ${DEFAULT_COLORS[1]} 75%, ${DEFAULT_COLORS[0]} 100%`,
  '2-color equal flow stops (5 entries)');
assertEqualRendering(state, DEFAULT_COLORS.slice(0, 2), '2-color equal rendering');
console.log('PASS count 2: equal [50,50], custom=false, 2-stop static + 5-stop flow');

await setRatio(1, 70);
state = await readState();
assertActiveRatios(state, [70, 30], '2-color set #1=70');
assert.equal(state.settings.gradientRatiosCustom, true);
assertCustomRendering(state, DEFAULT_COLORS.slice(0, 2), [70, 30], '2-color [70,30]');
assert.equal(state.stops, `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 70%, ${DEFAULT_COLORS[1]} 100%`,
  '2-color [70,30] static stops');
assert.equal(state.flowStops,
  `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 35%, ${DEFAULT_COLORS[0]} 50%, ${DEFAULT_COLORS[1]} 85%, ${DEFAULT_COLORS[0]} 100%`,
  '2-color [70,30] flow stops (5 entries)');

// The same 70/30 result when the second input is edited directly (change event path).
await setRatio(2, 30, 'change');
state = await readState();
assertActiveRatios(state, [70, 30], '2-color input 2 set to 30 via change event');
assert.equal(state.settings.gradientRatiosCustom, true);

// Flow rendering consumes the custom flow stops when color flow is enabled.
await page.locator('#setting-color-flow').scrollIntoViewIfNeeded();
await page.locator('#setting-color-flow').check();
await page.waitForTimeout(220);
state = await readState();
assert.equal(state.dataColorFlow, 'true', 'color flow enabled');
assert.equal(state.colorFlowChecked, true, 'color flow toggle checked');
assertStops(parseGradient(state.beforeBackgroundImage),
  computedStops(customFlowStops(DEFAULT_COLORS.slice(0, 2), [70, 30])),
  'flow-enabled ::before uses custom 70/30 flow stops');
await page.locator('#setting-color-flow').uncheck();
await page.waitForTimeout(180);
state = await readState();
assert.equal(state.dataColorFlow, 'false', 'color flow disabled again');
assertStops(parseGradient(state.beforeBackgroundImage),
  computedStops(customStaticStops(DEFAULT_COLORS.slice(0, 2), [70, 30])),
  'flow-disabled ::before returns to custom static stops');
console.log('PASS 2-color 70/30: static [0,70,100], flow 70/30 cycle, color-flow image uses custom flow stops');

// Clamping: 999 -> 100; then -5 -> 0.
await setRatio(1, 999);
state = await readState();
assertActiveRatios(state, [100, 0], '999 clamps to 100');
assert.equal(state.settings.gradientRatiosCustom, true);
assert.deepEqual(state.activeRatioInputs.map(input => input.value), ['100', '0'],
  'inputs are normalized to clamped integer shares');
await setRatio(1, -5);
state = await readState();
assertActiveRatios(state, [0, 100], '-5 clamps to 0 and redistributes to the other color');
assert.equal(state.settings.gradientRatiosCustom, true);
console.log('PASS invalid ratio clamping: 999 -> 100, -5 -> 0');

// Empty edit keeps the previous state while typing, and its change event reverts.
await setRatio(1, 70);
state = await readState();
assertActiveRatios(state, [70, 30], 'restore 70/30 before empty edit');
await setRatio(1, null, 'input');
state = await readState();
assert.deepEqual(state.settings.gradientRatios.slice(0, 2), [70, 30], 'empty input event keeps previous ratios');
assert.equal(state.settings.gradientRatiosCustom, true, 'empty input event keeps custom flag');
assert.deepEqual(state.activeRatioInputs.map(input => input.value), ['', '30'],
  'empty field is left for the user to continue typing');
await setRatio(1, null, 'change');
state = await readState();
assertActiveRatios(state, [70, 30], 'empty change event keeps previous ratios');
assert.equal(state.activeRatioInputs[0].value, '70', 'empty change event reverts the field to the last valid share');
assert.equal(state.settings.gradientRatiosCustom, true);
console.log('PASS empty ratio input: typing left intact, commit reverts to the last valid share');

// 1-color mode: disabled 100% ratio, dimmed row, flat background.
await setCount(1);
state = await readState();
assert.equal(state.settings.gradientColorCount, 1);
assert.equal(state.settings.gradientRatiosCustom, false, 'count 1 is not custom');
assert.equal(state.settings.gradientRatios[0], 100, 'single color keeps the 100% share');
assert.equal(state.activeRatioInputs[0].value, '100', 'single-color ratio input shows 100');
assert.equal(state.activeRatioInputs[0].disabled, true, 'single-color ratio input is disabled');
assert.match(state.activeRatioInputs[0].stopClass, /\bis-single\b/, 'single-color stop gets is-single');
assert.equal(state.activeRatioInputs[0].rowOpacity, '0.6', 'single-color ratio row is dimmed');
assert.equal(state.visibleRatioInputs.length, 1, 'only one ratio row visible for one color');
assert.equal(state.beforeBackgroundImage, 'none', '1-color background stays flat');
assert.equal(state.beforeBackgroundColor, rgbOf(DEFAULT_COLORS[0]));
assert.equal(state.gradientBg, DEFAULT_COLORS[0], '--gradient-bg is the flat color');
assert.equal(state.stops, `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[0]} 100%`, '1-color stops are flat');
assert.equal(state.flowImage, 'none', '1-color flow image is none');
console.log('PASS 1-color: ratio 100 disabled, is-single row dimmed, flat background');

// ---------------------------------------------------------------------------
// 4. Count changes reset equal, 4/7-color custom and reset button.
// ---------------------------------------------------------------------------
await setCount(4);
state = await readState();
assert.equal(state.settings.gradientRatiosCustom, false, 'count change back to 4 resets custom');
assertActiveRatios(state, [25, 25, 25, 25], '4-color equal defaults');
assertEqualRendering(state, DEFAULT_COLORS.slice(0, 4), '4-color equal rendering');
assert.equal(state.ratioInputs[4].disabled, true, 'hidden 5th ratio input disabled');
await setRatio(1, 40);
state = await readState();
assertActiveRatios(state, [40, 20, 20, 20], '4-color set #1=40 splits remaining equally');
assert.equal(state.settings.gradientRatiosCustom, true);
assertCustomRendering(state, DEFAULT_COLORS.slice(0, 4), [40, 20, 20, 20], '4-color [40,20,20,20]');
assert.equal(state.flowStops,
  `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 20%, ${DEFAULT_COLORS[2]} 30%, ${DEFAULT_COLORS[3]} 40%, ${DEFAULT_COLORS[0]} 50%, ${DEFAULT_COLORS[1]} 70%, ${DEFAULT_COLORS[2]} 80%, ${DEFAULT_COLORS[3]} 90%, ${DEFAULT_COLORS[0]} 100%`,
  '4-color custom flow keeps 2N+1=9 stops');
await setCount(2);
state = await readState();
assert.equal(state.settings.gradientRatiosCustom, false, 'count change 4->2 resets custom');
assertActiveRatios(state, [50, 50], 'count change 4->2 resets equal');
assertEqualRendering(state, DEFAULT_COLORS.slice(0, 2), '2-color equal after reset by count');
await setCount(7);
state = await readState();
assert.equal(state.settings.gradientRatiosCustom, false, 'count change to 7 resets custom');
assertActiveRatios(state, [15, 15, 14, 14, 14, 14, 14], '7-color equal split sums to 100');
assert.equal(state.visibleRatioInputs.length, 7, 'all 7 ratio rows visible/enabled');
assert.equal(state.visibleRatioInputs.every(input => !input.disabled), true, 'all 7 ratio inputs enabled');
assert.equal(state.visibleRatioInputs.reduce((sum, input) => sum + Number(input.value), 0), 100,
  '7 visible inputs sum to 100');
assertEqualRendering(state, DEFAULT_COLORS, '7-color equal rendering');
console.log('PASS count changes reset equal (4, 2, 7): 4-color custom stops/flow, 7-color equal sums to 100');

// Reset button from a custom state restores 3-color equal defaults and hue.
await setCount(3);
await setRatio(1, 60);
state = await readState();
assert.equal(state.settings.gradientRatiosCustom, true);
assertActiveRatios(state, [60, 20, 20], 'custom 3-color before reset button');
await page.locator('#gradient-reset-btn').scrollIntoViewIfNeeded();
await page.locator('#gradient-reset-btn').click();
await page.waitForTimeout(220);
state = await readState();
assert.equal(state.count, '3', 'reset restores count 3');
assert.equal(state.settings.hue, 334, 'reset restores orchid hue');
assert.equal(state.settings.gradientRatiosCustom, false, 'reset restores custom=false');
assert.deepEqual(state.settings.gradientRatios, DEFAULT_RATIOS, 'reset restores default ratios');
assertActiveRatios(state, [34, 33, 33], 'reset ratios');
assertEqualRendering(state, DEFAULT_COLORS.slice(0, 3), 'reset equal rendering');
console.log('PASS reset button restores 3-color equal ratios, custom=false and default gradient');

// ---------------------------------------------------------------------------
// 5. Color/hue edits preserve ratios; persistence + load normalization.
// ---------------------------------------------------------------------------
await setCount(2);
await setColor(1, '#3366cc');
const customHue = hueOf('#3366cc');
state = await readState();
assert.equal(state.settings.hue, customHue, 'color edit syncs wheel to the edited hue');
assert.equal(state.settings.gradientRatiosCustom, false, 'color edit before ratio edit leaves custom=false');
assertActiveRatios(state, [50, 50], 'equal ratios before ratio edit');
await setRatio(1, 70);
state = await readState();
assertActiveRatios(state, [70, 30], 'ratio edit after custom color');
assert.equal(state.settings.gradientRatiosCustom, true);
const customColors = ['#3366cc', DEFAULT_COLORS[1]];
assert.equal(state.settings.gradientColors[0], '#3366cc', 'custom color kept after ratio edit');
assert.equal(state.settings.hue, customHue, 'ratio edit after a custom hue does not reset the hue');
assert.equal(state.wheelValue, customHue, 'wheel still reflects the custom hue');
assert.equal(state.dataTheme, 'custom', 'custom hue remains custom after ratio edit');
assertCustomRendering(state, customColors, [70, 30], 'custom color + 70/30');
assert.equal(state.stops, `#3366cc 0%, ${DEFAULT_COLORS[1]} 70%, ${DEFAULT_COLORS[1]} 100%`,
  'custom color + 70/30 static stops');
// Another ratio edit and back keeps the custom hue/mode untouched.
await setRatio(1, 80);
state = await readState();
assertActiveRatios(state, [80, 20], '2-color set #1=80');
assert.equal(state.settings.hue, customHue, 'repeat ratio edit keeps custom hue');
assert.equal(state.dataTheme, 'custom');
await setRatio(1, 70);
state = await readState();
assertActiveRatios(state, [70, 30], '2-color back to 70/30');
assert.equal(state.settings.hue, customHue, 'restoring 70/30 keeps custom hue');
assert.equal(state.settings.gradientRatiosCustom, true);

// Reload restores custom ratios, custom color and stops.
await closeSettings();
await reload();
state = await readState();
assert.equal(state.count, '2', 'count restored after reload');
assert.equal(state.settings.gradientRatiosCustom, true, 'custom ratios flag restored after reload');
assertActiveRatios(state, [70, 30], 'custom ratios restored after reload');
assert.equal(state.settings.hue, customHue, 'custom hue restored after reload');
assert.equal(state.settings.gradientColors[0], '#3366cc', 'custom color restored after reload');
assert.equal(state.dataTheme, 'custom');
assertCustomRendering(state, customColors, [70, 30], 'reloaded custom ratios/color');
assert.equal(state.stops, `#3366cc 0%, ${DEFAULT_COLORS[1]} 70%, ${DEFAULT_COLORS[1]} 100%`,
  'reloaded custom static stops');
console.log('PASS color edit + ratio edits preserve hue/ratios; custom ratios/colors/stops restored after reload');

// Hue wheel keyboard step preserves custom ratios.
await openSettings();
state = await readState();
const beforeHueState = state;
await page.locator('#hue-wheel').focus();
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(180);
state = await readState();
assert.equal(state.settings.hue, (beforeHueState.settings.hue + 1) % 360, 'ArrowRight advances hue by 1');
assert.equal(state.settings.gradientRatiosCustom, true, 'hue wheel keeps custom ratios flag');
assertActiveRatios(state, [70, 30], 'hue wheel keeps ratio shares');
assertCustomRendering(state, state.settings.gradientColors.slice(0, 2), [70, 30],
  'hue wheel + custom 70/30');
const wheelColors = state.settings.gradientColors.slice(0, 2);
assert.notDeepEqual(wheelColors, customColors, 'hue wheel rotated the colors');
console.log('PASS hue wheel step rotates colors while keeping ratios/custom flag');

// Theme swatch preserves custom ratios, then reload keeps both.
await closeSettings();
await openLibrarySidebar();
await page.locator('.theme-swatch[data-theme="citrus"]').click();
await page.waitForTimeout(240);
state = await readState();
assert.equal(state.settings.hue, 28, 'citrus swatch sets hue 28');
assert.equal(state.dataTheme, 'citrus');
assert.equal(state.settings.gradientRatiosCustom, true, 'theme swatch keeps custom ratios flag');
assertActiveRatios(state, [70, 30], 'theme swatch keeps ratio shares');
const swatchColors = state.settings.gradientColors.slice(0, 2);
assert.notDeepEqual(swatchColors, wheelColors, 'theme swatch rotated the colors');
assertCustomRendering(state, swatchColors, [70, 30], 'theme swatch + custom 70/30');
assert.equal(state.stops, `${swatchColors[0]} 0%, ${swatchColors[1]} 70%, ${swatchColors[1]} 100%`,
  'theme swatch keeps the custom 70/30 stop positions');
await reload();
state = await readState();
assert.equal(state.settings.gradientRatiosCustom, true, 'custom ratios flag persisted after theme swatch reload');
assertActiveRatios(state, [70, 30], 'ratios persisted after theme swatch reload');
assert.equal(state.settings.hue, 28, 'citrus hue persisted');
assert.equal(state.dataTheme, 'citrus', 'citrus theme persisted');
assert.deepEqual(state.settings.gradientColors.slice(0, 2), swatchColors, 'swatch colors persisted');
assertCustomRendering(state, swatchColors, [70, 30], 'reloaded swatch + custom 70/30');
console.log('PASS theme swatch rotates colors while keeping ratios; both persist across reload');

// Default equal reload: no saved ratios => default equal shares, custom=false.
await reloadWithSettings({
  hue: 334,
  gradientColors: [...DEFAULT_COLORS],
  gradientColorCount: 3,
  gradientDirections: { home: 'diagonal', player: 'diagonal' },
  backgroundModes: { home: 'gradient', player: 'gradient' },
  backgroundTarget: 'home',
  colorFlows: { home: false, player: false }
});
state = await readState();
assert.equal(state.settings.gradientRatiosCustom, false, 'default reload keeps custom=false');
assert.deepEqual(state.settings.gradientRatios, DEFAULT_RATIOS, 'default reload keeps equal 7-slot ratios');
assertActiveRatios(state, [34, 33, 33], 'default reload active ratios');
assertEqualRendering(state, DEFAULT_COLORS.slice(0, 3), 'default reload equal rendering');
console.log('PASS reload without saved ratios: default equal shares, custom=false, legacy stops');

// Saved custom shares that do not sum to 100 are normalized on load.
await reloadWithSettings({
  hue: 334,
  gradientColors: [...DEFAULT_COLORS],
  gradientColorCount: 3,
  gradientRatios: [6, 2, 2],
  gradientRatiosCustom: true,
  gradientDirections: { home: 'diagonal', player: 'diagonal' },
  backgroundModes: { home: 'gradient', player: 'gradient' },
  backgroundTarget: 'home',
  colorFlows: { home: false, player: false }
});
state = await readState();
assert.equal(state.settings.gradientRatiosCustom, true, 'saved custom ratios restore custom=true');
assertActiveRatios(state, [60, 20, 20], 'non-100 saved ratios normalize to sum 100');
assertCustomRendering(state, DEFAULT_COLORS.slice(0, 3), [60, 20, 20], 'normalized saved ratios');
assert.equal(state.stops,
  `${DEFAULT_COLORS[0]} 0%, ${DEFAULT_COLORS[1]} 60%, ${DEFAULT_COLORS[2]} 80%, ${DEFAULT_COLORS[2]} 100%`,
  'normalized saved ratios render custom stops');
console.log('PASS reload with [6,2,2]: normalizes to [60,20,20] and keeps custom rendering');

// custom=true saved without any ratio list falls back to default equal/custom=false.
await reloadWithSettings({
  hue: 334,
  gradientColors: [...DEFAULT_COLORS],
  gradientColorCount: 3,
  gradientRatiosCustom: true,
  gradientDirections: { home: 'diagonal', player: 'diagonal' },
  backgroundModes: { home: 'gradient', player: 'gradient' },
  backgroundTarget: 'home',
  colorFlows: { home: false, player: false }
});
state = await readState();
assert.equal(state.settings.gradientRatiosCustom, false, 'custom=true without ratios falls back to custom=false');
assert.deepEqual(state.settings.gradientRatios, DEFAULT_RATIOS, 'custom=true without ratios falls back to equal defaults');
assertEqualRendering(state, DEFAULT_COLORS.slice(0, 3), 'no-ratios fallback rendering');
console.log('PASS reload with custom=true but no ratios: falls back to default equal/custom=false');

console.log('\nPAGE ERRORS:', JSON.stringify(pageErrors));
assert.deepEqual(pageErrors, [], 'no uncaught page errors');
console.log('ALL COLOR RATIO TESTS PASSED');
await browser.close();
server.close();
