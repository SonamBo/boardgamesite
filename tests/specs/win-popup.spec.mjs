// The end-of-game window: the fireworks play inside it, the board stays in view around it,
// and Solitaire uses the same window (closing it shows the table).
import { test, expect } from '@playwright/test';

async function open(page, url) {
  await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
  await page.goto(url);
  await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
  await page.waitForTimeout(500);
}

const win = (page) => page.evaluate(() => import('/assets/js/game-ui.js').then((m) => m.showResult('win', 'You won!', 'Well played.')));

for (const [w, h] of [[1280, 800], [390, 844], [844, 390]]) {
  test(`a win opens a window with the scene inside it (${w}×${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page, '/play/hearts');
    await win(page);
    const box = page.locator('#result.as-pop.cele-win');
    await expect(box).toBeVisible();
    // the stage is inside the window, not over the whole screen, and has no flags or paper confetti
    await expect(page.locator('#result .celebrate.win')).toHaveCount(1);
    await expect(page.locator('body > .celebrate')).toHaveCount(0);
    await expect(page.locator('.celebrate .bunting')).toHaveCount(0);
    await page.waitForTimeout(1200);
    const r = await box.boundingBox();
    expect(r.width).toBeLessThan(w);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.y + r.height).toBeLessThanOrEqual(h);
    // Play again sits inside the window, without scrolling
    const btn = await page.locator('#result #again').boundingBox();
    expect(btn.y + btn.height).toBeLessThanOrEqual(r.y + r.height);
    // closing it shows the board and ends the scene
    await page.locator('.result-x').click();
    await expect(page.locator('#result.as-pop')).toHaveCount(0);
    await expect(page.locator('.celebrate')).toHaveCount(0, { timeout: 2000 });
  });
}

test('Solitaire: the win opens the same window, and closing it shows the table', async ({ page }) => {
  await open(page, '/play/solitaire');
  await page.evaluate(() => { document.getElementById('sol-result').hidden = false; });
  await expect(page.locator('#result.as-pop.cele-win')).toBeVisible();
  await expect(page.locator('#result .celebrate.win')).toHaveCount(1);
  await page.locator('.result-peek').click();
  await expect(page.locator('#sol-result')).toBeHidden();
  await expect(page.locator('#result.as-pop')).toHaveCount(0);
  // the page still answers (closing used to be able to loop)
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
});
