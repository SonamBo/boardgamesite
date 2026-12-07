// Shared helpers for the card-game tests. The page's timers run on a fake clock, so the computer
// players' pauses (0.5–0.9 s each) pass instantly and a whole game takes a few seconds.
import { expect } from '@playwright/test';

export async function open(page, slug, { fakeClock = true } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (fakeClock) await page.clock.install();
  await page.goto('/play/' + slug);
  // games that look for a winnable deal first mark the table data-dealt="0" until it's there
  await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
  await expect(page.locator('#area .pc').first()).toBeAttached();
  return errors;
}

// let `ms` of game time pass
export const tick = (page, ms = 400) => page.clock.runFor(ms);

// run `step` (a function evaluated in the page) until it returns 'done', advancing the clock between calls
export async function drive(page, step, { maxSteps = 3000, ms = 300, arg } = {}) {
  for (let i = 0; i < maxSteps; i++) {
    const r = await page.evaluate(step, arg);
    if (r === 'done') return i;
    await tick(page, ms);
  }
  throw new Error('game did not finish within ' + maxSteps + ' steps');
}

// visible face-up cards inside the table, by their screen-reader names
export const faceCards = (page) => page.evaluate(() =>
  [...document.querySelectorAll('#area .pc.face')].filter((c) => c.getBoundingClientRect().width > 0).map((c) => c.getAttribute('aria-label')).sort());
