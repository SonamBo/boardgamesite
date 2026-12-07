// Klondike, FreeCell and Spider: winnable deals by level, solver hints and the "no more moves" bar.
import { test, expect } from '@playwright/test';

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"')));

test('Klondike deals at each level are won by the solver, Draw 1 and Draw 3', async ({ page }) => {
  await page.goto('/play/solitaire');
  const r = await page.evaluate(async () => {
    const K = await import('/assets/js/klondike-solver.js');
    const E = await import('/assets/js/solitaire-engine.js');
    const out = [];
    for (const draw of [1, 3]) for (const level of ['easy', 'medium', 'hard']) {
      const seed = K.findDeal(level, draw);
      const res = K.solve(E.deal(K.seededRandom(seed), draw), { cap: 15000 });
      out.push([draw, level, res.win, K.gradeOf(res.nodes, draw)]);
    }
    return out;
  });
  for (const [draw, level, win, grade] of r) { expect(win, `draw ${draw} ${level}`).toBe(true); expect(grade).toBe(level); }
});

test('Klondike: the site’s seeded shuffle matches the solver’s', async ({ page }) => {
  await page.goto('/play/solitaire');
  const same = await page.evaluate(async () => {
    const K = await import('/assets/js/klondike-solver.js');
    const { rng } = await import('/assets/js/solo.js');
    const a = rng(12345), b = K.seededRandom(12345);
    return [0, 1, 2, 3, 4].every(() => a() === b());
  });
  expect(same).toBe(true);
});

test('Klondike: a deal comes up, and Hint lights a move', async ({ page }) => {
  await page.goto('/play/solitaire');
  await expect(page.locator('#area[data-dealt="1"]')).toHaveCount(1, { timeout: 30000 });
  await page.click('#hint');
  await expect(page.locator('#status')).toContainText(/Hint:|solver/, { timeout: 30000 });
});

test('Klondike: a game with no card that can move is recognised as stuck', async ({ page }) => {
  // a lone King heading its column, nothing in the deck: no card can go anywhere
  await page.goto('/play/solitaire');
  const stuck = await page.evaluate(async () => {
    const K = await import('/assets/js/klondike-solver.js');
    const s = { stock: [], waste: [], found: [[], [], [], []], tab: [[{ c: 12, up: true }], [], [], [], [], [], []], draw: 1 };
    return K.anyMoveLeft(s);
  });
  expect(stuck).toBe(false);
});

test('FreeCell: a level gives a deal graded at that level, and Hint lights a card and its place', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bgs-fc-level', '"easy"'));
  await page.goto('/play/freecell');
  await expect(page.locator('#deal')).toContainText('Easy');
  await page.click('#hint');
  await expect(page.locator('#status')).toContainText(/Hint:/, { timeout: 20000 });
  await expect(page.locator('#area .hinted')).toHaveCount(2);
  const n = Number((await page.locator('#deal').textContent()).match(/\d+/)[0]);
  const g = await page.evaluate((d) => import('/assets/js/freecell-grades.js').then((m) => m.GRADES[d - 1]), n);
  expect(g).toBe('E');
});

test('FreeCell: the solver agrees with the grades (2 free cells for an Easy deal)', async ({ page }) => {
  await page.goto('/play/freecell');
  const r = await page.evaluate(async () => {
    const F = await import('/assets/js/freecell-solver.js');
    const { GRADES } = await import('/assets/js/freecell-grades.js');
    const easy = GRADES.indexOf('E') + 1;
    return [F.solve(F.dealCards(easy), { cells: 2, cap: 20000 }).win, F.solve(F.dealCards(11982), { cap: 3000 }).win];
  });
  expect(r[0]).toBe(true);
  expect(r[1]).not.toBe(true);   // #11982 has no solution
});

test('Spider: suits and level are separate settings, and Hint works', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('bgs-spider-level', '"medium"'); localStorage.setItem('bgs-spider-deal-level', '"easy"'); });
  await page.goto('/play/spider');
  await expect(page.locator('#status')).toContainText('2 suits, Easy', { timeout: 30000 });
  await expect(page.locator('[data-suits="medium"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-level="easy"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#hint');
  await expect(page.locator('#status')).toContainText(/Hint:/, { timeout: 30000 });
});
