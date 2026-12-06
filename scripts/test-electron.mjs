import { _electron as electron } from 'playwright';

const desktop = await electron.launch({ args: ['.'] });

try {
  const window = await desktop.firstWindow();
  await window.waitForLoadState('domcontentloaded');
  await window.waitForFunction(() => document.body?.dataset.view === 'home');
  await window.waitForTimeout(1500);

  const title = await window.title();
  const view = await window.locator('body').getAttribute('data-view');
  if (view !== 'home') throw new Error(`Unexpected desktop view: ${view}`);

  const proxy = await window.evaluate(async () => {
    const textResponse = await fetch('/api/musicfree-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: `${location.origin}/index.html`,
        method: 'GET'
      })
    });
    const text = await textResponse.text();
    const mediaResponse = await fetch(
      `/api/musicfree-media?url=${encodeURIComponent(`${location.origin}/app-icon.png`)}`,
      { method: 'HEAD' }
    );
    return {
      proxyOk: textResponse.ok && /<!doctype html/i.test(text),
      mediaOk: mediaResponse.ok && mediaResponse.headers.get('x-musicfree-media') === '1'
    };
  });
  if (!proxy.proxyOk || !proxy.mediaOk) {
    throw new Error(`Desktop proxy failed: ${JSON.stringify(proxy)}`);
  }

  await window.screenshot({ path: '.qa-electron-home.png' });
  console.log(`Electron desktop OK: ${title} (${view}), MusicFree proxy OK`);
} finally {
  await desktop.close();
}
