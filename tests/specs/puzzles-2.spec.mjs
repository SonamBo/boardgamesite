// Box Pusher, Peg Solitaire, Light Switch, Tower of Hanoi and Tile Match: hints, undo, saved games, and asking
// before a game is lost.
import { test, expect } from '@playwright/test';
import { LEVELS } from '../../public/assets/js/box-levels.js';
import * as Box from '../../public/assets/js/box-engine.js';
import * as Peg from '../../public/assets/js/peg-engine.js';

const open = async (page, game, saved = {}) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript((s) => {
    if (sessionStorage.seeded) return;
    sessionStorage.seeded = 1;
    localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-anim', '"off"');
    for (const k in s) localStorage.setItem(k, JSON.stringify(s[k]));
  }, saved);
  await page.goto('/play/' + game);
};
test.afterEach(async ({ page }) => { expect(page.errors || []).toEqual([]); });
const card = (page) => page.locator('.resume-card');
const answer = (page, yes) => page.click('.resume-card [data-r="' + (yes ? 1 : 0) + '"]');

// ---------- Solvers ----------
test('every Box Pusher level can be solved in the pushes it says, and level names never repeat', () => {
  expect(LEVELS).toHaveLength(35);
  expect(new Set(LEVELS.map((l) => l.id)).size).toBe(35);
  for (const l of LEVELS) expect(Box.solve(Box.parse(l.map))?.length, l.id).toBe(l.pushes);
});
test('the Peg Solitaire solver finds real solutions, and knows a lost board', () => {
  let p = Array.from({ length: 49 }, (_, i) => Peg.ON(Math.floor(i / 7), i % 7) && i !== Peg.CENTRE);
  const way = Peg.solve(p, 20000);
  expect(way).toHaveLength(31);
  for (const j of way) { expect(p[j.from] && p[j.over] && !p[j.to]).toBe(true); p[j.from] = p[j.over] = false; p[j.to] = true; }
  expect(p.filter(Boolean)).toHaveLength(1);
  p = Array(49).fill(false); p[2] = p[46] = true;
  expect(Peg.solve(p)).toBeNull();
});

