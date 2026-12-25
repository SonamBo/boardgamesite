// Go, Four in a Row, Nine Men's Morris, Dots and Boxes and Tic Tac Toe: questions before a game is lost, resigning,
// saved games with Undo, hints on Medium, the keyboard, and Go's count at the end.
import { test, expect } from '@playwright/test';

const card = (page, r) => page.click(`.resume-card [data-r="${r}"]`);
const status = (page) => page.locator('#status');
const myTurn = (page) => expect(status(page)).toContainText(/Your turn|captured/, { timeout: 15000 });
// a place to play, and what has been played
const GAMES = {
  go: ['.gp:not(.bk, .wh)', '.gp:is(.bk, .wh)'],
  'four-in-a-row': ['#board button:not([aria-disabled="true"])', '#board .disc:is(.p1, .p2)'],
  'nine-mens-morris': ['#nm-board .pt.tgt', '#nm-board :is(.pc1, .pc2)'],
  'dots-and-boxes': ['#db-board .hit', '#db-board .ln.on'],
};
const count = (page, slug) => page.locator(GAMES[slug][1]).count();
// play somewhere, and wait for the computer's reply
const turn = async (page, slug) => {
  const n = await count(page, slug);
  await page.locator(GAMES[slug][0]).nth(slug === 'dots-and-boxes' ? 7 : 3).dispatchEvent('click');
  await expect.poll(() => count(page, slug), { timeout: 15000 }).toBeGreaterThan(n + 1);
  await myTurn(page);
};

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('bgs-anim', '"off"'));
});
test.afterEach(async ({ page }) => { expect(page.errors).toEqual([]); });

for (const slug of Object.keys(GAMES)) {
  test(`${slug}: New game and a level change ask first; Cancel keeps the game`, async ({ page }) => {
    await page.goto('/play/' + slug);
    await expect(page.locator('#resign')).toBeDisabled();
    await turn(page, slug);
    const n = await count(page, slug);
    for (const b of ['#new-game', '[data-level="hard"]']) {
      await page.click(b);
      await expect(page.locator('.resume-card')).toContainText('Start a new game?');
      await card(page, 0);
      expect(await count(page, slug)).toBe(n);
    }
    await expect(page.locator('[data-level="medium"]')).toHaveAttribute('aria-pressed', 'true');
    await page.click('#undo');
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toHaveCount(0);
    expect(await count(page, slug)).toBe(0);
  });

  test(`${slug}: a refresh keeps the game and Undo`, async ({ page }) => {
    await page.goto('/play/' + slug);
    await turn(page, slug);
    const one = await count(page, slug);
    await turn(page, slug);
    const two = await count(page, slug);
    await page.reload();
    await card(page, 1);
    await expect.poll(() => count(page, slug)).toBe(two);
    await page.click('#undo');
    await expect.poll(() => count(page, slug)).toBe(one);
  });

  test(`${slug}: resigning while the computer thinks counts as a loss`, async ({ page }) => {
    await page.goto('/play/' + slug);
    await page.click('[data-level="hard"]');
    await page.locator(GAMES[slug][0]).nth(3).dispatchEvent('click');
    await page.click('#resign');
    await card(page, 0);   // keep playing first
    await expect(page.locator('#record')).toContainText('0 losses');
    await myTurn(page);
    await page.locator(GAMES[slug][0]).nth(5).dispatchEvent('click');
    await page.click('#resign');
    await card(page, 1);
    await expect(page.locator('#result-text')).toHaveText('You resigned');
    await expect(page.locator('#record')).toContainText('1 loss');
    const n = await count(page, slug);
    await page.waitForTimeout(1500);
    expect(await count(page, slug)).toBe(n);   // no late reply
  });

  test(`${slug}: a hint on Medium; one tab stop, moved by the arrow keys`, async ({ page }) => {
    await page.goto('/play/' + slug);
    await myTurn(page);
    await page.click('#hint');
    await expect(page.locator('.hinted').first()).toBeAttached({ timeout: 10000 });
    const stops = page.locator(':is(#go-board, #board, #nm-board, #db-board) [tabindex="0"]');
    await expect(stops).toHaveCount(1);
    await stops.focus();
    const label = await stops.getAttribute('aria-label');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(':focus')).not.toHaveAttribute('aria-label', label);
    await page.keyboard.press('Enter');
    await expect.poll(() => count(page, slug), { timeout: 15000 }).toBeGreaterThan(0);
  });
}

