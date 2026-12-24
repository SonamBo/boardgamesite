// Chess page: the fixes from the December 2026 audit.
import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const C = await import(fileURLToPath(new URL('../../public/assets/js/chess-engine.js', import.meta.url)));
const at = (page, s) => page.locator(`#chess-board .cs[data-file="${s[0]}"][data-rank="${s[1]}"]`);
const move = async (page, a, b) => { await at(page, a).click(); await at(page, b).click(); };
const moves = (page) => page.locator('#moves li').allTextContents();
const card = (page) => page.locator('.resume-card');
const yourMove = (page) => expect(page.locator('#status')).toHaveText(/Your move|You’re in check/, { timeout: 15000 });

// open the page, optionally with a saved position
async function open(page, { fen, side = 'w', opp = 'cpu', level = 'easy' } = {}) {
  await page.addInitScript((a) => {
    if (sessionStorage.getItem('set')) return;
    sessionStorage.setItem('set', '1');
    localStorage.setItem('bgs-consent', '"no"');
    for (const [k, v] of [['side', a.side], ['opp', a.opp], ['level', a.level]]) localStorage.setItem('bgs-chess-' + k, JSON.stringify(v));
    if (a.fen) localStorage.setItem('bgs-chess-game', JSON.stringify({ opp: a.opp, side: a.side, fen: a.fen, sans: [], keys: [], last: null }));
  }, { fen, side, opp, level });
  await page.goto('/play/chess');
  if (fen) await card(page).locator('[data-r="1"]').click();
}

test('playing Black, Undo is off until you have moved, and then goes back to your turn', async ({ page }) => {
  await open(page, { side: 'b' });
  await yourMove(page);
  expect((await moves(page)).length).toBe(1);
  await expect(page.locator('#undo')).toBeDisabled();
  await expect(page.locator('#resign')).toBeDisabled();   // the computer's opening alone isn't a game to lose
  await move(page, 'a7', 'a6');
  await expect(page.locator('#undo')).toBeEnabled({ timeout: 15000 });
  await page.click('#undo');
  await yourMove(page);
  await expect(page.locator('#moves li')).toHaveText(/^1\. \S+$/);
  await expect(page.locator('#undo')).toBeDisabled();
  await move(page, 'a7', 'a5');   // the game goes on
  await expect(page.locator('#moves')).toContainText('a5');
});

test('New game and a new level ask first, and New game works while the computer thinks', async ({ page }) => {
  await open(page, { level: 'hard' });
  await move(page, 'e2', 'e4');
  await expect(page.locator('#status')).toContainText('thinking');
  await page.click('#new-game');
  await card(page).locator('[data-r="0"]').click();
  await expect(page.locator('#moves li')).toHaveCount(1);
  await yourMove(page);
  await page.click('[data-level="easy"]');
  await card(page).locator('[data-r="0"]').click();
  await expect(page.locator('[data-level="hard"]')).toHaveAttribute('aria-pressed', 'true');
  await move(page, 'd2', 'd4');
  await page.click('#new-game');
  await card(page).locator('[data-r="1"]').click();
  await expect(page.locator('#moves li')).toHaveCount(0);
  await page.waitForTimeout(3500);   // the reply it was thinking about never lands
  await expect(page.locator('#moves li')).toHaveCount(0);
});

test('promotion: cancel, then choose; two players at the bottom too', async ({ page }) => {
  await open(page, { fen: '7k/P7/8/8/8/8/6pp/K7 w - - 0 40' });
  await move(page, 'a7', 'a8');
  await expect(page.locator('#promo')).toBeVisible();
  await at(page, 'e4').click();
  await expect(page.locator('#promo')).toBeHidden();
  await move(page, 'a7', 'a8');
  await page.keyboard.press('Escape');
  await expect(page.locator('#promo')).toBeHidden();
  await move(page, 'a7', 'a8');
  await page.getByRole('button', { name: 'Knight', exact: true }).click();
  await expect(at(page, 'a8')).toHaveAttribute('aria-label', 'a8, white knight');
});

