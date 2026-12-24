// Post-game review for Reversi, Four in a Row, Five in a Row and Hex: play a game against the computer (random moves), open the
// review from the result, and see it finish with an accuracy and the moves graded.
import { test, expect } from '@playwright/test';

const GAMES = {
  // tap a random square; Reversi ignores squares where no move is possible
  reversi: () => { const c = [...document.querySelectorAll('#board button[data-i]')]; c[Math.floor(Math.random() * c.length)].click(); },
  'four-in-a-row': () => { const c = [...document.querySelectorAll('#board button[data-col]')]; c[Math.floor(Math.random() * c.length)].click(); },
  'five-in-a-row': () => { const c = [...document.querySelectorAll('#gm-board .gm:not(.p1, .p2)')]; if (c.length) c[Math.floor(Math.random() * c.length)].click(); },
  hex: () => { const c = [...document.querySelectorAll('#hx-board .hx:not(.p1, .p2)')]; if (c.length) c[Math.floor(Math.random() * c.length)].dispatchEvent(new MouseEvent('click', { bubbles: true })); },
};

for (const [slug, move] of Object.entries(GAMES)) {
  test(`${slug}: a game against the computer can be reviewed`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/play/' + slug);
    await page.click('[data-opponent="cpu"]');
    await page.click('[data-level="easy"]');
    for (let i = 0; i < 2000 && await page.locator('#result').isHidden(); i++) {
      await page.evaluate(move);
      await page.waitForTimeout(60);
    }
    await expect(page.locator('#result')).toBeVisible();
    await page.click('#result .review-btn');
    await expect(page.locator('.game-review')).toBeVisible();
    // the summary replaces "reviewing…" once every move is graded
    await expect(page.locator('.game-review .rv-acc')).toContainText('accuracy', { timeout: 150_000 });
    expect(await page.locator('.game-review .rv-move').count()).toBeGreaterThan(1);
    expect(errors).toEqual([]);
  });
}
