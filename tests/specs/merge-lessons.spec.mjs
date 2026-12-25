// Slide & Merge lessons are played on the page, and the translated Slide & Merge, Sliding Tiles and Picture Logic
// pages show no English while you play.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const course = JSON.parse(readFileSync(new URL('../../src/courses/slide-merge.json', import.meta.url), 'utf8'));
test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-anim', '"off"'); });
});
test.afterEach(async ({ page }) => { expect(page.errors).toEqual([]); });

for (const lesson of course.units.flatMap((u) => u.lessons)) {
  test('lesson: ' + lesson.title + ' can be finished', async ({ page }) => {
    await page.goto('/learn/slide-merge/' + lesson.slug);
    for (const [k, s] of lesson.steps.entries()) {
      const next = page.getByRole('button', { name: /^(Continue|Finish.*|Next.*)$/ });
      if (s.type === 'move') {
        if (k % 2) await page.locator(`.merge-lesson [data-at="${s.accept[0]}"]`).click();
        else await page.keyboard.press('Arrow' + s.accept[0][0].toUpperCase() + s.accept[0].slice(1));
      }
      if (s.type === 'tap') for (const t of s.targets) await page.locator(`.merge-lesson [data-at="${t}"]`).click();
      if (s.type === 'choice') await page.getByRole('button', { name: s.options[s.answer], exact: true }).click();
      await next.first().click();
    }
    await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage.getItem('bgs-learn-slide-merge')))).toContain(lesson.slug);
  });
}

test('a wrong slide is taken back', async ({ page }) => {
  await page.goto('/learn/slide-merge/slide-merge-corner-strategy');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('.merge-lesson [data-at="right"]').click();
  await expect(page.locator('body')).toContainText('That moves the 64 out of its corner');
  await expect(page.locator('.merge-lesson [data-at="r4c1"]')).toHaveText('64');
});

test('the Slide & Merge page leads to its lessons', async ({ page }) => {
  await page.goto('/play/slide-merge');
  await page.getByRole('link', { name: 'Start the lessons' }).click();
  await expect(page).toHaveURL(/\/learn\/slide-merge\/path/);
});

// the list also has the page's own text, which is translated already: only lines with an English word count
const ENGLISH = /\b(the|your|you|it’s|they’re|moves?|squares?|best|found|solved|goes|keep|tiles?|time|again|game|picture|pattern|puzzles?|with|and|filled|blank|empty|wrong|best|won|played|Hint|Your|Best|Row|Column|Tile|Keep|Play|Slide|Try|Send|Close|See|Undo|New|Time|Moves)\b/;
const PAGES = {
  de: ['/de/spielen/2048', '/de/spielen/schiebepuzzle', '/de/spielen/nonogramm'],
  es: ['/es/jugar/2048', '/es/jugar/puzle-deslizante', '/es/jugar/nonogramas'],
  fr: ['/fr/jouer/2048', '/fr/jouer/taquin', '/fr/jouer/nonogramme'],
  pt: ['/pt/jogar/2048', '/pt/jogar/quebra-cabeca-deslizante', '/pt/jogar/nonograma']
};
for (const lang of Object.keys(PAGES)) {
  test(`${lang}: 2048, sliding tiles and nonograms play without English`, async ({ page }) => {
    const [merge, tiles, pic] = PAGES[lang];
    await page.addInitScript(() => {
      if (sessionStorage.x) return;
      sessionStorage.x = 1;
      localStorage.setItem('bgs-merge-game', JSON.stringify({ grid: [[1024, 1024, 0, 0], [2, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], score: 100, won: false }));
      localStorage.setItem('bgs-slide-level', '"easy"'); localStorage.setItem('bgs-pic-level', '"easy"');
      localStorage.setItem('bgs-slide-game', JSON.stringify({ level: 'easy', tiles: [1, 2, 3, 4, 5, 6, 7, 0, 8], moves: 41, elapsed: 30000, seed: 5 }));
      localStorage.setItem('bgs-slide-moves', '{"easy":90}');
    });
    const missing = async () => expect((await page.evaluate(() => [...window.BGS_I18N_MISSING])).filter((t) => ENGLISH.test(t)), page.url()).toEqual([]);
    await page.goto(merge + '?i18n-missing');
    await expect(page.locator('html')).toHaveAttribute('lang', new RegExp('^' + lang));
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#result')).toBeVisible();
    await page.click('#again');
    for (const k of ['ArrowRight', 'ArrowDown']) await page.keyboard.press(k);
    await page.click('#undo');
    await missing();
    await page.goto(tiles + '?i18n-missing');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#result-sub')).toContainText('42');
    await page.click('.result-peek');
    for (const l of ['medium', 'hard', 'easy']) await page.click(`[data-level="${l}"]`);
    await missing();
    await page.goto(pic + '?i18n-missing');
    await page.click('#check');
    await page.locator('.pic-cell').nth(0).click();
    await page.click('#check');
    while (await page.locator('#result').isHidden()) await page.click('#hint');
    await expect(page.locator('#result-text')).not.toHaveText(/It’s|They’re/);
    await page.click('.result-peek');
    await page.click('[data-kind="random"]');
    for (const l of ['medium', 'hard']) await page.click(`[data-level="${l}"]`);
    await missing();
  });
}
