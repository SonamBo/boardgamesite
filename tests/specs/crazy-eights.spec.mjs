// Crazy Eights: levels, drawing, the suit picker on the table, who starts, hints and the Hard computer.
import { test, expect } from '@playwright/test';
import { open, tick } from './helpers.mjs';

// a game where it's your turn with the 5 of hearts on the discards; you hold 3♠ 8♠ 8♥ 5♦ 2♣,
// and the top of the draw pile is `next` (18 = 6♥, which fits; 0 = A♠, which doesn't)
function setup(page, { level = 'easy', next = 18, start } = {}) {
  const me = [2, 7, 20, 30, 40], cpu = [1, 3, 5, 9, 10, 11, 12], discard = [17];
  const used = new Set([...me, ...cpu, ...discard, next]);
  const pile = [...Array(52).keys()].filter((c) => !used.has(c)).concat([next]);
  const save = { v: 1, hands: [me, cpu], pile, discard, current: 1, turn: 0, drewThisTurn: false, acted: true, noSuit: [[], []] };
  return page.addInitScript(([s, l, st]) => {
    localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-eights-n', '2'); localStorage.setItem('bgs-eights-level', JSON.stringify(l));
    if (st) localStorage.setItem('bgs-eights-start', JSON.stringify(st)); else localStorage.setItem('bgs-eights-game', JSON.stringify(s));
  }, [save, level, start]);
}
const card = (page, id) => page.locator(`#area .pc[data-id="${id}"]`);

test('Easy lights the playable cards', async ({ page }) => {
  await setup(page, { level: 'easy' });
  await open(page, 'crazy-eights');
  await expect(card(page, 2)).toHaveClass(/dim/);      // 3♠ can't go on the 5♥
  await expect(card(page, 30)).not.toHaveClass(/dim/); // 5♦ can
});
for (const level of ['medium', 'hard']) {
  test(`${level} leaves spotting the plays to you`, async ({ page }) => {
    await setup(page, { level });
    await open(page, 'crazy-eights');
    await expect(card(page, 30)).toBeVisible();
    await expect(page.locator('#area .pc.dim')).toHaveCount(0);
    await expect(page.locator('#status')).not.toContainText('match the suit');
  });
}

test('a drawn card that fits: Play it or Keep it, on the table', async ({ page }) => {
  await setup(page, { next: 18 });
  await open(page, 'crazy-eights');
  await page.locator('#area .stock').click({ force: true });
  await expect(page.locator('#ce-drawn')).toBeVisible();
  await expect(page.locator('#area #ce-drawn')).toHaveCount(1);
  await expect(card(page, 18)).toHaveClass(/sel/);
  // only the drawn card can be played now
  await card(page, 30).click();
  await expect(page.locator('#status')).toContainText('only the card you drew');
  await page.click('#drawn-keep');
  await expect(page.locator('#ce-drawn')).toBeHidden();
  await expect(page.locator('#status')).toContainText('You kept it');
});

test('a drawn card that does not fit passes the turn by itself', async ({ page }) => {
  await setup(page, { next: 0 });
  await open(page, 'crazy-eights');
  await page.locator('#area .stock').click({ force: true });
  await expect(page.locator('#status')).toContainText('your turn passes');
  await expect(page.locator('#ce-drawn')).toBeHidden();
  await tick(page, 1200);
  await expect(page.locator('#area .seat.now')).toContainText('Rosa');
});

test('an eight opens the suit picker over the discards, and ✕ puts it back', async ({ page }) => {
  await setup(page);
  await open(page, 'crazy-eights');
  await card(page, 7).click();
  await expect(page.locator('#area #suit-pick')).toBeVisible();
  await page.click('#suit-cancel');
  await expect(page.locator('#suit-pick')).toBeHidden();
  await expect(card(page, 7)).toBeVisible();
  await card(page, 7).click();
  await page.click('#suit-pick [data-suit="3"]');
  await expect(page.locator('#area #ce-suit')).toBeVisible();
  await expect(page.locator('#ce-suit')).toContainText('clubs');
});

test('the Hint button lights a card and is counted', async ({ page }) => {
  await setup(page, { level: 'hard' });
  await open(page, 'crazy-eights');
  await page.click('#hint');
  await expect(page.locator('#area .pc.hinted')).toHaveCount(1);
  expect(await page.evaluate(() => import('/assets/js/game-ui.js').then((m) => m.hintCount()))).toBe(1);
  // a sensible hint keeps the eights
  const id = await page.locator('#area .pc.hinted').getAttribute('data-id');
  expect(['7', '20']).not.toContain(id);
});

test('Who starts: Computer lets Rosa open the game', async ({ page }) => {
  await setup(page, { start: 'cpu' });
  await open(page, 'crazy-eights');
  await expect(page.locator('#status')).toContainText('Rosa');
  await expect(page.locator('[data-start="cpu"]')).toHaveAttribute('aria-pressed', 'true');
});

test('Hard picks a legal move and keeps an eight when a plain card will do', async ({ page }) => {
  await page.goto('/play/crazy-eights');
  const r = await page.evaluate(async () => {
    const A = await import('/assets/js/eights-ai.js');
    const hand = [7, 17, 4, 30], opts = [7, 17, 30];
    return A.hardPick({ hand, opts, discard: [16], sizes: [4, 5], voids: new Set(), rollouts: 60 });
  });
  expect([17, 30]).toContain(r[0]);
});