// ---------- Box Pusher ----------
test('Box Pusher: hints solve a level, and the result counts them', async ({ page }) => {
  await open(page, 'box-pusher');
  const at = (s) => page.locator(s).evaluate((e) => [Number(e.style.getPropertyValue('--x')), Number(e.style.getPropertyValue('--y'))]);
  const L = Box.parse(LEVELS[0].map);
  for (let k = 0; k < 2; k++) {
    await page.click('#hint');
    const box = page.locator('.bx-box[data-push]');
    await expect(box).toHaveCount(1);
    const dir = await box.getAttribute('data-push'), [bx, by] = await at('.bx-box[data-push]'), [px, py] = await at('.bx-player');
    for (const step of Box.walk(L, [by * L.W + bx], py * L.W + px, by * L.W + bx - Box.steps(L.W)[dir])) await page.click(`[data-dir="${step}"]`);
    await page.click(`[data-dir="${dir}"]`);
  }
  await expect(page.locator('#result-sub')).toContainText('2 hints used');
  await page.click('#again');
  await expect(page.locator('#level')).toHaveText('2 / 35');
});
test('Box Pusher: tap to walk is one undo, restart can be undone, and undo survives a reload', async ({ page }) => {
  await open(page, 'box-pusher', { 'bgs-box-progress': { solved: { 1: 12 } } });
  await expect(page.locator('#level')).toHaveText('7 / 35');   // someone who had solved the old level 1 goes on to the old level 2
  const L = Box.parse(LEVELS[6].map), bb = await page.locator('#box-board').boundingBox();
  const to = [...Array(L.W * L.H).keys()].find((i) => !L.walls.has(i) && (Box.walk(L, L.boxes, L.player, i) || []).length >= 3);
  await page.mouse.click(bb.x + (to % L.W + .5) * bb.width / L.W, bb.y + (Math.floor(to / L.W) + .5) * bb.height / L.H);
  const far = Box.walk(L, L.boxes, L.player, to).length;
  await expect(page.locator('#moves')).toHaveText(String(far));
  await page.click('#restart');
  await expect(page.locator('#moves')).toHaveText('0');
  await page.click('#undo');
  await expect(page.locator('#moves')).toHaveText(String(far));
  await page.reload();
  await expect(page.locator('#moves')).toHaveText(String(far));
  await page.click('#undo');
  await expect(page.locator('#moves')).toHaveText('0');
});
test('Box Pusher: each box keeps its own picture, and a stuck box is pointed out', async ({ page }) => {
  await open(page, 'box-pusher', { 'bgs-box-progress': { solved: { 30: 18 } } });
  await page.click('.bx-all summary');
  await page.click('#level-list [data-k="28"]');
  const jumps = await page.evaluate(() => {
    const pos = () => [...document.querySelectorAll('.bx-box')].map((b) => b.style.getPropertyValue('--x') + ',' + b.style.getPropertyValue('--y'));
    let bad = 0, a = pos(), seed = 7;
    for (let k = 0; k < 3000; k++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][(seed >> 8) % 4], bubbles: true }));
      if (k % 150 === 149) document.querySelector('#restart').click();
      const b = pos();
      if (k % 150 !== 149 && b.filter((x, i) => x !== a[i]).length > 1) bad++;
      a = b;
    }
    return bad;
  });
  expect(jumps).toBe(0);
  await page.evaluate(() => localStorage.setItem('bgs-box-progress', '{"solved":{"s1":2}}'));
  await page.click('#restart');
  await page.click('#level-list [data-k="0"]');
  if (await card(page).isVisible()) await answer(page, true);
  for (const d of ['down', 'right', 'up']) await page.click(`[data-dir="${d}"]`);   // into the top row, where there's no target
  await expect(page.locator('#status')).toContainText('stuck');
  await page.click('#hint');
  await expect(page.locator('#status')).toContainText('can’t be solved from here');
});
test('Box Pusher: changing level mid-way asks first', async ({ page }) => {
  await open(page, 'box-pusher', { 'bgs-box-progress': { solved: { s1: 2 } } });
  await page.click('[data-dir="up"]');
  await page.click('#prev');
  await answer(page, false);
  await expect(page.locator('#level')).toHaveText('2 / 35');
  await page.click('#prev');
  await answer(page, true);
  await expect(page.locator('#level')).toHaveText('1 / 35');
});
test('Box Pusher: a game saved before the starter levels were added comes back', async ({ page }) => {
  const L = Box.parse(LEVELS[7].map);
  await open(page, 'box-pusher', { 'bgs-box-game': { lv: 2, player: L.player, boxes: L.boxes, moves: 9, pushes: 3 } });
  await expect(page.locator('#level')).toHaveText('8 / 35');
  await expect(page.locator('#moves')).toHaveText('9');
});

