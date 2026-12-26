// The Five Dice course, and Sudoku's lessons for Hard and Expert, played through on the page.
import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import * as D5 from '../../public/assets/js/dice5-engine.js';

const load = (game) => JSON.parse(readFileSync(new URL(`../../src/courses/${game}.json`, import.meta.url), 'utf8'));
const fiveDice = load('five-dice'), sudoku = load('sudoku');
test.use({ viewport: { width: 390, height: 844 } });
test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-anim', '"off"'); });
});
test.afterEach(async ({ page }) => { expect(page.errors).toEqual([]); });

const cell = (page, name) => page.locator('.sdk-lesson .sdk-cell').and(page.getByRole('button', { name: new RegExp(`^Row ${name[1]}, column ${name[3]}\\b`) }));
for (const [game, course] of [['five-dice', fiveDice], ['sudoku', { units: sudoku.units.filter((u) => u.id === 'hard-and-expert') }]]) {
  for (const lesson of course.units.flatMap((u) => u.lessons)) {
    test(`${game}: ${lesson.title}`, async ({ page }) => {
      await page.goto(`/learn/${game}/${lesson.slug}`);
      for (const s of lesson.steps) {
        const at = (t) => (game === 'sudoku' ? cell(page, t) : page.locator(`.dice-lesson [data-at="${t}"]`));
        if (s.accept) {
          const [where, v] = s.accept[0].split('=');
          await at(where).click();
          await page.getByRole('button', { name: 'Enter ' + v }).click();
        }
        if (s.type === 'tap') for (const t of s.targets) await at(t).click();
        if (s.type === 'choice') await page.getByRole('button', { name: s.options[s.answer], exact: true }).click();
        // nothing is wider than the phone
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
        await page.locator('.lp-next:enabled').click();
      }
      await expect(page.locator('.lp-done-title')).toBeVisible();
      await expect.poll(() => page.evaluate((g) => localStorage.getItem('bgs-learn-' + g) || '', game)).toContain(lesson.slug);
    });
  }
}

test('Five Dice lessons: what they say a box scores is what the game scores', () => {
  const name = (id) => D5.CATS.find((c) => c.id === id).name;
  for (const l of fiveDice.units.flatMap((u) => u.lessons)) for (const s of l.steps) {
    if (s.type !== 'tap' || !s.position.card) continue;
    const { dice, card } = s.position;
    const v = D5.scoreFor(s.targets[0], dice, card);
    expect(card[s.targets[0]], l.slug + ': ' + name(s.targets[0]) + ' must be open').toBeUndefined();
    const said = s.text.match(/scores (\d+)/) || s.done.match(/: always (\d+)|: (\d+)\.$|, (\d+)\.$/);
    if (said) expect(Number(said.slice(1).find(Boolean)), l.slug).toBe(v);
  }
});

test('Sudoku notes: the crossed-out ones show as crossed out', async ({ page }) => {
  await page.goto('/learn/sudoku/sudoku-x-wing');
  await page.locator('.lp-next:enabled').click();
  await expect(cell(page, 'r8c3').locator('.notes .out')).toHaveText('2');
  await expect(cell(page, 'r4c3').locator('.notes .eye')).toHaveText('2');
});

test('the guides and the Learn page lead to the new lessons', async ({ page }) => {
  await page.goto('/learn');
  await expect(page.locator('[data-path-card="five-dice"]')).toContainText('9 lessons');
  await expect(page.locator('[data-path-card="sudoku"]')).toContainText('15 lessons');
  await page.goto('/learn/five-dice');
  await page.locator('[data-path-cta]').click();
  await expect(page).toHaveURL(/\/learn\/five-dice\/(path|five-dice-how-a-turn-works)/);
  await page.goto('/dashboard');
  await expect(page.locator('body')).toContainText('Five Dice');
});

test('every course is on every list: progress, account, icons, welcome and dashboard', () => {
  const games = readdirSync(new URL('../../src/courses/', import.meta.url)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  for (const file of ['learn-progress', 'accounts', 'learn-icons', 'welcome', 'dashboard']) {
    const src = readFileSync(new URL(`../../public/assets/js/${file}.js`, import.meta.url), 'utf8');
    for (const g of games) expect(new RegExp(`(^|[^a-z-])${g}([^a-z-]|$)`, 'm').test(src), `${g} in ${file}.js`).toBe(true);
  }
});
