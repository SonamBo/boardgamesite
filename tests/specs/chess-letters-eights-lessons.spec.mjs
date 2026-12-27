// Six later Chess lessons and the Letter Tiles and Crazy Eights courses, played from start to finish on the page.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { RULES } from '../../public/assets/js/lesson-rules.js';
import { letters } from '../../public/assets/js/lesson-letters.js';

const load = (g) => JSON.parse(readFileSync(new URL(`../../src/courses/${g}.json`, import.meta.url), 'utf8'));
const at = (page, name) => page.locator(`.lp-board [data-at="${name}"]`);
const lessonOf = (g, slug) => load(g).units.flatMap((u) => u.lessons).find((l) => l.slug === slug);
const next = (page) => page.locator('.lp-next:enabled').click();
const answer = (page, s) => page.getByRole('button', { name: s.options[s.answer], exact: true }).click();

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-onboarded', 'true'); localStorage.setItem('bgs-anim', '"off"'); });
  await page.setViewportSize({ width: 390, height: 844 });
});
test.afterEach(async ({ page }) => { expect(page.errors).toEqual([]); });
const done = async (page, game, slug) => {
  await expect(page.locator('.lp-done-title')).toBeVisible();
  await expect.poll(() => page.evaluate((g) => localStorage.getItem('bgs-learn-' + g) || '', game)).toContain(slug);
};

// ---------- Letter Tiles ----------
// put a play ('f6o g6x') on the board from the rack, tile by tile, and press Play
async function put(page, rack, name) {
  const left = [...rack];
  for (const t of name.split(' ')) {
    const ch = t.slice(-1), k = left.indexOf(ch);
    left[k] = '';
    await at(page, 'r' + (k + 1)).click();
    await at(page, t.slice(0, -1)).click();
  }
  await page.locator('[data-do="play"]').click();
}
for (const lesson of load('letter-tiles').units.flatMap((u) => u.lessons)) {
  test('Letter Tiles: ' + lesson.title + ' can be finished on a phone', async ({ page }) => {
    await page.goto('/learn/letter-tiles/' + lesson.slug);
    let S = null;
    for (const s of lesson.steps) {
      if (s.position) S = letters.load(s.position);
      if (s.type === 'move') {
        const x = letters.list(S).find((m) => { const f = letters.apply(S, m).f; return (!s.points || f.score >= s.points) && (!s.goal || s.goal === 'any' || f[s.goal]); });
        await put(page, S.rack, x.name);
        S = letters.apply(S, x).s;
      }
      if (s.type === 'tap') for (const t of s.targets) await at(page, t).click();
      if (s.type === 'choice') await answer(page, s);
      await next(page);
    }
    await done(page, 'letter-tiles', lesson.slug);
  });
}
test('Letter Tiles: a word that isn’t real is refused with the reason, and tiles come back', async ({ page }) => {
  await page.goto('/learn/letter-tiles/letter-tiles-short-words');
  await next(page);
  await put(page, 'ax', 'e7a f7x');   // OA, UX
  await expect(page.locator('.ltl-foot')).toContainText('isn’t in our word list');
  await expect(page.locator('.lp-next')).toBeDisabled();
  await page.locator('[data-do="back"]').click();
  await expect(page.locator('.lt-lesson button.lt-rtile')).toHaveCount(2);
  await put(page, 'ax', 'h4a h5x');   // AXE scores 20: a real word, but not enough
  await expect(page.locator('.lp-feedback')).toContainText('That scores 20.');
  await expect(page.locator('.lt-cell.filled')).toHaveCount(5);
  await put(page, 'ax', 'd7a e7x');
  await expect(page.locator('.lp-next')).toBeEnabled();
});
test('the word list is only fetched for Letter Tiles lessons', async ({ page }) => {
  const got = [];
  page.on('request', (r) => { if (/\/words\.js/.test(r.url())) got.push(r.url()); });
  await page.goto('/learn/chess/discovered-attack');
  await expect(page.locator('.lp-board [data-file="e"]').first()).toBeAttached();
  expect(got).toEqual([]);
  await page.goto('/learn/letter-tiles/letter-tiles-rules');
  await expect(page.locator('.lt-cell')).toHaveCount(121);
  expect(got.length).toBeGreaterThan(0);
});
test('the jump test works for Letter Tiles too, from its label', async ({ page }) => {
  await page.goto('/learn/letter-tiles/path');
  await page.getByText(/jump here/i).first().click();
  await expect(page.locator('.jtest .lt-board')).toBeVisible();
});

