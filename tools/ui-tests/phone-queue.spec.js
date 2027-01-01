const { test, expect } = require('@playwright/test');

// The Phone queue widget (#1638): the play queue of the phone's own music app, read through window.Android (the Android
// app reads it from the media session), never from the agent. A tap plays a track by its id, passed as a string because a
// queue id is a Long that a JavaScript number cannot always hold.
test.use({ timezoneId: 'UTC', locale: 'en-US' });

const BIG = '9007199254740993'; // 2^53 + 1: lost as a number
const QUEUE = {
  app: 'Symfonium', title: 'Second song', artist: 'Band B', playing: true, queueTitle: 'Road trip', active: '2', total: 3,
  items: [
    { id: '1', title: 'First song', artist: 'Band A' },
    { id: '2', title: 'Second song', artist: 'Band B' },
    { id: BIG, title: 'Third song', artist: '' },
  ],
};

// app: true for the PhoneBox app, 'old' for an app from before this widget (a bridge without its calls), false for a
// browser. queue: what phoneQueue() answers, as an object (null: the switch is off).
async function open(page, { app = true, queue = QUEUE, pages = null, language = 'en' } = {}) {
  await page.clock.install({ time: new Date('2026-01-01T12:00:00Z') });
  await page.addInitScript(({ app, queue, pages, language }) => {
    const config = JSON.stringify({
      display: { language }, night: { enabled: false }, rules: [], shortcuts: [],
      pages: pages || [{ id: 'q', title: 'Queue', widgets: [{ id: 'pq', type: 'phone-queue', x: 0, y: 0, w: 6, h: 6, options: {} }] }],
    });
    localStorage.setItem('cfg', config);
    localStorage.setItem('pb-demo-config', config);
    window.__queue = queue;
    window.__played = [];
    window.__reads = 0;
    window.__opened = 0;
    // a browser: keep the web demo from installing its pretend bridge
    if (!app) { Object.defineProperty(window, 'Android', { get: () => undefined, set() {} }); return; }
    if (app === 'old') { window.Android = { haptic() {}, battery: () => 'null', phoneMedia: () => 'null', openPhoneMedia() {} }; return; }
    window.Android = {
      haptic() {},
      phoneQueue: (key) => { window.__reads++; return window.__queue === null ? 'null' : JSON.stringify(window.__queue); },
      phoneQueuePlay: (key, id) => {
        window.__played.push([typeof id, id]);
        const q = window.__queue;
        if (!q?.items?.some((t) => t.id === id)) return false;
        q.active = id; // the app moves on to the track, which the next reading shows
        return true;
      },
      openPhoneMedia: () => { window.__opened++; },
    };
  }, { app, queue, pages, language });
  await page.goto('/panel/');
}

const widget = (page) => page.locator('.w-phone-queue');

test('the queue is listed with the playing track marked', async ({ page }) => {
  await open(page);
  const w = widget(page);
  await expect(w.locator('.sq-now .sq-name')).toHaveText('Second song');
  await expect(w.locator('.sq-now .sq-label')).toHaveText('Now playing · Symfonium');
  await expect(w.locator('.sq-now')).toHaveClass(/playing/);
  await expect(w.locator('.sq-head')).toHaveText('Road trip');
  await expect(w.locator('.sq-item .sq-name')).toHaveText(['First song', 'Second song', 'Third song']);
  await expect(w.locator('.sq-item.active')).toHaveCount(1);
  await expect(w.locator('.sq-item.active .sq-name')).toHaveText('Second song');
  await expect(w.locator('.sq-item.active')).toHaveAttribute('aria-current', 'true');
  await expect(w.locator('.sq-item').nth(0)).toHaveAttribute('aria-label', 'First song · Band A');
});

test('a queue without a title is headed Queue', async ({ page }) => {
  await open(page, { queue: { ...QUEUE, queueTitle: '' } });
  await expect(widget(page).locator('.sq-head')).toHaveText('Queue');
});

test('tapping a track plays it by its id, as a string, and the new track is marked', async ({ page }) => {
  await open(page);
  const w = widget(page);
  await w.locator('.sq-item', { hasText: 'Third song' }).click();
  expect(await page.evaluate(() => window.__played)).toEqual([['string', BIG]]);
  await page.clock.runFor(2500);
  await expect(w.locator('.sq-item.active .sq-name')).toHaveText('Third song');
});

test('a track the app refuses shows an error', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { window.Android.phoneQueuePlay = (key, id) => { window.__played.push([typeof id, id]); return false; }; });
  await widget(page).locator('.sq-item', { hasText: 'First song' }).click();
  await expect(page.locator('.toast', { hasText: 'did not play that track' })).toBeVisible();
});

test('the queue is read again while the widget is on screen', async ({ page }) => {
  await open(page);
  const w = widget(page);
  await expect(w.locator('.sq-item')).toHaveCount(3);
  await page.evaluate(() => { window.__queue = { ...window.__queue, active: '1', items: window.__queue.items.slice(0, 2), total: 2 }; });
  await page.clock.runFor(3000);
  await expect(w.locator('.sq-item')).toHaveCount(2);
  await expect(w.locator('.sq-item.active .sq-name')).toHaveText('First song');
});

