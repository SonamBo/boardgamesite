// The computer-level switch says what each level is like, and after a run of losses (or wins) the result
// suggests another level, with a button that switches to it. Played on Tic Tac Toe: Hard never loses.
import { test, expect } from '@playwright/test';

test('the level note follows the level switch', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  await page.click('[data-opponent="cpu"]');
  await page.click('[data-level="easy"]');
  await expect(page.locator('.level-note')).toHaveText('Easy: makes beginner mistakes');
  await page.click('[data-level="hard"]');
  await expect(page.locator('.level-note')).toHaveText('Hard: plays its best');
  // 2-player mode hides the computer's level, and its note with it
  await page.click('[data-opponent="friend"]');
  await expect(page.locator('.level-note')).toBeHidden();
});

test('five losses in a row on Hard suggest Medium, and the button switches to it', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/tic-tac-toe');
  await page.click('[data-opponent="cpu"]');
  await page.click('[data-level="hard"]');
  // four losses on Hard already; the next loss makes five (a draw resets the run, so set it again and retry)
  for (let game = 0; game < 30; game++) {
    await page.evaluate(() => localStorage.setItem('bgs-ttt-run', JSON.stringify({ level: 'hard', w: 0, l: 4 })));
    for (let k = 0; k < 20 && await page.locator('#result').isHidden(); k++) {
      await page.evaluate(() => { const c = [...document.querySelectorAll('.ttt-cell')].filter((b) => !/\b[xo]\b/.test(b.className) && !b.disabled); if (c.length) c[Math.floor(Math.random() * c.length)].click(); });
      await page.waitForTimeout(700);
    }
    if (await page.locator('#level-tip').count()) break;
    await page.click('#again');
  }
  await expect(page.locator('#level-tip')).toContainText('A tough run on Hard. Medium might be more fun.');
  await page.click('#level-tip button');
  await expect(page.locator('[data-level="medium"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#result')).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bgs-ttt-by-level')).hard.l)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

// A solitaire or a puzzle has no computer opponent: the note says what the level changes about the deal or the rules
for (const [slug, notes] of Object.entries({
  solitaire: { easy: /direct way to win/, medium: /planning/, hard: /dead ends/ },
  freecell: { easy: /2 free cells/, medium: /3 free cells/, hard: /all 4 free cells/ },
  spider: { easy: /direct way to win/, medium: /some rearranging/, hard: /a lot of rearranging/ },
  tripeaks: { easy: /forgives/, medium: /plan your chains/, hard: /few ways to win/ },
  pyramid: { easy: /as often as you like/, medium: /3 times/, hard: /once/ },
  golf: { easy: /Kings and Aces connect/, classic: /nothing goes on a King/ },
  sudoku: { easy: /scan the boxes/, medium: /rows, columns/, hard: /pairs/, expert: /X-wing/ },
  mines: { easy: /10 mines/, medium: /40 mines/, hard: /99 mines/ },
  cryptogram: { easy: /3 letters/, medium: /1 letter/, hard: /no letters/ },
  'light-switch': { easy: /9 lights/, medium: /25 lights/, hard: /49 lights/ },
  'picture-logic': { easy: /small/, medium: /medium/, hard: /big/ },
  'sliding-tiles': { easy: /8 tiles/, medium: /15 tiles/, hard: /24 tiles/ },
  unscramble: { easy: /4 or 5/, medium: /5 or 6/, hard: /7 or 8/ },
  'word-search': { easy: /across or down/, medium: /diagonals/, hard: /backwards/ },
  'word-ladder': { easy: /3 or 4 steps/, medium: /4 to 6 steps/, hard: /5 to 7 steps/ }
})) {
  test(slug + ': each level says what it changes, in every language', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
    await page.goto('/play/' + slug);
    const others = await page.evaluate(() => [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => new URL(l.href).pathname));
    const english = [];
    for (const [level, note] of Object.entries(notes)) {
      await page.click('[data-level="' + level + '"]');
      await expect(page.locator('.level-note')).toHaveText(note);
      english.push(await page.locator('.level-note').textContent());
    }
    for (const path of new Set(others.filter((p) => !p.startsWith('/play/')))) {
      await page.goto(path);
      for (const level of Object.keys(notes)) {
        await page.click('[data-level="' + level + '"]');
        const said = await page.locator('.level-note').textContent();
        expect(said, path).toBeTruthy();
        expect(english, path).not.toContain(said);
      }
    }
  });
}
