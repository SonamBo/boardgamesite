// The game review in full screen, the names printed on the boards, and the full-screen menu's questions.
import { test, expect } from '@playwright/test';

const EMPTY15 = Array(15).fill('.'.repeat(15)).join('/');
const HEX9 = Array(9).fill('.'.repeat(9)).join('/');
const C4 = Array(6).fill('.'.repeat(7)).join('/');
const RV = '......../......../......../...bg.../...gb.../......../......../........';
const CK = '.b.b.b.b/b.b.b.b./.b.b.b.b/......../......../g.g.g.g./.g.g.g.g/g.g.g.g.';
// slug: [review's game, position, two moves of yours, the first move's name in the review, the cell it names]
const GAMES = {
  chess: ['chess', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ['h2h4', 'a2a3'], 'h4', 'h4'],
  checkers: ['checkers', CK, ['a3-b4', 'c3-d4'], 'a3-b4', 'b4'],
  'russian-checkers': ['russian-checkers', CK, ['a3-b4', 'c3-d4'], 'a3-b4', 'b4'],
  'brazilian-checkers': ['brazilian-checkers', CK, ['a3-b4', 'c3-d4'], 'a3-b4', 'b4'],
  reversi: ['reversi', RV, ['d3', 'c4'], 'd3', 'd3'],
  'four-in-a-row': ['c4', C4, ['1', '7'], 'column 1', 'Column 1'],
  'five-in-a-row': ['gomoku', EMPTY15, ['c4', 'a1'], 'c4', 'c4'],
  hex: ['hex', HEX9, ['e3', 'a1'], 'e3', 'e3'],
  mancala: ['mancala', [4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0], ['1', '6'], 'pit 1', 'Your pit 1']
};
// put a finished game's review button on the page (reviews.spec.mjs plays real games to the end)
async function offer(page, slug, { me, side, plies } = {}) {
  const [game, position, moves] = GAMES[slug];
  await page.evaluate(async ({ slug, game, position, moves, me, side, plies }) => {
    const { offerReview } = await import('/assets/js/review.js');
    const CK = await import('/assets/js/learn-boards.js');
    const read = (p) => (/checkers/.test(game) ? CK.checkersFrom(p) : p);
    const mine = me ?? (game === 'chess' ? 'w' : game === 'mancala' ? 0 : 1);
    const list = plies || moves.map((move) => ({ position, move }));
    document.getElementById('result').hidden = false;
    offerReview(() => ({ game, board: slug === 'five-in-a-row' ? 'gomoku' : slug === 'four-in-a-row' ? 'c4' : slug === 'brazilian-checkers' ? 'russian-checkers' : slug, me: mine,
      plies: list.map((p) => ({ position: read(p.position), side: side ?? mine, move: p.move })) }));
  }, { slug, game, position, moves, me, side, plies });
}
const openIt = async (page) => { await page.evaluate(() => document.querySelector('#result .review-btn').click()); await expect(page.locator('.game-review .rv-acc')).toBeVisible({ timeout: 60_000 }); };

