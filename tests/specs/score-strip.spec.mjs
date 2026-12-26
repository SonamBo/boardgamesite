// The score strip in full screen, Mancala standing up on a phone, and controls that must not cover the board.
import { test, expect } from '@playwright/test';

const open = async (page, slug, extra = {}) => {
  await page.addInitScript((x) => {
    Element.prototype.requestFullscreen = undefined;   // the page itself fills the window: a real full-screen window can't be resized
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('bgs-consent', '"no"');
    localStorage.setItem('bgs-anim', '"fast"');
    for (const [k, v] of Object.entries(x)) localStorage.setItem(k, JSON.stringify(v));
  }, extra);
  await page.goto('/play/' + slug);
  await page.waitForTimeout(250);
};
const maximise = async (page) => { await page.click('#max-btn'); await expect(page.locator('body')).toHaveClass(/maxed/); await page.waitForTimeout(500); };
const strip = (page) => page.locator('.score-strip');

// what each game's strip has to say
const SAYS = {
  'word-grid': ['Time', 'Score', 'Words'], 'letter-tiles': ['You', 'Computer', 'Bag'], 'dots-and-boxes': ['You', 'Computer'], go: ['You', 'Computer'],
  'nine-mens-morris': ['You', 'Computer'], checkers: ['You', 'Computer'], 'russian-checkers': ['You', 'Computer'], 'brazilian-checkers': ['You', 'Computer'], backgammon: ['You', 'Computer'],
  'dice-poker': ['You', 'Computer'], 'ship-captain-crew': ['You', 'Computer'], 'gin-rummy': ['You', 'Computer'], spades: ['You + N', 'W + E'],
  'tile-match': ['Tiles', 'Pairs', 'Time'], 'peg-solitaire': ['Pegs', 'Time'], 'light-switch': ['Moves', 'Fewest', 'Time'], 'tower-of-hanoi': ['Moves', 'Fewest', 'Time'], 'box-pusher': ['Level', 'Moves', 'Pushes'],
  'word-search': ['Words', 'Time'], cryptogram: ['Letters', 'Hints', 'Time'], 'word-ladder': ['Steps', 'Shortest'], unscramble: ['Word', 'Score'], 'letter-hive': ['Starter'],
  sudoku: ['Time'], 'slide-merge': ['Score', 'Best'], 'sliding-tiles': ['Moves', 'Time'], 'picture-logic': ['Time'],
};
for (const [name, width, height] of [['phone', 390, 676], ['small phone', 360, 640], ['phone held sideways', 844, 390], ['computer', 1280, 720]]) {
  test(`the strip shows the score, whole and clear of everything else (${name})`, async ({ page }) => {
    test.setTimeout(240000);
    await page.setViewportSize({ width, height });
    const bad = [];
    for (const [slug, words] of Object.entries(SAYS)) {
      await open(page, slug);
      if (await strip(page).isVisible()) bad.push(slug + ': shows outside full screen');
      await maximise(page);
      if (!(await strip(page).isVisible())) { bad.push(slug + ': no strip'); continue; }
      const r = await strip(page).evaluate((s) => {
        const q = s.getBoundingClientRect(), hit = [];
        for (const e of document.querySelectorAll('[data-max-root] .status, [data-max-root] button, [data-max-root] .board-fit > *, [data-max-root] .pc, .max-fab')) {
          const z = e.getBoundingClientRect(), v = getComputedStyle(e);
          if (z.width < 3 || (!e.offsetParent && v.position !== 'fixed') || v.visibility === 'hidden') continue;
          if (z.left < q.right - 2 && z.right > q.left + 2 && z.top < q.bottom - 2 && z.bottom > q.top + 2) hit.push(e.id || e.className);
        }
        return { text: s.textContent, inside: q.left >= 0 && q.right <= innerWidth && q.bottom <= innerHeight, cut: [...s.querySelectorAll('em')].some((e) => e.scrollWidth > e.clientWidth + 1), hit: [...new Set(hit)].slice(0, 3) };
      });
      for (const w of words) if (!r.text.includes(w)) bad.push(`${slug}: "${r.text}" lacks ${w}`);
      if (!r.inside) bad.push(slug + ': outside the screen');
      if (r.cut) bad.push(slug + ': a word is cut short');
      if (r.hit.length) bad.push(`${slug}: over ${r.hit.join(', ')}`);
    }
    expect(bad).toEqual([]);
  });
}