// ---------- Peg Solitaire ----------
const pegs = (...on) => Array.from({ length: 49 }, (_, i) => on.includes(i));
test('Peg Solitaire: undo works after the last jump, from the result and after a reload', async ({ page }) => {
  await open(page, 'peg-solitaire', { 'bgs-peg-game': { pegs: pegs(17, 18, 45), elapsed: 60000 } });
  const hole = (i) => page.locator('#peg-board > *').nth(i);
  await expect(hole(17)).toHaveClass(/can/); await expect(hole(45)).not.toHaveClass(/can/);
  await hole(17).click(); await hole(19).click();
  await expect(page.locator('#result-text')).toHaveText('2 pegs left');
  await page.click('#result-undo');
  await expect(page.locator('#result')).toBeHidden();
  await expect(page.locator('#left')).toHaveText('3');
  await hole(17).click(); await hole(19).click();
  await page.reload();
  await expect(page.locator('#left')).toHaveText('2');
  await page.click('#undo');
  await expect(page.locator('#left')).toHaveText('3');
});
test('Peg Solitaire: hints lead to one peg, and a lost board says how far to go back', async ({ page }) => {
  await open(page, 'peg-solitaire');
  for (let k = 0; k < 31; k++) {
    await page.click('#hint');
    await expect(page.locator('#status')).toContainText('marked hole', { timeout: 15000 });
    await expect(page.locator('.peg-hole.target')).toHaveCount(1);
    await page.locator('.peg-hole.target').click();
  }
  await expect(page.locator('#result-text')).toContainText(/One peg/);
  await expect(page.locator('#result-sub')).toContainText('31 hints used');
  await page.click('#again');
  await expect(page.locator('#left')).toHaveText('32');
  // jump at random until no solution is left, then ask
  await page.evaluate(() => {
    for (let k = 0; k < 14; k++) {
      const can = [...document.querySelectorAll('.peg-hole.can')];
      const sel = document.querySelector('.peg-hole.sel');
      if (!sel) can[(k * 7) % can.length].click();
      document.querySelector('.peg-hole.target').click();
    }
  });
  await page.click('#hint');
  await expect(page.locator('#status')).toContainText(/Undo \d+ jumps? to get it back/, { timeout: 15000 });
  const n = Number((await page.locator('#status').textContent()).match(/Undo (\d+)/)[1]);
  for (let k = 0; k < n; k++) await page.click('#undo');
  await page.click('#hint');
  await expect(page.locator('.peg-hole.target')).toHaveCount(1, { timeout: 15000 });
});

// ---------- Light Switch ----------
test('Light Switch: a solve with hints isn’t called the fewest moves, and puzzles vary', async ({ page }) => {
  await open(page, 'light-switch', { 'bgs-lights-level': 'easy' });
  const pars = new Set();
  for (let k = 0; k < 25; k++) { pars.add(await page.locator('#par').textContent()); await page.click('#new-game'); }
  expect(pars.size).toBeGreaterThan(1);
  for (let k = 0; k < 12 && await page.locator('#result').isHidden(); k++) { await page.click('#hint'); await page.locator('.ls-light.hint').click(); }
  await expect(page.locator('#result-text')).toHaveText('Lights out!');
  await expect(page.locator('#result-sub')).toContainText('hints used');
});

// ---------- Tower of Hanoi ----------
test('Tower of Hanoi: discs can be dragged, keep their colour, and undo survives a reload', async ({ page }) => {
  await open(page, 'tower-of-hanoi', { 'bgs-hanoi-discs': 3 });
  const peg = (k) => page.locator('.hn-peg').nth(k), colour = () => page.locator('.hn-disc.d2').evaluate((e) => getComputedStyle(e).backgroundImage);
  const before = await colour();
  const drag = async (a, b) => {
    const from = await peg(a).locator('.hn-disc').last().boundingBox(), to = await peg(b).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + 30, { steps: 5 });
    await page.mouse.up();
  };
  await drag(0, 2); await drag(0, 1);
  await expect(page.locator('#moves')).toHaveText('2');
  expect(await colour()).toBe(before);
  await drag(1, 2);   // onto a smaller disc: it goes back
  await expect(page.locator('#moves')).toHaveText('2');
  await expect(peg(1).locator('.hn-disc')).toHaveCount(1);
  await page.keyboard.press('3'); await page.keyboard.press('2');
  await expect(page.locator('#moves')).toHaveText('3');
  await page.reload();
  await page.click('#undo');
  await expect(peg(2).locator('.hn-disc')).toHaveCount(1);
});
test('Tower of Hanoi: the middle peg isn’t the goal, and says so', async ({ page }) => {
  await open(page, 'tower-of-hanoi', { 'bgs-hanoi-discs': 3, 'bgs-hanoi-game': { n: 3, pegs: [[1], [3, 2], []], moves: 6, elapsed: 1000 } });
  await page.keyboard.press('1'); await page.keyboard.press('2');
  await expect(page.locator('#status')).toContainText('right-hand peg');
  await expect(page.locator('#result')).toBeHidden();
});