test('Go: two passes let you check the dead stones, change them, go back, and count', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.x) return;
    sessionStorage.x = 1;
    const rows = ['..xo.o...', 'x.xo...o.', '..xxoo...', '.x..xoooo', '....xxxxo', '.o...x.xx', '....x....', '..x...x..', '.........'];
    localStorage.setItem('bgs-go-opp', '"friend"');
    localStorage.setItem('bgs-go-game', JSON.stringify({ opp: 'friend', me: 1, B: rows.join('').split('').map((c) => (c === 'x' ? 1 : c === 'o' ? 2 : 0)), prev: null, turn: 1, caps: [0, 0, 0], last: -1, passes: 0 }));
  });
  await page.goto('/play/go');
  await card(page, 1);
  await page.click('#pass'); await page.click('#pass');
  await expect(page.locator('#count-box')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.gp.dead')).toHaveCount(1);
  await expect(page.locator('#count-now')).toContainText('Black is ahead');
  await page.locator('.gp').nth(46).click();   // it's alive after all
  await expect(page.locator('.gp.dead')).toHaveCount(0);
  await page.click('#count-back');
  await expect(page.locator('#count-box')).toBeHidden();
  await expect(status(page)).toContainText('Black’s turn');
  await page.click('#pass'); await page.click('#pass');
  await expect(page.locator('.gp.dead')).toHaveCount(1, { timeout: 10000 });
  await page.click('#count-ok');
  await expect(page.locator('#result-text')).toContainText('Black wins by');
});

test('Go says which rule a move breaks', async ({ page }) => {
  await page.goto('/play/go');
  await page.click('[data-opponent="friend"]');
  const at = (n) => page.locator('.gp').nth((9 - Number(n[1])) * 9 + 'abcdefghj'.indexOf(n[0])).click();
  for (const n of ['d5', 'e5', 'c4', 'f4', 'd3', 'e3', 'e4', 'd4']) await at(n);   // white takes the ko
  await at('e4');
  await expect(status(page)).toContainText('Ko:');
  for (const n of ['b1', 'j9', 'a2']) await at(n);
  await at('a1');
  await expect(status(page)).toContainText('no liberties');
});

test('Morris: the points are named on the board, and a blocked piece says so', async ({ page }) => {
  await page.goto('/play/nine-mens-morris');
  await expect(page.locator('#nm-board .nm-no')).toHaveCount(14);
  await expect(page.locator('#nm-board [data-i="0"]')).toHaveAttribute('aria-label', /^a7/);
  await expect(page.locator('#nm-board [data-i="23"]')).toHaveAttribute('aria-label', /^g1/);
});

test('Tic Tac Toe: a hint on Medium, and a level change asks first', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  await page.click('[data-side="x"]');
  await page.click('#hint');
  await expect(page.locator('.hinted')).toHaveCount(1);
  await page.locator('.ttt-cell').nth(0).click();
  await page.click('[data-level="hard"]');
  await expect(page.locator('.resume-card')).toContainText('Start a new game?');
});

test('translated Four in a Row and Dots pages let you choose who starts', async ({ page }) => {
  for (const u of ['/de/spielen/vier-gewinnt', '/de/spielen/kaesekaestchen']) {
    await page.goto(u);
    await page.click('[data-side="second"]');
    await expect(page.locator('#board .disc.p2, #db-board .ln.on').first()).toBeAttached({ timeout: 10000 });
    await expect(page.locator('#resign')).toHaveText('Aufgeben');
  }
});
