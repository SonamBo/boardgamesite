// The end-of-game scene behind the result card.
import { test, expect } from '@playwright/test';

const end = (page, kind) => page.evaluate((k) => import('/assets/js/game-ui.js').then((m) => m.showResult(k, k === 'win' ? 'You won!' : 'Game over', '3 rounds')), kind);

test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"')); });

for (const kind of ['win', 'lose', 'draw']) {
  test(`a ${kind} plays its scene, and See the board ends it`, async ({ page }) => {
    await page.goto('/play/pig');
    await end(page, kind);
    await expect(page.locator('.celebrate.' + kind)).toHaveCount(1);
    await expect(page.locator('.celebrate canvas')).toHaveCount(1);
    await expect(page.locator('#result')).toHaveClass(new RegExp('cele-' + kind));
    await page.locator('.result-peek').click();
    await expect(page.locator('.celebrate')).toHaveCount(0);
    await expect(page.locator('#result')).not.toHaveClass(/cele-/);
  });
}

test('Play again ends the scene and starts a game', async ({ page }) => {
  await page.goto('/play/pig');
  await end(page, 'win');
  await expect(page.locator('.celebrate')).toHaveCount(1);
  await page.locator('#again').click();
  await expect(page.locator('.celebrate')).toHaveCount(0);
});

test('with reduced motion the stage shows but nothing moves', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
  await page.goto('/play/pig');
  await end(page, 'win');
  await expect(page.locator('.celebrate.win')).toHaveCount(1);
  await expect(page.locator('.celebrate canvas')).toHaveCount(0);
  await ctx.close();
});

test('a Solitaire win plays the scene in the result window', async ({ page }) => {
  await page.goto('/play/solitaire');
  // wait for the deal: a new game hides the result, which would close the window again
  await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
  await page.evaluate(() => { document.getElementById('sol-result').hidden = false; });
  await expect(page.locator('#result.as-pop .celebrate.win')).toHaveCount(1);
  await page.evaluate(() => { document.getElementById('sol-result').hidden = true; });
  await expect(page.locator('.celebrate')).toHaveCount(0);
});