// ---------- Tile Match ----------
const tiles = (...on) => Array.from({ length: 72 }, (_, i) => on.includes(i));
test('Tile Match: shuffle frees two tiles stacked on each other, and undo goes back past it', async ({ page }) => {
  await open(page, 'tile-match', { 'bgs-tiles-game': { faces: Array(72).fill(1), present: tiles(9, 40), elapsed: 60000 } });
  await expect(page.locator('#status')).toContainText('No pairs left');
  await page.click('#shuffle');
  await expect(page.locator('.tm-tile.free:visible')).toHaveCount(2);
  await page.reload();
  await page.click('#undo');
  await expect(page.locator('#status')).toContainText('No pairs left');
  await page.click('#shuffle');
  await page.locator('.tm-tile.free:visible').nth(0).click(); await page.locator('.tm-tile.free:visible').nth(1).click();
  await expect(page.locator('#result-sub')).toContainText('1 shuffle used');
});
test('Tile Match: hints clear whole tables without a shuffle, and the partner stays lit', async ({ page }) => {
  await open(page, 'tile-match');
  await page.click('#hint');
  await page.locator('.tm-tile.hint').first().click();
  await expect(page.locator('.tm-tile.hint')).toHaveCount(2);
  const cleared = await page.evaluate(() => {
    const $ = (s) => document.querySelector(s);
    let n = 0;
    for (let g = 0; g < 6; g++) {
      for (let k = 0; k < 40 && $('#result').hidden && !$('#hint').disabled; k++) { $('#hint').click(); [...document.querySelectorAll('.tm-tile.hint')].forEach((t) => t.click()); }
      if (!$('#result').hidden && !/shuffle/.test($('#result-sub').textContent)) n++;
      $('#again').click();
    }
    return n;
  });
  expect(cleared).toBe(6);
});

// ---------- All: a game in progress isn't lost without asking ----------
const START = {
  'peg-solitaire': async (p) => { const h = p.locator('#peg-board > *'); await h.nth(22).click(); await h.nth(24).click(); },
  'light-switch': (p) => p.locator('.ls-light').first().click(),
  'tower-of-hanoi': async (p) => { await p.locator('.hn-peg').nth(0).click(); await p.locator('.hn-peg').nth(1).click(); },
  'tile-match': async (p) => { await p.click('#hint'); await p.evaluate(() => [...document.querySelectorAll('.tm-tile.hint')].forEach((t) => t.click())); }
};
for (const [game, start] of Object.entries(START)) {
  test(game + ': New game asks before losing a game under way', async ({ page }) => {
    await open(page, game);
    await start(page);
    const was = await page.locator('#left, #moves').first().textContent();
    await page.click('#new-game');
    await answer(page, false);
    await expect(page.locator('#left, #moves').first()).toHaveText(was);
    await page.click('#new-game');
    await answer(page, true);
    await expect(page.locator('#left, #moves').first()).not.toHaveText(was);
  });
}
test('Tower of Hanoi: changing the number of discs mid-game asks first', async ({ page }) => {
  await open(page, 'tower-of-hanoi');
  await START['tower-of-hanoi'](page);
  await page.click('#more');
  await answer(page, false);
  await expect(page.locator('#n-discs')).toHaveText('4');
});

test('records from two devices combine: the lower number wins', async ({ page }) => {
  await open(page, 'box-pusher');
  const out = await page.evaluate(async () => {
    const { mergeLowest } = await import('/assets/js/accounts.js');
    return [mergeLowest(3, 1), mergeLowest(null, 2), mergeLowest({ 1: 12, 2: 20 }, { 2: 14, s1: 2 }), mergeLowest(null, null)];
  });
  expect(out).toEqual([1, 2, { 1: 12, 2: 14, s1: 2 }, null]);
});
