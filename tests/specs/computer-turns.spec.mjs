// The board games' computer thinks in a background worker (think.js): on Hard it still moves, and the page
// keeps drawing while it thinks. Real clock here: the worker's search runs on real time.
import { test, expect } from '@playwright/test';

// for each game, the side button that makes the computer move first
const GAMES = [
  ['chess', 'b'],
  ['checkers', 'gold'],
  ['russian-checkers', 'black'],
  ['reversi', 'second'],
  ['go', 'white'],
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
