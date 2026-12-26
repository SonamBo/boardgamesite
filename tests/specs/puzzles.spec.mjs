// Sudoku, Mines, Slide & Merge, Sliding Tiles and Picture Logic: fair puzzles, saved games, hints that explain,
// questions before a game is lost, and the win screens.
import { test, expect } from '@playwright/test';

const card = (page, r) => page.click(`.resume-card [data-r="${r}"]`);
const status = (page) => page.locator('#status');
const saved = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);
const setup = (page, items) => page.addInitScript((it) => {
  if (sessionStorage.x) return;
  sessionStorage.x = 1;
  for (const k in it) localStorage.setItem(k, JSON.stringify(it[k]));
}, { 'bgs-consent': 'no', 'bgs-anim': 'off', ...items });
const link = (o) => '?c=' + Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

test.beforeEach(async ({ page }) => { page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message)); });
test.afterEach(async ({ page }) => { expect(page.errors).toEqual([]); });

// ---------- The puzzles themselves (run in the page, straight from the game's own files) ----------
test('Sudoku: every level needs its own methods, has one solution, and hints alone solve it', async ({ page }) => {
  await page.goto('/play/sudoku');
  const bad = await page.evaluate(async () => {
    const S = await import('/assets/js/sudoku-engine.js'), { rng } = await import('/assets/js/solo.js'), out = [];
    ['easy', 'medium', 'hard', 'expert'].forEach((level, want) => {
      for (let s = 0; s < 12; s++) {
        const m = S.generate(rng(s * 101 + 7), level), g = m.puzzle.slice();
        if (S.grade(m.puzzle) !== want + 1) out.push(level + ' ' + s + ' grade');
        if (S.countSolutions(m.puzzle) !== 1) out.push(level + ' ' + s + ' solutions');
        for (let h; g.includes(0) && (h = S.nextStep(g));) { if (h.v !== m.solution[h.i]) { out.push(level + ' ' + s + ' hint'); break; } g[h.i] = h.v; }
        if (g.includes(0)) out.push(level + ' ' + s + ' stuck');
      }
    });
    return out;
  });
  expect(bad).toEqual([]);
});

