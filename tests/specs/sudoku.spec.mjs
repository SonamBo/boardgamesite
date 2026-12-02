// Sudoku keeps your progress when the page is reloaded, including on a challenge link.
import { test, expect } from '@playwright/test';

const grid = (page) => page.evaluate(() => [...document.querySelectorAll('#grid .sdk-cell')].map((c) => c.textContent.trim() || '.').join('|'));

async function fillOne(page) {
  await expect(page.locator('#status')).not.toHaveText('Fill every row, column and box with 1 to 9');   // the page's script is running
  const empty = await page.evaluate(() => [...document.querySelectorAll('#grid .sdk-cell')].findIndex((c) => !c.textContent.trim()));
  await page.locator('#grid .sdk-cell').nth(empty).click();
  await page.keyboard.press('5');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bgs-sdk-game') || 'null'))).not.toBeNull();
}

test('Sudoku: a puzzle in progress comes back after a reload', async ({ page }) => {
  await page.goto('/play/sudoku');
  await fillOne(page);
  const before = await grid(page);
  await page.reload();
  await expect(page.locator('#status')).toHaveText('Your puzzle is where you left it');
  expect(await grid(page)).toBe(before);
});

test('Sudoku: a challenge puzzle in progress comes back after a reload', async ({ page }) => {
  const c = Buffer.from(JSON.stringify({ g: 'sudoku', s: 12345, o: 'easy', t: 300000 })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await page.goto('/play/sudoku?c=' + c);
  await fillOne(page);
  const before = await grid(page);
  await page.reload();
  await expect(page.locator('#status')).toHaveText('Your puzzle is where you left it');
  expect(await grid(page)).toBe(before);
});
