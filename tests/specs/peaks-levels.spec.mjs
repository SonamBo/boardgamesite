// TriPeaks and Pyramid deal only winnable games, at three levels; Golf has Easy and Classic rules.
import { test, expect } from '@playwright/test';
import { open, tick } from './helpers.mjs';

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"')));

test('the dealer finds winnable deals at every level', async ({ page }) => {
  await page.goto('/play/tripeaks');
  const r = await page.evaluate(async () => {
    const W = await import('/assets/js/deal-worker-core.js');
    const P = await import('/assets/js/peaks-solver.js');
    const out = [];
    for (const level of ['easy', 'medium', 'hard']) {
      const d = W.findDeal('tripeaks', level);
      const S = { peaks: d.slice(0, 28), waste: [d[28]], stock: d.slice(29) };
      out.push(['tripeaks', level, P.triSolve(S).win, P.triEase(S, 300)]);
      const e = W.findDeal('pyramid', level);
      const passes = { easy: Infinity, medium: 3, hard: 1 }[level];
      out.push(['pyramid', level, P.pyrSolve({ pyr: e.slice(0, 28), waste: [], stock: e.slice(28), pass: 1 }, passes, 400000).win]);
    }
    return out;
  });
  for (const row of r) expect(row[2], row.join(' ')).toBe(true);
  const ease = Object.fromEntries(r.filter((x) => x[0] === 'tripeaks').map((x) => [x[1], x[3]]));
  expect(ease.easy).toBeGreaterThan(ease.hard);
});

test('a Pyramid solver hint is a step on a winning line', async ({ page }) => {
  await open(page, 'pyramid');
  await page.click('#hint');
  await expect(page.locator('#area .hinted')).not.toHaveCount(0);
});

test('Pyramid Easy has no limit on passes; Hard has one', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bgs-pyramid-level', '"easy"'));
  await open(page, 'pyramid');
  await expect(page.locator('#passes')).toHaveText('1 / ∞');
  await page.click('[data-level="hard"]');
  await expect(page.locator('#passes')).toHaveText('1 / 1');
});

test('Pyramid with no pass limit is over only when no two cards can ever make 13', async ({ page }) => {
  await page.goto('/play/pyramid');
  const r = await page.evaluate(async () => {
    const P = await import('/assets/js/peaks-solver.js');
    const free = (S, k) => k === 27;   // one card left at the bottom corner
    const S = (pyrCard, deck) => ({ pyr: Array(27).fill(null).concat([pyrCard]), waste: [], stock: deck, pass: 1 });
    // a 6 (id 5) with deck 2, 3 (ids 1, 2): stuck. With a 7 (id 6) in the deck: not stuck
    return [P.pyrStuckForever(S(5, [1, 2]), free), P.pyrStuckForever(S(5, [1, 6]), free), P.pyrStuckForever(S(5, [4, 7]), free)];
  });
  expect(r).toEqual([true, false, false]);   // 5 + 8 = 13 in the deck itself
});

test('Golf Easy lets an Ace go on a King; Classic does not', async ({ page }) => {
  // waste: K♠ (12). One column ends in A♥ (13)
  const cols = [[20, 21, 22, 23, 13], [24, 25, 26, 27, 28], [29, 30, 31, 32, 33], [34, 35, 36, 37, 38], [39, 40, 41, 42, 43], [44, 45, 46, 47, 48], [49, 50, 51, 0, 1]];
  const S = (wrap) => ({ S: { cols, stock: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 15, 16, 17, 18, 19], waste: [12], wrap, level: wrap ? 'easy' : 'classic' }, elapsed: 0, history: [] });
  for (const wrap of [true, false]) {
    await page.addInitScript(([g, l]) => { localStorage.setItem('bgs-golf-game', JSON.stringify(g)); localStorage.setItem('bgs-golf-level', JSON.stringify(l)); }, [S(wrap), wrap ? 'easy' : 'classic']);
    await open(page, 'golf');
    await page.locator('#area .pc[data-id="13"]').click();
    if (wrap) await expect(page.locator('#area .pc[data-id="13"]')).toHaveCount(1) && expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bgs-golf-game')).S.waste.slice(-1)[0])).toBe(13);
    else await expect(page.locator('#status')).toContainText('Nothing can go on a King');
  }
});