test('Mines: no-guess fields can be cleared by reasoning from any first square; deductions are never wrong', async ({ page }) => {
  await page.goto('/play/mines');
  const bad = await page.evaluate(async () => {
    const M = await import('/assets/js/mines-engine.js'), { rng } = await import('/assets/js/solo.js'), out = [];
    for (const [w, h, m, n] of [[9, 9, 10, 30], [16, 16, 40, 30], [30, 16, 99, 12]]) for (let s = 0; s < n; s++) {
      const start = [0, w - 1, (h >> 1) * w + (w >> 1)][s % 3], NB = M.neighboursOf(w, h);
      const at = M.lay(w, h, m, start, rng(s), true);
      if (at.filter(Boolean).length !== m) out.push('count');
      if ([start, ...NB[start]].some((i) => at[i])) out.push('first square');
      if (!M.clear(w, h, at, start).done) out.push(w + 'x' + h + ' ' + s + ' needs a guess');
      if (JSON.stringify(at) !== JSON.stringify(M.lay(w, h, m, start, rng(s), true))) out.push('not repeatable');
    }
    for (let s = 0; s < 40; s++) {
      const NB = M.neighboursOf(16, 16), at = M.lay(16, 16, 40, 136, rng(s), false), view = Array(256).fill(-1), known = Array(256).fill(0);
      const dig = (i) => { const q = [i]; while (q.length) { const c = q.pop(); if (view[c] !== -1) continue; view[c] = NB[c].filter((j) => at[j]).length; if (!view[c]) q.push(...NB[c]); } };
      dig(136);
      for (let d; (d = M.step(view, NB, 40, known));) {
        if (d.safe.some((i) => at[i]) || d.mines.some((i) => !at[i])) { out.push('wrong deduction'); break; }
        d.mines.forEach((i) => { known[i] = 1; }); d.safe.forEach(dig);
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test('Picture Logic: every drawing is the right size and solvable by logic, and hints alone finish it', async ({ page }) => {
  await page.goto('/play/picture-logic');
  const r = await page.evaluate(async () => {
    const E = await import('/assets/js/picture-logic-engine.js'), { PICTURES } = await import('/assets/js/picture-logic-pictures.js'), out = [], count = {};
    for (const k in PICTURES) {
      count[k] = PICTURES[k].length;
      if (new Set(PICTURES[k].map(([n]) => n)).size !== PICTURES[k].length) out.push(k + ' has two of the same name');
      for (const [name, rows] of PICTURES[k]) {
        const P = E.fromDrawing(rows, name), n = E.SIZES[k];
        if (P.n !== n || P.pic.some((row) => row.length !== n)) out.push(k + ' ' + name + ' size');
        if (!E.logicSolvable(P.rowClues, P.colClues)) out.push(k + ' ' + name + ' needs a guess');
        const state = Array(n * n).fill(0);
        for (let s; (s = E.certain(P, state));) state[s.i] = s.v ? 1 : 2;
        if (state.some((v, i) => (v === 1) !== !!P.pic.flat()[i])) out.push(k + ' ' + name + ' hints');
      }
    }
    return { out, count };
  });
  expect(r.out).toEqual([]);
  expect(r.count).toEqual({ easy: 23, medium: 34, hard: 20 });   // the page's text gives these numbers
  await expect(page.locator('.game-guide')).toContainText('77 drawings to find: 23 small, 34 medium and 20 big');
});

// ---------- All five ----------
const START = {
  sudoku: (page) => page.click('#hint'),
  mines: (page) => page.locator('.mn').nth(136).click(),
  'slide-merge': async (page) => { for (const k of ['ArrowLeft', 'ArrowUp', 'ArrowRight']) await page.keyboard.press(k); },
  'sliding-tiles': (page) => page.locator('.st-tile.can').first().click(),
  'picture-logic': (page) => page.locator('.pic-cell').nth(3).click()
};
const LOOK = { sudoku: '#grid', mines: '#field', 'slide-merge': '#merge-board', 'sliding-tiles': '#slide-board', 'picture-logic': '#pic-grid' };
const look = (page, slug) => page.locator(LOOK[slug]).evaluate((el) => el.getAttribute('aria-label') + '|' + [...el.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')).join('|'));

for (const slug of Object.keys(START)) {
  test(`${slug}: New game asks first, and a refresh brings the game back`, async ({ page }) => {
    await setup(page, {});
    await page.goto('/play/' + slug);
    await expect(page.locator('#record')).not.toBeEmpty();
    await page.waitForTimeout(300);
    await START[slug](page);
    await page.waitForTimeout(300);
    const before = await look(page, slug);
    await page.click('#new-game');
    await card(page, 0);
    expect(await look(page, slug)).toBe(before);
    await page.reload();
    await expect(status(page)).toContainText('where you left it');
    expect(await look(page, slug)).toBe(before);
    await page.click('#new-game');
    await card(page, 1);
    await expect.poll(() => look(page, slug)).not.toBe(before);
  });
}

test('the score, moves and time can be seen on a phone and in full screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, {});
  for (const slug of ['sudoku', 'slide-merge', 'sliding-tiles', 'picture-logic']) {
    await page.goto('/play/' + slug);
    const mini = page.locator('.mini-stats');
    await expect(mini).toBeInViewport({ ratio: 1 });
    await page.evaluate(() => { document.body.classList.add('maxed'); });
    await expect(page.locator('.score-strip')).toBeInViewport({ ratio: 1 });   // full screen has the score strip instead
    await expect(mini).toBeHidden();
  }
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/play/slide-merge');
  await expect(page.locator('.mini-stats')).toBeHidden();   // the panel shows it there
});

test('grids are one Tab stop, moved by the arrow keys', async ({ page }) => {
  await setup(page, {});
  for (const slug of ['sudoku', 'mines', 'picture-logic']) {
    await page.goto('/play/' + slug);
    const stop = page.locator(LOOK[slug] + ' button[tabindex="0"]');
    await expect(stop).toHaveCount(1);
    await stop.focus();
    const was = await stop.getAttribute('aria-label');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(':focus')).not.toHaveAttribute('aria-label', was);
    await expect(stop).toHaveCount(1);
  }
});

// ---------- Sudoku ----------
test('Sudoku: hints say why; a puzzle solved with hints sets no best time and no challenge', async ({ page }) => {
  await setup(page, { 'bgs-sdk-level': 'easy' });
  await page.goto('/play/sudoku');
  await page.click('#hint');
  await expect(status(page)).toHaveText(/^Hint: (\d) goes in row \d, column \d\. It’s the only place for \1 in this box\.$/);
  while (await page.locator('#result').isHidden()) await page.click('#hint');
  await expect(page.locator('#result-sub')).toContainText('Best times are for puzzles solved without hints.');
  await expect(page.locator('#record')).toHaveText('1 puzzle solved');
  await expect(page.locator('.chal-send')).toHaveCount(0);
});

test('Sudoku: a wrong number isn’t given away by the count, both clashing numbers turn red, and Hint puts it right', async ({ page }) => {
  await setup(page, {});
  await page.goto('/play/sudoku');
  await page.click('#hint');
  const g = await saved(page, 'bgs-sdk-game');
  const row = [0, 1, 2, 3, 4, 5, 6, 7, 8].find((r) => g.grid.slice(r * 9, r * 9 + 9).includes(0) && g.puzzle.slice(r * 9, r * 9 + 9).some(Boolean));
  const c = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => row * 9 + k), hole = c.find((i) => !g.grid[i]), giv = c.find((i) => g.puzzle[i]), v = g.puzzle[giv];
  const left = page.locator('.pad-num').nth(v - 1).locator('small'), n = Number(await left.textContent());
  await page.click(`.sdk-cell[data-i="${hole}"]`);
  await page.keyboard.press(String(v));
  await expect(left).toHaveText(n > 1 ? String(n - 1) : '');
  await expect(page.locator(`.sdk-cell[data-i="${hole}"]`)).toHaveClass(/bad/);
  await expect(page.locator(`.sdk-cell[data-i="${giv}"]`)).toHaveClass(/given.*bad/);
  await page.click('#hint');
  await expect(status(page)).toContainText('was wrong. It’s ' + g.solution[hole]);
});

test('Sudoku: solving the daily puzzle updates the streak at once', async ({ page }) => {
  await setup(page, {});
  await page.goto('/play/sudoku?mode=daily');
  await expect(page.locator('#daily-streak')).toHaveText('0 days');
  while (await page.locator('#result').isHidden()) await page.click('#hint');
  await expect(page.locator('#daily-streak')).toHaveText('1 day');
});

// ---------- Mines ----------
test('Mines: hints alone clear a no-guess field, and each says why', async ({ page }) => {
  await setup(page, { 'bgs-mines-level': 'easy' });
  await page.goto('/play/mines');
  await page.click('#hint');
  await expect(status(page)).toContainText('Dig any square to start');
  await page.locator('.mn').nth(40).click();
  for (let k = 0; k < 80 && await page.locator('#result').isHidden(); k++) {
    await page.click('#hint');
    await expect(status(page)).toHaveText(/^Hint: the marked square is safe\. .+/);
    await page.locator('.mn.hinted').click();
  }
  await expect(page.locator('#result-text')).toHaveText('Field cleared!');
  await expect(page.locator('#record')).toHaveText('1 of 1 game won');
});

test('Mines: a number without enough flags says so, and a wrong flag is pointed out', async ({ page }) => {
  await setup(page, { 'bgs-mines-level': 'easy' });
  await page.goto('/play/mines');
  await page.locator('.mn').nth(40).click();
  const n1 = page.locator('.mn.open.n1').first();
  await n1.click();
  await expect(status(page)).toHaveText('Flag 1 more mine around that 1 first');
  const g = await saved(page, 'bgs-mines-game');
  const safe = [...Array(81).keys()].find((i) => !g.mines.includes(i) && !g.open.includes(i));
  await page.locator('.mn').nth(safe).click({ button: 'right' });
  await page.click('#hint');
  await expect(status(page)).toHaveText('Hint: the marked flag is wrong. There’s no mine there.');
  await expect(page.locator('.mn').nth(safe)).toHaveClass(/hinted/);
});

test('Mines: Hard on a phone zooms, and a saved game survives turning the phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, { 'bgs-mines-level': 'hard' });
  await page.goto('/play/mines');
  await page.locator('.mn').nth(200).click();
  const open = (await saved(page, 'bgs-mines-game')).open.length;
  await page.click('#zoom');
  expect((await page.locator('.mn').first().boundingBox()).width).toBeGreaterThan(32);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.reload();
  await expect(page.locator('.mn.open')).toHaveCount(open);
  // laid out wide when there's room, upright when there isn't: the same field either way
  await page.click('#new-game'); await card(page, 1);
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.addStyleTag({ content: '.board-col, .mines-fit { width: 1000px !important; max-width: none !important; }' });
  await page.evaluate(() => dispatchEvent(new Event('resize')));
  await expect(page.locator('.mines.wide')).toHaveCount(1);
  await page.locator('.mn').nth(245).click();
  const numbers = async () => { const a = await page.locator('.mn.open').allTextContents(); return a.sort().join(''); };
  const wide = await numbers();
  await page.reload();
  await expect(page.locator('.mines.wide')).toHaveCount(0);
  expect(await numbers()).toBe(wide);
});

test('Mines: a challenge gives the same field, no-guess or classic, and old links still work', async ({ page }) => {
  for (const o of ['easy+', 'easy']) {
    const fields = [];
    for (let k = 0; k < 2; k++) {
      await page.goto('/play/mines');
      await page.evaluate(() => localStorage.clear());
      await page.goto('/play/mines' + link({ g: 'mines', s: 4242, o, t: 60000, st: 40 }));
      await expect(page.locator('[data-fair="on"]')).toHaveAttribute('aria-pressed', String(o.includes('+')));
      await page.locator('.mn').nth(40).click();
      fields.push((await saved(page, 'bgs-mines-game')).mines.join());
    }
    expect(fields[0]).toBe(fields[1]);
  }
});

// ---------- Slide & Merge ----------
const near = [[1024, 1024, 0, 0], [2, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
const board = (page) => page.locator('#merge-board').getAttribute('aria-label');
const slides = async (page) => { const a = await board(page); for (const k of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) await page.keyboard.press(k); return a !== await board(page); };

test('Slide & Merge: after 2048 the board still moves: refresh, close the window, or undo', async ({ page }) => {
  await setup(page, { 'bgs-merge-game': { grid: near, score: 100, won: false, keepGoing: false } });
  await page.goto('/play/slide-merge');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#result-text')).toHaveText('You made 2048!');
  const held = await board(page);
  await page.keyboard.press('ArrowRight');   // a held key doesn't skip the win screen
  expect(await board(page)).toBe(held);
  await page.reload();
  expect(await slides(page)).toBe(true);
  await page.evaluate((g) => localStorage.setItem('bgs-merge-game', JSON.stringify({ grid: g, score: 100, won: false })), near);
  await page.reload();
  await page.keyboard.press('ArrowLeft');
  await page.click('.result-peek');
  await page.click('#undo');
  await expect(page.locator('#result')).toBeHidden();
  expect(await slides(page)).toBe(true);
});

test('Slide & Merge: Keep going with no moves left ends the game, and Undo takes back the last move', async ({ page }) => {
  await page.addInitScript(() => { Math.random = () => 0.3; });   // the new tile is always a 2
  await setup(page, { 'bgs-merge-game': { grid: [[8, 4, 16, 4], [4, 2, 4, 32], [8, 4, 2, 4], [4, 2, 1024, 1024]], score: 500, won: false } });
  await page.goto('/play/slide-merge');
  await page.keyboard.press('ArrowLeft');
  await page.click('#again');
  await expect(page.locator('#result-text')).toHaveText('No moves left');
  await page.click('.result-peek');
  await page.click('#undo');
  await expect(status(page)).toHaveText('Your last move was taken back');
  expect(await board(page)).toContain('1024, 1024');
  await page.keyboard.press('ArrowRight');
  expect(await board(page)).toContain('2048');
});

// ---------- Sliding Tiles ----------
test('Sliding Tiles: a challenge survives a refresh', async ({ page }) => {
  await setup(page, {});
  await page.goto('/play/sliding-tiles' + link({ g: 'sliding-tiles', s: 12345, o: 'easy', t: 60000, m: 50 }));
  await page.locator('.st-tile.can').first().click();
  const n = await page.locator('#moves').textContent();
  await page.reload();
  await expect(page.locator('#moves')).toHaveText(n);
});
test('Sliding Tiles: a new fewest-moves record shows at once', async ({ page }) => {
  await setup(page, { 'bgs-slide-level': 'easy', 'bgs-slide-game': { level: 'easy', tiles: [1, 2, 3, 4, 5, 6, 7, 0, 8], moves: 41, elapsed: 30000, seed: 5 }, 'bgs-slide-moves': { easy: 90 }, 'bgs-slide-stats-best': { easy: 1000 } });
  await page.goto('/play/sliding-tiles');
  await expect(status(page)).toContainText('where you left it');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#result-sub')).toContainText('Your fewest moves yet!');
  await expect(page.locator('#record')).toContainText('42 moves');
});

// ---------- Picture Logic ----------
test('Picture Logic: Check marks mistakes, Hint explains, the finished picture is named and counted', async ({ page }) => {
  await setup(page, { 'bgs-pic-level': 'easy' });
  await page.goto('/play/picture-logic');
  await page.click('#hint');
  await expect(status(page)).toHaveText(/^Hint: the clue for (row|column) \d proves the marked square is (filled|empty)\.$/);
  const { P, state } = await saved(page, 'bgs-pic-game');
  const flat = P.pic.flat(), cells = page.locator('.pic-cell');
  await page.click('#check');
  await expect(status(page)).toHaveText('No mistakes so far');
  const empty = flat.findIndex((v, i) => !v && !state[i]);
  await cells.nth(empty).click();
  await page.click('#check');
  await expect(page.locator('.pic-cell.wrong')).toHaveCount(1);
  await page.reload();
  await page.click('#undo');   // undo steps are saved too
  await expect(cells.nth(empty)).not.toHaveClass(/\bon\b/);
  for (let i = 0; i < flat.length; i++) if (flat[i] && !/\bon\b/.test(await cells.nth(i).getAttribute('class'))) await cells.nth(i).click();
  await expect(page.locator('#result-text')).toContainText(P.name + '!');
  await expect(page.locator('#result-sub')).toContainText('Pictures found at this size: 1 of 23.');
  await page.click('.result-peek');
  await page.click('[data-kind="random"]');
  await expect(status(page)).toHaveText('Fill in the pattern');
});

// ---------- Translations ----------
test('translated Sudoku and Mines pages: hints and buttons are in the page’s language', async ({ page }) => {
  await setup(page, { 'bgs-sdk-level': 'expert' });
  for (const [u, first] of [['/de/spielen/sudoku', /^Tipp: /], ['/es/jugar/sudoku', /^Pista: /], ['/fr/jouer/sudoku', /^Indice : /], ['/pt/jogar/sudoku', /^Dica: /]]) {
    await page.goto(u);
    while (await page.locator('#result').isHidden()) {
      await page.click('#hint');
      await expect(status(page)).not.toHaveText(/Hint|only|Key step|goes/);
    }
    await expect(page.locator('#result-sub')).not.toHaveText(/Best times|Solved/);
  }
  for (const [u, first] of [['/de/spielen/minesweeper', /^Tipp: /], ['/es/jugar/buscaminas', /^Pista: /], ['/fr/jouer/demineur', /^Indice : /], ['/pt/jogar/campo-minado', /^Dica: /], ['/ru/igry/saper', /^Подсказка: /]]) {
    await page.goto(u);
    await page.locator('.mn').nth(136).click();
    await page.click('#hint');
    await expect(status(page)).toHaveText(first);
    await expect(status(page)).not.toHaveText(/[Hh]int:|marked|highlighted|mines around/);
  }
});
