// Sliding Tiles lessons are played on the page: guided slides, free play with Hint and Start over, and slide limits.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { RULES } from '../../public/assets/js/lesson-rules.js';

const course = JSON.parse(readFileSync(new URL('../../src/courses/sliding-tiles.json', import.meta.url), 'utf8'));
const tile = (page, name) => page.locator(`.tiles-lesson [data-at="${name}"]`);
test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-anim', '"off"'); });
});
test.afterEach(async ({ page }) => { expect(page.errors).toEqual([]); });

for (const lesson of course.units.flatMap((u) => u.lessons)) {
  test('lesson: ' + lesson.title + ' can be finished', async ({ page }) => {
    await page.goto('/learn/sliding-tiles/' + lesson.slug);
    for (const s of lesson.steps) {
      if (s.accept) await tile(page, s.accept[0]).click();
      if (s.free) for (const name of RULES.tiles.solve(RULES.tiles.load(s.position))) await tile(page, name).click();
      if (s.type === 'tap') for (const t of s.targets) await tile(page, t).click();
      if (s.type === 'choice') await page.getByRole('button', { name: s.options[s.answer], exact: true }).click();
      await page.locator('.lp-next:enabled').click();
    }
    await expect(page.locator('.lp-done-title')).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('bgs-learn-sliding-tiles') || '')).toContain(lesson.slug);
  });
}

const skipTo = async (page, slug, steps) => {
  await page.goto('/learn/sliding-tiles/' + slug);
  for (let k = 0; k < steps; k++) await page.locator('.lp-next:enabled').click();
};

test('Hint alone leads to the goal, and Start over puts the board back', async ({ page }) => {
  await skipTo(page, 'sliding-tiles-finish', 1);
  await expect(page.locator('.lp-hint')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.locator('.lp-retry').click();
  await expect(tile(page, 'gap')).toHaveAttribute('aria-label', /row 4, column 4/);
  for (let k = 0; k < 4; k++) {
    await page.locator('.lp-hint').click();
    await page.locator('.tiles-lesson [data-mark="hint"]').click();
  }
  await expect(page.locator('.lp-next')).toBeEnabled();
  await expect(page.locator('.lp-hint')).toBeHidden();
});

test('running out of slides puts the board back to try again', async ({ page }) => {
  await skipTo(page, 'sliding-tiles-move-the-gap', 1);
  await tile(page, 't2').click();   // two slides at once
  await expect(page.locator('.lp-feedback')).toHaveText('2 of 5 slides used.');
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowDown']) await page.keyboard.press(k);
  await expect(page.locator('.lp-feedback')).toContainText('isn’t in the corner yet');
  await expect(tile(page, 't1')).toHaveAttribute('aria-label', /row 1, column 2, can slide/);
  for (const k of ['ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft']) await page.keyboard.press(k);
  await expect(page.locator('.lp-next')).toBeEnabled();
});

test('the Sliding Tiles page leads to its lessons', async ({ page }) => {
  await page.goto('/play/sliding-tiles');
  await page.getByRole('link', { name: 'Start the lessons' }).click();
  await expect(page).toHaveURL(/\/learn\/sliding-tiles\/path/);
});

test('the jump test over the first two units works', async ({ page }) => {
  await page.goto('/learn/sliding-tiles/path');
  await page.getByText(/jump here/i).first().click();
  const start = page.getByRole('button', { name: /start|jump/i }).last();
  if (await start.isVisible()) await start.click();
  await expect(page.locator('.tiles-lesson .st-tile').first()).toBeVisible();
});