test('two players: Black promotes at the bottom, plain names, and Resign names the winner', async ({ page }) => {
  await open(page, { fen: '7k/8/8/8/8/8/K5p1/8 b - - 0 40', opp: 'friend' });
  await expect(page.locator('#name-w')).toHaveText('White');
  await move(page, 'g2', 'g1');
  const queen = await page.locator('[data-promo="q"]').boundingBox(), sq = await at(page, 'g1').boundingBox();
  expect(Math.abs(queen.y - sq.y)).toBeLessThan(4);
  expect(Math.abs(queen.x - sq.x)).toBeLessThan(4);
  await page.click('[data-promo="q"]');
  await expect(at(page, 'g1')).toHaveAttribute('aria-label', 'g1, black queen');
  await expect(page.locator('#cap-b')).toContainText('+9');
  await page.click('#resign');
  await card(page).locator('[data-r="1"]').click();
  await expect(page.locator('#result-text')).toHaveText('Black wins!');
});

test('in check, the page says so', async ({ page }) => {
  await open(page, { fen: 'rnbqk1nr/pppp1ppp/8/4p3/1b1PP3/8/PPP2PPP/RNBQKBNR w KQkq - 1 3' });
  await expect(page.locator('#status')).toHaveText('You’re in check: save your king');
  await at(page, 'a2').click();
  await expect(page.locator('#status')).toHaveText('You’re in check: that piece can’t help');
});

test('after a refresh, Undo still goes back and the move list is whole', async ({ page }) => {
  await open(page);
  for (const [k, a, b] of [[0, 'e2', 'e4'], [1, 'a2', 'a3']]) {
    await move(page, a, b);
    await expect(page.locator('#moves li').nth(k)).toHaveText(/^\d\. \S+ \S+$/, { timeout: 15000 });   // the computer has replied
    await yourMove(page);
  }
  const before = await moves(page);
  await page.reload();
  await card(page).locator('[data-r="1"]').click();
  expect(await moves(page)).toEqual(before);
  await page.click('#undo');
  await page.click('#undo');
  await expect(page.locator('#moves li')).toHaveCount(0);
  await page.click('#new-game');   // nothing left to lose: no question
  await expect(card(page)).toHaveCount(0);
});

test('a finished game counts full moves; resigning is a loss', async ({ page }) => {
  await open(page, { fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 30' });
  await move(page, 'd1', 'd8');
  await expect(page.locator('#result-text')).toHaveText('Checkmate! You won');
  await expect(page.locator('#result-sub')).toContainText('1 move played.');
  await page.goto('/play/chess');
  await move(page, 'e2', 'e4');
  await expect(page.locator('#moves li')).toHaveText(/^1\. \S+ \S+$/, { timeout: 15000 });
  await page.click('#resign');
  await card(page).locator('[data-r="1"]').click();
  await expect(page.locator('#result-text')).toHaveText('You resigned');
});

test('arrow keys move around the board, and hints are offered on Easy and Medium', async ({ page }) => {
  await open(page);
  await at(page, 'e2').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.locator('#moves li')).toHaveText(/^1\. e4 \S+$/, { timeout: 15000 });
  await page.click('[data-level="medium"]');
  await card(page).locator('[data-r="1"]').click();
  await page.click('#hint');
  await expect(page.locator('.cs.hinted')).toHaveCount(2, { timeout: 10000 });
  await page.click('[data-level="hard"]');
  await expect(page.locator('#hint')).toBeHidden();
});

test('the engine finishes queen and king against a bare king', () => {
  let s = C.fromFen('8/8/8/3k4/8/8/4Q3/4K3 w - - 0 1'), st;
  const keys = [C.key(s)];
  while (!(st = C.status(s, keys)).over) {
    s = C.make(s, s.turn === 'w' ? C.bestMove(s, 'medium', Math.random, keys) : C.judge(s, 1)[0].m);
    keys.push(C.key(s));
  }
  expect(st).toMatchObject({ result: 'w', reason: 'checkmate' });
});
