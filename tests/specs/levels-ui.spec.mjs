// The computer-level switch says what each level is like, and after a run of losses (or wins) the result
// suggests another level, with a button that switches to it. Played on Tic Tac Toe: Hard never loses.
import { test, expect } from '@playwright/test';

test('the level note follows the level switch', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  await page.click('[data-opponent="cpu"]');
  await page.click('[data-level="easy"]');
  await expect(page.locator('.level-note')).toHaveText('Easy: makes beginner mistakes');
  await page.click('[data-level="hard"]');
  await expect(page.locator('.level-note')).toHaveText('Hard: plays its best');
  // 2-player mode hides the computer's level, and its note with it
  await page.click('[data-opponent="friend"]');
  await expect(page.locator('.level-note')).toBeHidden();
});

test('five losses in a row on Hard suggest Medium, and the button switches to it', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/tic-tac-toe');
  await page.click('[data-opponent="cpu"]');
  await page.click('[data-level="hard"]');
  // four losses on Hard already; the next loss makes five (a draw resets the run, so set it again and retry)
  for (let game = 0; game < 30; game++) {
    await page.evaluate(() => localStorage.setItem('bgs-ttt-run', JSON.stringify({ level: 'hard', w: 0, l: 4 })));
    for (let k = 0; k < 20 && await page.locator('#result').isHidden(); k++) {
      await page.evaluate(() => { const c = [...document.querySelectorAll('.ttt-cell')].filter((b) => !/\b[xo]\b/.test(b.className) && !b.disabled); if (c.length) c[Math.floor(Math.random() * c.length)].click(); });
      await page.waitForTimeout(700);
    }
    if (await page.locator('#level-tip').count()) break;
    await page.click('#again');
  }
  await expect(page.locator('#level-tip')).toContainText('A tough run on Hard. Medium might be more fun.');
  await page.click('#level-tip button');
  await expect(page.locator('[data-level="medium"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#result')).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bgs-ttt-by-level')).hard.l)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
