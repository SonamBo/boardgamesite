// Reversi: what a move flips, the score, questions before a game is lost, resigning, resuming, Play again,
// hints, the keyboard and tap to confirm.
import { test, expect } from '@playwright/test';

const cell = (page, i) => page.locator(`#board [data-i="${i}"]`);
const discs = (page) => page.locator('#board .disc');
const card = (page, r) => page.click(`.resume-card [data-r="${r}"]`);
const myTurn = (page) => expect(page.locator('#status')).toContainText('Your turn', { timeout: 15000 });
const d3 = 19, c4 = 26;

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto('/play/reversi');
});
test.afterEach(async ({ page }) => { expect(page.errors).toEqual([]); });

test('pointing at a move rings the discs it flips; the score bar follows the game', async ({ page }) => {
  await cell(page, d3).hover();
  await expect(page.locator('#board .will')).toHaveCount(1);
  await cell(page, d3).click();
  await expect(page.locator('.rv-score b').first()).toHaveText('4');
  await expect(discs(page)).toHaveCount(6, { timeout: 15000 });
  await expect(page.locator('#board .turn').first()).toBeAttached();
});

for (const [name, button] of [['New game', '#new-game'], ['changing the level', '[data-level="hard"]']]) {
  test(`${name} mid-game asks first, but not after undoing back to the start`, async ({ page }) => {
    await cell(page, d3).click();
    await myTurn(page);
    await page.click(button);
    await card(page, 0);
    await expect(discs(page)).toHaveCount(6);
    await expect(page.locator('[data-level="medium"]')).toHaveAttribute('aria-pressed', 'true');
    await page.click('#undo');
    await page.click(button);
    await expect(page.locator('.resume-card')).toHaveCount(0);
    await expect(discs(page)).toHaveCount(4);
  });
}

test('resign while the computer thinks, then Play again', async ({ page }) => {
  await page.click('[data-level="hard"]');
  await cell(page, d3).click();
  await page.click('#resign');
  await card(page, 1);
  await expect(page.locator('#result-text')).toHaveText('You resigned');
  await expect(page.locator('#record')).toContainText('1 loss');
  await page.waitForTimeout(1500);
  await expect(discs(page)).toHaveCount(5);   // no late reply
  await page.click('#again');
  await expect(page.locator('#result')).toBeHidden();
  await expect(discs(page)).toHaveCount(4);
});

test('a saved game resumes with your colour', async ({ page }) => {
  await cell(page, d3).click();
  await myTurn(page);
  await page.reload();
  await expect(page.locator('.resume-card')).toContainText('black');
  await card(page, 1);
  await expect(discs(page)).toHaveCount(6);
});

test('hint on Medium is a legal move; arrow keys and Enter play', async ({ page }) => {
  await page.click('#hint');
  await expect(page.locator('#board .hinted.can')).toHaveCount(1, { timeout: 10000 });
  await cell(page, d3).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowLeft');
  await expect(cell(page, c4)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(discs(page)).toHaveCount(6, { timeout: 15000 });
});

test('on a phone the first tap shows what flips, the second plays', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await page.goto('/play/reversi');
  await cell(page, d3).tap();
  await expect(page.locator('#status')).toHaveText('Flips 1 disc: tap again to play');
  await expect(page.locator('#board .will')).toHaveCount(1);
  await expect(discs(page)).toHaveCount(4);
  await cell(page, d3).tap();
  await expect(discs(page)).toHaveCount(6, { timeout: 15000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

for (const slug of ['four-in-a-row', 'checkers', 'russian-checkers', 'reversi']) {
  test(`${slug}: the result offers Play again`, async ({ page }) => {
    await page.goto('/play/' + slug);
    await expect(page.locator('#result #again')).toHaveCount(1);
  });
}
test('the daily Four in a Row puzzle has no Play again', async ({ page }) => {
  await page.goto('/play/four-in-a-row?mode=daily');
  await expect(page.locator('#new-game')).toBeHidden();
  await expect(page.locator('#again')).toHaveCount(0);
});
