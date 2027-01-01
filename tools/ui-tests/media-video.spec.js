// Now playing's Video mode (#2885): a badge, a 16:9 picture and two skip buttons while a video plays; off by default.
const { test, expect } = require('@playwright/test');

async function open(page, options, [w, h] = [12, 6], viewport = { width: 900, height: 420 }) {
  await page.setViewportSize(viewport);
  await page.goto('/panel/style.css');
  await page.evaluate(([options, w, h]) => localStorage.setItem('pb-demo-config', JSON.stringify({ night: { enabled: false }, rules: [], display: { idleReturnSec: 0 },
    pages: [{ id: 'home', title: 'Home', enabled: true, widgets: [{ id: 'media', type: 'media', x: 0, y: 0, w, h, options }] }] })), [options, w, h]);
  await page.goto('/panel/');
  await expect(page.locator('.w-media .m-controls')).toBeVisible();
  await page.evaluate(() => window.onAppPause(true)); // the demo's own state would replace the media
}
const show = (page, extra = {}) => page.evaluate(async (m) => {
  const main = await import('/panel/main.js');
  main.applyState({ ts: 9e12 + (window.__n = (window.__n || 0) + 1), evSeq: 0, media: m });
}, { app: 'VLC', title: 'A film', artist: '', album: '', playing: false, posMs: 60000, durMs: 5400000, canSeek: true, ageMs: 0, mediaKind: 'video', ...extra });
const pill = (page) => page.locator('.w-media .m-video-pill');
const skips = (page) => page.locator('.w-media .m-skip:visible').allTextContents();
const shape = async (page) => { const b = await page.locator('.w-media .art-wrap').boundingBox(); return b.width / b.height; };

test('off by default: a video looks like a song', async ({ page }) => {
  await open(page, {});
  await show(page);
  await expect(pill(page)).toBeHidden();
  expect(await skips(page)).toEqual([]);
  expect(await shape(page)).toBeCloseTo(1, 1);
});

test('a video gets the badge, the wide picture and two skip buttons, and a song after it takes them away', async ({ page }) => {
  await open(page, { videoMode: true });
  await show(page);
  await expect(pill(page)).toBeVisible();
  expect(await skips(page)).toEqual(['−10s', '+10s']);
  expect(await shape(page)).toBeCloseTo(16 / 9, 1);
  await show(page, { app: 'Spotify', title: 'A song', mediaKind: 'music' });
  await expect(pill(page)).toBeHidden();
  expect(await skips(page)).toEqual([]);
  expect(await shape(page)).toBeCloseTo(1, 1);
});

test('the four skip buttons stay four, and a vinyl record lies down for the video only', async ({ page }) => {
  await open(page, { videoMode: true, skipButtons: true, look: 'vinyl' });
  await show(page, { mediaKind: 'music' });
  await expect(page.locator('.w-media.media-look-vinyl')).toBeVisible();
  await show(page);
  await expect(page.locator('.w-media.media-look-vinyl')).toHaveCount(0);
  expect(await skips(page)).toHaveLength(4);
  await show(page, { mediaKind: 'music' });
  await expect(page.locator('.w-media.media-look-vinyl')).toBeVisible();
});

test('nothing leaves the card, in any look and size', async ({ page }) => {
  test.setTimeout(90_000);
  for (const look of ['classic', 'cover', 'row']) {
    for (const [size, viewport] of [[[12, 6], { width: 900, height: 420 }], [[6, 4], { width: 780, height: 360 }], [[4, 6], { width: 780, height: 360 }], [[12, 3], { width: 360, height: 760 }]]) {
      await open(page, { videoMode: true, look }, size, viewport);
      for (const app of ['VLC', 'Prime Video', 'A player with a long name']) {
        await show(page, { app });
        await expect(page.locator('.w-media .m-app-name')).toHaveText(app);
        const out = await page.evaluate(() => {
          const card = document.querySelector('.w-media').getBoundingClientRect();
          return [...document.querySelectorAll('.w-media .art-wrap, .w-media .m-title, .w-media .m-video-pill, .w-media .m-skip, .w-media [data-media]')]
            .filter((e) => e.checkVisibility()).filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < card.left - 1 || r.right > card.right + 1 || r.top < card.top - 1 || r.bottom > card.bottom + 1); })
            .map((e) => e.className || e.dataset.media);
        });
        expect(out, `${look} ${size} ${viewport.width} ${app}`).toEqual([]);
      }
    }
  }
});

test('one row in a narrow card keeps the square picture, so the title can be read', async ({ page }) => {
  await open(page, { videoMode: true, look: 'row' }, [6, 4], { width: 780, height: 360 });
  await show(page);
  await expect(pill(page)).toBeVisible();
  expect(await shape(page)).toBeCloseTo(1, 1);
  const title = page.locator('.w-media .m-title');
  expect(await title.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
});
