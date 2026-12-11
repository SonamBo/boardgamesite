// The board games' computer thinks in a background worker (think.js) or quickly on the page: on Hard it still
// moves, and the page keeps drawing while it thinks. Real clock here: the worker's search runs on real time.
import { test, expect } from '@playwright/test';

// for each game, the side button that makes the computer move first
const GAMES = [
  ['chess', 'b'],
  ['checkers', 'gold'],
  ['russian-checkers', 'black'],
  ['reversi', 'second'],
  ['go', 'white'],
  ['nine-mens-morris', 'second'],
  ['five-in-a-row', 'second'],
  ['dots-and-boxes', 'second'],
  ['hex', 'second'],
];

for (const [slug, side] of GAMES) {
  test(`${slug}: Hard computer opens without freezing the page`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // record the longest gap between drawn frames
    await page.addInitScript(() => {
      window.__gap = 0;
      let last = 0;
      const loop = (t) => { if (last) window.__gap = Math.max(window.__gap, t - last); last = t; requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    });
    await page.goto('/play/' + slug);
    await page.click('[data-opponent="cpu"]');
    await page.click('[data-level="hard"]');
    await page.evaluate(() => { window.__gap = 0; });
    await page.click(`[data-side="${side}"]`);
    // the computer's first move ends its turn: the status stops saying it is thinking
    await expect(page.locator('#status')).toContainText(/thinking/i, { timeout: 5000 });
    await expect(page.locator('#status')).not.toContainText(/thinking/i, { timeout: 15000 });
    const gap = await page.evaluate(() => window.__gap);
    expect(gap, 'longest pause between frames (ms)').toBeLessThan(250);
    expect(errors).toEqual([]);
  });
}

// whole games against Hard, the human playing random moves, end with a result and no errors
const FULL = {
  'five-in-a-row': () => { const c = [...document.querySelectorAll('#gm-board .gm:not([disabled])')]; if (c.length) c[Math.floor(Math.random() * c.length)].click(); },
  hex: () => { const c = [...document.querySelectorAll('#hx-board .hx')].filter((e) => !/\bp[12]\b/.test(e.getAttribute('class'))); if (c.length) c[Math.floor(Math.random() * c.length)].dispatchEvent(new MouseEvent('click', { bubbles: true })); },
  'dots-and-boxes': () => { const l = [...document.querySelectorAll('#db-board .hit')]; if (l.length) l[Math.floor(Math.random() * l.length)].dispatchEvent(new MouseEvent('click', { bubbles: true })); },
};
for (const [slug, move] of Object.entries(FULL)) {
  test(`${slug}: a whole game against Hard ends cleanly`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/play/' + slug);
    await page.click('[data-opponent="cpu"]');
    await page.click('[data-level="hard"]');
    for (let i = 0; i < 400; i++) {
      if (await page.locator('#result').isVisible()) break;
      if (!/thinking/i.test(await page.locator('#status').textContent())) await page.evaluate(move);
      await page.waitForTimeout(150);
    }
    await expect(page.locator('#result')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

// Chess's Expert level: Stockfish (in its own worker) plays the computer's move
test('chess: Expert (Stockfish) opens without freezing the page', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__gap = 0;
    let last = 0;
    const loop = (t) => { if (last) window.__gap = Math.max(window.__gap, t - last); last = t; requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  await page.goto('/play/chess');
  await page.click('[data-opponent="cpu"]');
  await page.click('[data-level="expert"]');
  await expect(page.locator('.level-note')).toHaveText('Expert: the Stockfish engine, very strong');
  await page.evaluate(() => { window.__gap = 0; });
  await page.click('[data-side="b"]');
  await expect(page.locator('#status')).toContainText(/thinking/i, { timeout: 5000 });
  await expect(page.locator('#status')).not.toContainText(/thinking/i, { timeout: 15000 });
  // the computer (white) has moved: a white piece left its starting rank or a pawn moved
  expect(await page.locator('#moves li').count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__gap)).toBeLessThan(250);
  expect(errors).toEqual([]);
});

// Hints in the games with slow searches are worked out in their own worker: the page keeps drawing
for (const slug of ['chess', 'go', 'five-in-a-row']) {
  test(`${slug}: the hint lights a move without freezing the page`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      window.__gap = 0;
      let last = 0;
      const loop = (t) => { if (last) window.__gap = Math.max(window.__gap, t - last); last = t; requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    });
    await page.goto('/play/' + slug);
    await page.click('[data-opponent="cpu"]');
    await page.click('[data-level="easy"]');
    if (slug === 'five-in-a-row') {   // an empty board's hint is just the centre: play a move first
      await page.locator('#gm-board .gm').nth(112).click();
      await expect(page.locator('#status')).not.toContainText(/thinking/i, { timeout: 10000 });
    }
    await page.waitForTimeout(300);
    await page.evaluate(() => { window.__gap = 0; });
    await page.click('#hint');
    await expect(page.locator('.hinted').first()).toBeAttached({ timeout: 10000 });
    expect(await page.evaluate(() => window.__gap)).toBeLessThan(250);
    expect(errors).toEqual([]);
  });
}