test('the queue is not read while its page is off screen', async ({ page }) => {
  const one = (id) => ({ id, title: id, widgets: [{ id: id + 'c', type: 'clock', x: 0, y: 0, w: 6, h: 3, options: {} }] });
  await open(page, { pages: [one('a'), one('b'), one('c'),
    { id: 'q', title: 'Queue', widgets: [{ id: 'pq', type: 'phone-queue', x: 0, y: 0, w: 6, h: 6, options: {} }] }] });
  await page.clock.runFor(2000);
  const before = await page.evaluate(() => window.__reads);
  await page.clock.runFor(10000);
  expect(await page.evaluate(() => window.__reads)).toBe(before);
});

test('with the switch off the widget says so and opens the phone music setting', async ({ page }) => {
  await open(page, { queue: null });
  const w = widget(page);
  await expect(w.locator('.deck-empty')).toContainText('Show the phone’s music in Now playing');
  await w.locator('.pq-open').click();
  expect(await page.evaluate(() => window.__opened)).toBe(1);
  await expect(w.locator('.sq-item')).toHaveCount(0);
});

test('nothing playing on the phone', async ({ page }) => {
  await open(page, { queue: { none: true } });
  await expect(widget(page).locator('.deck-empty')).toHaveText('Nothing is playing on the phone');
});

test('an app that publishes no queue', async ({ page }) => {
  await open(page, { queue: { ...QUEUE, active: null, total: 0, items: [] } });
  const w = widget(page);
  await expect(w.locator('.sq-now .sq-name')).toHaveText('Second song');
  await expect(w.locator('.deck-empty')).toHaveText('The music app on the phone shares no play queue');
  await expect(w.locator('.sq-item')).toHaveCount(0);
});

test('in a browser the widget asks for the Android app', async ({ page }) => {
  await open(page, { app: false });
  await expect(widget(page).locator('.deck-empty')).toHaveText('Open this page in the PhoneBox app on an Android phone to see its play queue');
});

test('an app from before this widget is asked to update', async ({ page }) => {
  await open(page, { app: 'old' });
  await expect(widget(page).locator('.deck-empty')).toHaveText('Update the PhoneBox app on this phone to see its play queue');
});

test('the messages are translated (Persian)', async ({ page }) => {
  await open(page, { queue: { none: true }, language: 'fa' });
  await expect(widget(page).locator('.deck-empty')).toHaveText('چیزی روی گوشی پخش نمی‌شود');
  await expect(widget(page).locator('.w-title')).toHaveText('صف پخش گوشی');
});

test('keyboard focus stays on the same track when the queue is redrawn', async ({ page }) => {
  await open(page);
  const w = widget(page);
  const first = w.locator('.sq-item[data-id="1"]');
  await first.focus();
  await expect(first).toBeFocused();
  await page.evaluate(() => { window.__queue = { ...window.__queue, active: '1', title: 'First song' }; });
  await page.clock.runFor(3000);
  await expect(w.locator('.sq-item.active .sq-name')).toHaveText('First song');
  await expect(w.locator('.sq-item[data-id="1"]')).toBeFocused();
});

test('the queue is not read under the night screen', async ({ page }) => {
  await open(page);
  const w = widget(page);
  await expect(w.locator('.sq-item')).toHaveCount(3);
  await page.evaluate(() => document.body.classList.add('night'));
  const before = await page.evaluate(() => window.__reads);
  await page.clock.runFor(6000);
  expect(await page.evaluate(() => window.__reads)).toBe(before);
  await page.evaluate(() => document.body.classList.remove('night'));
  await page.clock.runFor(3000);
  expect(await page.evaluate(() => window.__reads)).toBeGreaterThan(before);
});

test('a long queue scrolls to the playing track once it has layout', async ({ page }) => {
  const items = Array.from({ length: 25 }, (_, i) => ({ id: String(i + 1), title: `Song ${i + 1}`, artist: 'Band' }));
  await open(page, { queue: { ...QUEUE, active: '22', total: items.length, items } });
  const root = widget(page).locator('.sq');
  await expect(root.locator('.sq-item.active .sq-name')).toHaveText('Song 22');
  await expect.poll(() => root.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
});

test('the queue is not read while the panel is idle (#1640 follow-up)', async ({ page }) => {
  await open(page);
  const w = widget(page);
  await expect(w.locator('.sq-item')).toHaveCount(3);
  await page.evaluate(() => window.onAppPause(true));
  const before = await page.evaluate(() => window.__reads);
  await page.clock.runFor(6000);
  expect(await page.evaluate(() => window.__reads)).toBe(before);
  await page.evaluate(() => window.onAppPause(false));
  await page.clock.runFor(3000);
  expect(await page.evaluate(() => window.__reads)).toBeGreaterThan(before);
});