test('games that show it on the board have no strip', async ({ page }) => {
  for (const slug of ['mancala', 'reversi', 'pig', 'hot-dice', 'five-dice', 'chess', 'hex', 'five-in-a-row', 'solitaire']) {
    await open(page, slug);
    await maximise(page);
    await expect(strip(page), slug).toBeHidden();
  }
});

test('the strip follows the game: whose turn it is, and the moves', async ({ page }) => {
  await open(page, 'go');
  await maximise(page);
  await expect(strip(page).locator('.on')).toContainText('You');
  await open(page, 'tower-of-hanoi');
  await maximise(page);
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await expect(strip(page)).toContainText('Moves 1');
});

test('Mancala stands up in full screen on a phone, and only there', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 676 });
  await open(page, 'mancala');
  const look = () => page.evaluate(() => {
    const r = (s) => { const q = document.querySelector(s).getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2, w: q.width, h: q.height }; };
    return { board: r('.mc-board'), mine1: r('.mc-pit[data-i="0"]'), mine6: r('.mc-pit[data-i="5"]'), theirs: r('.mc-pit[data-i="12"]'), store: r('.mc-pit[data-i="6"]'), far: r('.mc-pit[data-i="13"]') };
  });
  expect((await look()).board.w).toBeGreaterThan((await look()).board.h);
  await maximise(page);
  let m = await look();
  expect(m.board.h).toBeGreaterThan(m.board.w * 3);
  expect(m.mine1.w).toBeGreaterThan(48);                       // 35 lying down
  expect(m.mine1.x).toBeLessThan(m.theirs.x);                  // yours on the left, 1 at the top
  expect(m.mine1.y).toBeLessThan(m.mine6.y);
  expect(Math.abs(m.mine1.y - m.theirs.y)).toBeLessThan(2);    // the pit across is still the one opposite
  expect(m.store.y).toBeGreaterThan(m.mine6.y);
  expect(m.far.y).toBeLessThan(m.mine1.y);
  await expect(page.locator('.mc-board')).toHaveAttribute('aria-label', /left.*bottom/);
  await expect(page.locator('.mc-who[data-s="0"]')).toHaveText('You');
  // pit 3 ends in the store: another turn
  await page.click('.mc-pit[data-i="2"]');
  await expect(page.locator('#status')).toContainText('go again', { timeout: 10000 });
  await expect(page.locator('.mc-pit[data-i="6"] b')).toHaveText('1');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(700);
  m = await look();
  expect(m.board.w).toBeGreaterThan(m.board.h * 3);
  await expect(page.locator('.mc-board')).toHaveAttribute('aria-label', /bottom.*right/);
});

test('the letter rack and the keyboards do not cover the board in full screen', async ({ page }) => {
  for (const [width, height] of [[390, 676], [360, 640]]) {
    await page.setViewportSize({ width, height });
    for (const [slug, dock, above] of [['letter-tiles', '.lt-dock', '.lt-board'], ['hangman', '.hg-keys', '.hg-word, #hg-word, .hg-draw'], ['cryptogram', '#cg-keys', '.cg-text']]) {
      await open(page, slug);
      await maximise(page);
      const gap = await page.evaluate(([d, a]) => document.querySelector(d).getBoundingClientRect().top - Math.max(...[...document.querySelectorAll(a)].map((e) => e.getBoundingClientRect().bottom)), [dock, above]);
      expect(gap, `${slug} at ${width}×${height}`).toBeGreaterThanOrEqual(-10);   // the rack's own padding overlaps by 8
    }
  }
});