for (const slug of Object.keys(GAMES)) {
  test(`${slug}: Review game shows over a game in full screen, and names squares the board prints`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/play/' + slug);
    await page.click('#max-btn');
    await offer(page, slug);
    await openIt(page);
    // what the player sees and can press is the review
    const seen = await page.evaluate(() => {
      const r = document.querySelector('.game-review'), x = r.querySelector('.jtest-x').getBoundingClientRect();
      return [[innerWidth / 2, innerHeight / 2], [x.x + x.width / 2, x.y + x.height / 2]].every(([a, b]) => r.contains(document.elementFromPoint(a, b)));
    });
    expect(seen).toBe(true);

    // the first move's name, and the letter and number it uses, printed in line with its square
    const [, , , name, cellName] = GAMES[slug];
    await expect(page.locator('.rv-move').first()).toContainText(name);
    const printed = await page.evaluate(({ slug, cellName }) => {
      const mid = (e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height }; };
      const board = document.querySelector('.rv-board-wrap').firstElementChild;
      const cells = [...board.querySelectorAll('[aria-label]')];
      const find = (n) => cells.find((c) => new RegExp('^' + n + '(?![0-9])').test(c.getAttribute('aria-label')));
      const cell = mid(find(cellName));
      const marks = [...board.querySelectorAll('.bl, .mc-no, .hx-at')].filter((m) => getComputedStyle(m).display !== 'none').map((m) => ({ t: m.dataset.t || m.textContent, ...mid(m) }));
      if (slug === 'chess') return { ok: find(cellName).dataset.file === cellName[0] && find(cellName).dataset.rank === cellName[1] && board.querySelectorAll('.edge-rank').length === 8 && board.querySelectorAll('.edge-file').length === 8 };
      if (slug === 'four-in-a-row' || slug === 'mancala') return { ok: marks.some((m) => m.t === cellName.slice(-1) && Math.abs(m.x - cell.x) < cell.w / 3) };
      const rank = marks.some((m) => m.t === cellName.slice(1) && Math.abs(m.y - cell.y) < cell.h / 3);
      const above = slug === 'hex' ? mid(find(cellName[0] + '1')) : cell;   // Hex rows lean: its letters stand over the top row
      return { ok: rank && marks.some((m) => m.t === cellName[0] && Math.abs(m.x - above.x) < cell.w / 3) };
    }, { slug, cellName });
    expect(printed.ok).toBe(true);

    // closing it goes back to the game, still filling the screen
    await page.keyboard.press('Escape');
    await expect(page.locator('.game-review')).toHaveCount(0);
    await expect(page.locator('body')).toHaveClass(/maxed/);
  });
}

test('a game played as Black is reviewed from Black’s side', async ({ page }) => {
  await page.goto('/play/chess');
  await offer(page, 'chess', { me: 'b', plies: [{ position: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', move: 'h7h5' }, { position: 'rnbqkbnr/ppppppp1/8/7p/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 2', move: 'g7g5' }] });
  await openIt(page);
  const y = async (s) => (await page.locator(`.rv-board-wrap [aria-label^="${s},"]`).boundingBox());
  const h8 = await y('h8'), a1 = await y('a1');
  expect(h8.y).toBeGreaterThan(a1.y);
  expect(h8.x).toBeLessThan(a1.x);
});

test('Checkers as Black: the review is turned round, writes captures with ×, and lets Black try a move', async ({ page }) => {
  // black (to move) can only capture: d4 jumps c3 or e3
  const position = '......../......../......../......../...b..../..g..... /......../g.......'.replace(' ', '');
  await page.goto('/play/checkers');
  await offer(page, 'checkers', { me: -1, plies: [{ position, move: 'd4-b2' }, { position: CK, move: 'b6-a5' }] });
  await openIt(page);
  await expect(page.locator('.rv-move').first()).toContainText('d4×b2');
  await expect(page.locator('.rv-move').nth(1)).toContainText('b6-a5');
  expect((await page.locator('.rv-board-wrap [aria-label^="b8"]').boundingBox()).y).toBeGreaterThan((await page.locator('.rv-board-wrap [aria-label^="a1"]').boundingBox()).y);
  // the board gives Black the move
  const moves = await page.evaluate(async (rows) => {
    const { makeBoard, checkersFrom } = await import('/assets/js/learn-boards.js');
    const b = makeBoard('checkers', document.createElement('div'));
    b.set(checkersFrom(rows), -1);
    return b.moves();
  }, position);
  expect(moves).toEqual(['d4-b2']);
});

test('on a phone, a question asked from the full-screen menu can be seen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/play/hex');
  await page.click('#max-btn');
  await page.locator('#hx-board .hx').nth(40).click();
  await page.click('#max-menu-btn');
  await page.locator('.panel [data-level="hard"]').click();
  const card = page.locator('.resume-card');
  await expect(card).toBeVisible();
  await card.locator('[data-r="0"]').click();   // Playwright only clicks what isn't covered
  await expect(card).toHaveCount(0);
  await expect(page.locator('#hx-board .hx.p1')).toHaveCount(1);
});
