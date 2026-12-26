// Checkers, Russian Checkers and Brazilian Checkers share one page script (checkers.js): questions before a game is
// lost, resigning, saved games with Undo, captures entered one square at a time, draws, hints and the keyboard.
import { test, expect } from '@playwright/test';

const GAMES = { checkers: ['ck', 'black'], 'russian-checkers': ['rck', 'white'], 'brazilian-checkers': ['bck', 'white'] };   // key; the side that moves first
const sq = (n) => (8 - Number(n[1])) * 8 + 'abcdefgh'.indexOf(n[0]);
const cell = (page, n) => page.locator(`#board [data-i="${sq(n)}"]`);
const card = (page, r) => page.click(`.resume-card [data-r="${r}"]`);
const status = (page) => page.locator('#status');
// a piece that can move is lit (the page says “Your turn” before its script has loaded, too)
const myTurn = (page) => page.waitForSelector('#board .can').then(() => expect(status(page)).toContainText('Your turn', { timeout: 15000 }));
const board = (o) => { const b = Array(64).fill(0); for (const [n, p] of Object.entries(o)) b[sq(n)] = p; return b; };
// any legal move of yours, all the way through a capture
const move = (page) => page.waitForSelector('#board .can').then(() => page.evaluate(() => {
  document.querySelector('#board .can').click();
  for (let i = 0; i < 9; i++) { const d = document.querySelector('#board .hint-dot'); if (!d) break; d.parentElement.click(); }
}));
const open = async (page, slug, store = {}) => {
  await page.addInitScript(([k, s]) => {
    if (sessionStorage.seeded) return;
    sessionStorage.seeded = '1';
    localStorage.setItem('bgs-anim', '"off"');
    for (const [n, v] of Object.entries(s)) localStorage.setItem('bgs-' + k + '-' + n, JSON.stringify(v));
  }, [GAMES[slug][0], store]);
  await page.goto('/play/' + slug);
};
const saved = (b, more = {}) => ({ game: { board: board(b), quiet: 0, seen: {}, toMove: 1, lastPath: null, mode: 'cpu', me: 1, ...more } });

test.beforeEach(({ page }) => { page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message)); });
test.afterEach(({ page }) => { expect(page.errors).toEqual([]); });

