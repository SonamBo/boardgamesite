// Hearts and Spades: the controls on the table, Spades scoring with nil and bags, hints.
import { test, expect } from '@playwright/test';
import { open, tick } from './helpers.mjs';

test.describe('Spades scoring', () => {
  const run = (page, bids, tricks, bags) => page.evaluate(([b, t, g]) => import('/assets/js/spades-score.js').then((m) => m.scoreRound(b, t, g)), [bids, tricks, bags]);
  test.beforeEach(({ page }) => page.goto('/play/spades'));

  test('made bid: 10 a trick plus a point a bag; missed: minus 10 a trick', async ({ page }) => {
    const [us, them] = await run(page, [3, 4, 2, 4], [4, 3, 3, 3], [0, 0]);
    expect(us).toMatchObject({ bid: 5, won: 7, made: true, add: 52, bags: 2, penalty: 0 });
    expect(them).toMatchObject({ bid: 8, won: 6, made: false, add: -80, bags: 0 });
  });
  test('reaching 10 bags costs 100, and the count carries on from what is left', async ({ page }) => {
    const [us] = await run(page, [2, 4, 2, 4], [5, 1, 4, 3], [8, 0]);   // bid 4, won 9: 5 bags, 8 + 5 = 13
    expect(us).toMatchObject({ add: 40 + 5 - 100, bags: 3, penalty: -100 });
  });
  test('20 bags at once costs 200 (the penalty repeats)', async ({ page }) => {
    const [us] = await run(page, [1, 0, 1, 0], [6, 0, 7, 0], [9, 0]);   // bid 2, won 13: 11 bags, 9 + 11 = 20
    expect(us).toMatchObject({ penalty: -200, bags: 0 });
  });
  test('nil: +100 with no tricks, −100 with any; its tricks are bags, not help for the partner', async ({ page }) => {
    const [us, them] = await run(page, [0, 0, 4, 5], [0, 2, 4, 7], [0, 0]);
    expect(us).toMatchObject({ bid: 4, won: 4, made: true, nilPts: 100, add: 40 + 100 });
    expect(them).toMatchObject({ bid: 5, won: 7, nilPts: -100, nilBags: 2, add: 52 + 2 - 100, bags: 4 });
  });
});

test('Spades: the bid box is on the table and goes down to nil', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
  await open(page, 'spades');
  for (let i = 0; i < 30 && !(await page.locator('#bid-box').isVisible()); i++) await tick(page, 400);
  await expect(page.locator('#area #bid-box')).toBeVisible();
  for (let i = 0; i < 14 && !(await page.locator('#bid-down').isDisabled()); i++) await page.click('#bid-down');
  await expect(page.locator('#bid-n')).toHaveText('Nil');
  await page.click('#bid-btn');
  await expect(page.locator('#area .seat').first()).toContainText('bid nil');
});

test('Spades: the Hint button suggests a bid and is counted', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
  await open(page, 'spades');
  for (let i = 0; i < 30 && !(await page.locator('#bid-box').isVisible()); i++) await tick(page, 400);
  await page.click('#hint');
  await expect(page.locator('#status')).toContainText('Hint: bid');
  expect(await page.evaluate(() => import('/assets/js/game-ui.js').then((m) => m.hintCount()))).toBe(1);
});

test('Hearts: Pass sits on the table and Hint picks three cards', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
  await open(page, 'hearts');
  await expect(page.locator('#area #pass-box')).toBeVisible();
  await expect(page.locator('#pass-say')).toContainText('West, on your left');
  await page.click('#hint');
  await expect(page.locator('#area .pc.hinted')).toHaveCount(3);
  const cards = page.locator('#area .pc[tabindex="0"]');
  for (let k = 0; k < 3; k++) await cards.nth(k * 2).click();
  await expect(page.locator('#pass-btn')).toHaveText(/Pass these 3/);
  await page.click('#pass-btn');
  await expect(page.locator('#pass-box')).toBeHidden();
});
