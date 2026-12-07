// Gin Rummy: discarding by tapping, Knock only when allowed, the hand's result on the table, the hand log.
import { test, expect } from '@playwright/test';
import { open, tick } from './helpers.mjs';

// your turn to discard: you hold a run 2-3-4♥, a set of 7s, and K♣ Q♦ 9♠ 5♣ A♦ plus the drawn 6♠
// cards: suit * 13 + rank - 1 (spades 0, hearts 1, diamonds 2, clubs 3)
const S = (s, r) => s * 13 + r - 1;
function setup(page, mine) {
  const used = new Set(mine);
  const cpu = [], rest = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) (cpu.length < 10 ? cpu : rest).push(c);
  const save = { v: 1, hands: [mine, cpu], stock: rest.slice(1), discard: [rest[0]], turn: 0, phase: 'discard', took: null, totals: [0, 0], reveal: false, starter: 0, acted: true, fresh: mine[mine.length - 1], endInfo: null, lastHand: '' };
  return page.addInitScript((g) => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-gin-game', JSON.stringify(g)); }, save);
}
const card = (page, id) => page.locator(`#area .pc[data-id="${id}"]`);

test('tap a card twice to throw it; Knock shows only when it is allowed', async ({ page }) => {
  const mine = [S(1, 2), S(1, 3), S(1, 4), S(0, 7), S(1, 7), S(2, 7), S(3, 13), S(2, 12), S(0, 9), S(3, 5), S(0, 6)];
  await setup(page, mine);
  await open(page, 'gin-rummy');
  await expect(page.locator('#gin-acts')).toBeHidden();
  await card(page, S(3, 13)).click();                     // K♣: deadwood after 12 + 9 + 5 + 6 = 32: no knock
  await expect(page.locator('#area #gin-acts')).toBeVisible();
  await expect(page.locator('#knock-btn')).toBeHidden();
  await card(page, S(3, 13)).click();                     // again: thrown
  await expect(page.locator('#area .pc.face[data-id="' + S(3, 13) + '"]')).toHaveCount(1);   // now on the discard pile
  await expect(page.locator('#gin-acts')).toBeHidden();
});

test('with 10 or less after the discard, Knock appears, and the result and Next hand show on the table', async ({ page }) => {
  // two runs and a set, deadwood A♦ 2♠ after throwing K♣
  const mine = [S(1, 2), S(1, 3), S(1, 4), S(0, 7), S(1, 7), S(2, 7), S(3, 9), S(3, 10), S(3, 11), S(2, 1), S(3, 13)];
  await setup(page, mine);
  await open(page, 'gin-rummy');
  await card(page, S(3, 13)).click();
  await expect(page.locator('#knock-btn')).toBeVisible();
  await page.click('#knock-btn');
  await expect(page.locator('#area #hand-end')).toBeVisible();
  await expect(page.locator('#next-hand')).toBeVisible();
  await expect(page.locator('#hand-body tr')).toHaveCount(1);
});

test('tapping the discard pile throws the picked card, and Hint lights a card', async ({ page }) => {
  const mine = [S(1, 2), S(1, 3), S(1, 4), S(0, 7), S(1, 7), S(2, 7), S(3, 13), S(2, 12), S(0, 9), S(3, 5), S(0, 6)];
  await setup(page, mine);
  await open(page, 'gin-rummy');
  await page.click('#hint');
  await expect(page.locator('#area .pc.hinted')).toHaveCount(1);
  await card(page, S(2, 12)).click();
  const pile = await page.evaluate(() => JSON.parse(localStorage.getItem('bgs-gin-game')).discard.slice(-1)[0]);
  await page.locator(`#area .pc[data-id="${pile}"]`).click({ force: true });
  await tick(page, 100);
  const top = await page.evaluate(() => JSON.parse(localStorage.getItem('bgs-gin-game')).discard);
  expect(top).toContain(S(2, 12));
});