for (const [slug, [, first]] of Object.entries(GAMES)) {
  test(`${slug}: New game and a level change ask first; Cancel keeps the game`, async ({ page }) => {
    await open(page, slug, { side: first });
    await myTurn(page);
    await move(page);
    await myTurn(page);
    for (const b of ['#new-game', '[data-level="hard"]']) {
      await page.click(b);
      await expect(page.locator('.resume-card')).toContainText('Start a new game?');
      await card(page, 0);
      await expect(page.locator('.mh-mv')).toHaveCount(2);
    }
    await expect(page.locator('[data-level="medium"]')).toHaveAttribute('aria-pressed', 'true');
    await page.click('#undo');
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toHaveCount(0);
  });

  test(`${slug}: a refresh keeps the moves, Undo and the side`, async ({ page }) => {
    await open(page, slug, { side: first });
    for (let k = 0; k < 2; k++) { await myTurn(page); await move(page); }
    await myTurn(page);
    const names = await page.locator('.mh-mv').allTextContents();
    expect(names).toHaveLength(4);
    await page.reload();
    await expect(page.locator('.resume-card')).toContainText('you play ' + (first === 'black' ? 'black' : 'gold'));
    await card(page, 1);
    expect(await page.locator('.mh-mv').allTextContents()).toEqual(names);
    await page.click('#undo');
    await expect(page.locator('.mh-mv')).toHaveCount(2);
  });

  test(`${slug}: resigning while the computer thinks counts as a loss`, async ({ page }) => {
    await open(page, slug, { side: first, level: 'hard' });
    await myTurn(page);
    await expect(page.locator('#resign')).toBeDisabled();
    await move(page);
    await page.click('#resign');
    await card(page, 1);
    await expect(page.locator('#result-text')).toHaveText('You resigned');
    await expect(page.locator('#record')).toContainText('1 loss');
  });

  test(`${slug}: a double capture shows where the piece is, and can be started again`, async ({ page }) => {
    await open(page, slug, saved({ c3: 1, d4: -1, d6: -1, h8: -1, h2: 1 }));
    await card(page, 1);
    // another piece says why it can't move
    await cell(page, 'h2').click();
    await expect(status(page)).toHaveText('You must capture: use a ringed piece');
    await cell(page, 'c3').click();
    await cell(page, 'e5').click();
    await expect(status(page)).toContainText('Keep capturing');
    await expect(cell(page, 'e5').locator('.piece')).toHaveCount(1);
    await expect(cell(page, 'c3').locator('.piece')).toHaveCount(0);
    await expect(cell(page, 'd4').locator('.piece')).toHaveCSS('opacity', '0.45');
    await cell(page, 'e5').click();   // put it back
    await expect(cell(page, 'c3').locator('.piece')).toHaveCount(1);
    await cell(page, 'c3').click();
    await cell(page, 'e5').click();
    await page.keyboard.press('Escape');
    await expect(cell(page, 'c3').locator('.piece')).toHaveCount(1);
    await cell(page, 'c3').click();
    await cell(page, 'e5').click();
    await cell(page, 'c7').click();
    await expect(page.locator('#board .piece.cpu')).toHaveCount(1);
    await expect(cell(page, 'c7').locator('.piece')).toHaveCount(1);
  });

  test(`${slug}: 2 players are Gold and Black, and the same position three times is a draw`, async ({ page }) => {
    await open(page, slug, { opp: 'friend', ...saved({ a1: 2, h2: -2 }, { mode: 'friend', toMove: first === 'black' ? -1 : 1 }) });
    await card(page, 1);
    const black = [['h2', 'g1'], ['g1', 'h2']], gold = [['a1', 'b2'], ['b2', 'a1']];
    const order = first === 'black' ? [black, gold] : [gold, black];
    let k = 0;
    await expect(status(page)).toHaveText(first === 'black' ? 'Black’s turn' : 'Gold’s turn');
    while (!(await page.locator('#result').isVisible()) && k < 12) {
      const [a, b] = order[k % 2][(k >> 1) % 2];
      await cell(page, a).click(); await cell(page, b).click();
      k++;
    }
    await expect(page.locator('#result-sub')).toHaveText('The same position came up three times.');
    expect(k).toBeLessThan(11);
  });

  test(`${slug}: a hint on Medium lights a legal move; arrow keys and Enter play`, async ({ page }) => {
    await open(page, slug, { side: 'white' });
    await myTurn(page);
    await page.click('#hint');
    await expect(page.locator('#board .hinted')).toHaveCount(2, { timeout: 10000 });
    await expect(page.locator('#board .hinted.can')).toHaveCount(1);
    await expect(page.locator('#board [tabindex="0"]')).toHaveCount(1);
    await cell(page, 'a3').focus();
    await page.keyboard.press('ArrowRight');
    await expect(cell(page, 'c3')).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowUp');
    await expect(cell(page, 'd4')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.mh-mv', { hasText: 'c3-d4' })).toHaveCount(1);   // (the computer may take the piece)
  });
}

test('the Checkers draw says why', async ({ page }) => {
  await open(page, 'checkers', saved({ a1: 2, h8: -2 }, { quiet: 79 }));
  await card(page, 1);
  await cell(page, 'a1').click();
  await cell(page, 'b2').click();
  await expect(page.locator('#result-sub')).toHaveText('40 moves each with only kings moving and nothing captured.');
});

test('translated Checkers pages offer your colour and say who starts', async ({ page }) => {
  for (const [url, words] of [['/de/spielen/dame', 'Schwarz, die dunklere Seite, fängt an'], ['/es/jugar/damas', 'Empiezan las negras'], ['/fr/jouer/dames', 'commencent'], ['/pt/jogar/damas', 'As pretas, o lado mais escuro, começam']]) {
    await page.goto(url);
    await expect(page.locator('[data-side]')).toHaveCount(2);
    await expect(page.locator('.game-guide > ol').first().locator('xpath=preceding-sibling::p').filter({ hasText: words })).toBeVisible();   // before the numbered rules
    await expect(page.locator('#resign')).toBeVisible();
  }
});