// ---------- Crazy Eights ----------
for (const lesson of load('crazy-eights').units.flatMap((u) => u.lessons)) {
  test('Crazy Eights: ' + lesson.title + ' can be finished on a phone', async ({ page }) => {
    await page.goto('/learn/crazy-eights/' + lesson.slug);
    for (const s of lesson.steps) {
      if (s.type === 'move') {
        const [card, suit] = s.accept[0].split(':');
        await at(page, card).click();
        if (suit) await page.locator(`[data-suit="${'SHDC'.indexOf(suit)}"]`).click();
      }
      if (s.type === 'choice') await answer(page, s);
      await next(page);
    }
    await done(page, 'crazy-eights', lesson.slug);
  });
}
test('Crazy Eights: a card that doesn’t fit stays, and a poor choice of suit is explained', async ({ page }) => {
  await page.goto('/learn/crazy-eights/when-to-play-an-eight');
  await at(page, 'KS').click();
  await expect(page.locator('.cl-hand .pc')).toHaveCount(5);
  await at(page, '5H').click();
  await next(page);
  await at(page, '8C').click();
  await expect(page.locator('.cel-pick')).toBeVisible();
  await page.locator('[data-suit="1"]').click();
  await expect(page.locator('.lp-feedback')).toContainText('Name the suit you have most of');
  await expect(page.locator('.cl-hand .pc')).toHaveCount(4);
});
test('the lesson rules agree with the game on what fits', () => {
  const E = RULES.eights, S = E.load({ hand: '9C 10C KH 8S', top: '9H' });
  expect(E.list(S).map((x) => x.name).sort()).toEqual(['8S:C', '8S:D', '8S:H', '8S:S', '9C', 'KH', 'draw'].sort());
  const W = E.load({ hand: '9C 10C KH 8S', top: '8H', suit: 'C' });   // after an eight: the named suit, not its own
  expect(E.list(W).map((x) => x.name)).toContain('10C');
  expect(E.list(W).map((x) => x.name)).not.toContain('KH');
});

// ---------- Chess ----------
for (const slug of ['discovered-attack', 'removing-the-defender', 'common-checkmates', 'checkmate-with-rook-and-king', 'king-and-pawn-endings', 'italian-game-opening']) {
  const lesson = lessonOf('chess', slug);
  const GOAL = { 'common-checkmates': ['g5f7', 'h6g7', 'a7h7'], 'checkmate-with-rook-and-king': ['h1h8', 'g7g8'], 'italian-game-opening': ['e1g1'] }[slug] || [];
  test('Chess: ' + lesson.title + ' can be finished on a phone', async ({ page }) => {
    await page.goto('/learn/chess/' + slug);
    const sq = (n) => page.locator(`.lp-board [data-file="${n[0]}"][data-rank="${n[1]}"]`);
    const play = async (m) => { await sq(m.slice(0, 2)).click(); await sq(m.slice(2, 4)).click(); };
    const goals = GOAL.slice();
    for (const s of lesson.steps) {
      if (s.type === 'move') for (const [k, m] of (s.line || [s.accept ? s.accept[0] : goals.shift()]).entries()) if (k % 2 === 0) { if (k) await page.waitForTimeout(900); await play(m); }
      if (s.type === 'choice') await answer(page, s);
      await next(page);
    }
    await done(page, 'chess', slug);
  });
}

test('the game pages, guides, Learn, teachers page and search lead to the lessons', async ({ page }) => {
  test.setTimeout(90000);
  for (const g of ['letter-tiles', 'crazy-eights', 'chess']) {
    await page.goto('/play/' + g);
    await expect(page.getByRole('link', { name: 'Start the lessons' })).toHaveAttribute('href', `/learn/${g}/path`);
    await page.goto('/learn/' + g);
    await expect(page.locator(`a[href^="/learn/${g}/"]`).first()).toBeVisible();
  }
  await page.goto('/learn/crazy-eights/path');
  await expect(page.locator('.lpath-intro .gv-play')).toBeVisible();
  await page.goto('/teachers');
  const cells = (await page.locator('.teach-table td').allInnerTexts()).join(' ');
  for (const g of ['letter-tiles', 'crazy-eights', 'chess']) { const c = load(g); expect(cells).toContain(`${c.name} (${c.units.reduce((a, u) => a + u.lessons.length, 0)})`); }
  await page.goto('/search?q=italian game');
  await expect(page.locator('.srch-row b').first()).toHaveText('Your first opening: the Italian Game');
});
test('a full rack of seven tiles fits the smallest phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/learn/letter-tiles/letter-tiles-rules');
  await next(page);
  await expect(page.locator('.lt-lesson button.lt-rtile')).toHaveCount(7);
  const right = await page.locator('.lt-rack, .lt-board, .lt-rtile').evaluateAll((l) => Math.max(...l.map((e) => e.getBoundingClientRect().right)));
  expect(right).toBeLessThanOrEqual(320);
});
