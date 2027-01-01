// While the app is paused (another app in front, the screen off) the widgets read nothing, also when the page still counts as
// visible, and they go on afterwards (#2903, #2908 to #2916).
const { test, expect } = require('@playwright/test');

const PATHS = { bambu: '/bambu', truenas: '/truenas', klipper: '/klipper', isp: '/isp', jellyfin: '/jellyfin', lights: '/lights', camera: '/camera' };
const reads = (page) => page.evaluate((paths) => Object.fromEntries(Object.entries(paths).map(([k, p]) => [k, window.__urls.filter((u) => u.includes(p)).length])), PATHS);

test('widgets read nothing while the app is paused, and go on after it', async ({ page }) => {
  await page.clock.install();
  await page.goto('/panel/style.css');
  await page.evaluate((types) => localStorage.setItem('pb-demo-config', JSON.stringify({ night: { enabled: false }, rules: [], display: { idleReturnSec: 0 },
    pages: [{ id: 'home', title: 'Home', enabled: true, widgets: types.map((type, i) => ({ id: type, type, x: (i % 4) * 3, y: Math.floor(i / 4) * 3, w: 3, h: 3, options: {} })) }] })), Object.keys(PATHS));
  await page.goto('/panel/');
  await page.clock.runFor(3000);
  await page.evaluate(() => {
    window.__urls = [];
    const real = window.fetch;
    window.fetch = (url, init) => { window.__urls.push(String(url.url || url)); return real(url, init); };
  });
  await page.clock.runFor(25_000);
  const running = await reads(page);
  for (const [type, n] of Object.entries(running)) expect(n, `${type} reads while the panel runs`).toBeGreaterThan(0);

  await page.evaluate(() => window.onAppPause(true));
  await page.clock.runFor(1000); // a request under way ends
  const paused = await reads(page);
  await page.clock.runFor(30_000);
  expect(await reads(page)).toEqual(paused);

  await page.evaluate(() => window.onAppPause(false));
  await page.clock.runFor(25_000);
  const after = await reads(page);
  for (const [type, n] of Object.entries(after)) expect(n, `${type} goes on`).toBeGreaterThan(paused[type]);
});
