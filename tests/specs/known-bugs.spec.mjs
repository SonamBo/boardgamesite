// Bugs found in the audits that are not fixed yet. Each test describes the correct behaviour and is
// marked test.fail(): when a fix lands, the test starts passing, Playwright reports it, and the
// test.fail() line is removed so it guards against the bug coming back.
import { test, expect } from '@playwright/test';
import { open } from './helpers.mjs';

for (const slug of ['gin-rummy', 'crazy-eights', 'tripeaks', 'pyramid', 'golf']) {
  test(`${slug}: the deck can be reached with the keyboard`, async ({ page }) => {
    test.fail(true, 'Known issue, fixed in Phase 1: the deck is not focusable');
    await open(page, slug, { fakeClock: false });
    const stock = page.locator('#area .stock').first();
    expect(await stock.evaluate((el) => el.tabIndex)).toBeGreaterThanOrEqual(0);
    expect(await stock.getAttribute('role')).toBe('button');
  });
}

for (const slug of ['spades', 'gin-rummy', 'crazy-eights']) {
  test(`${slug}: a game in progress survives a reload`, async ({ page }) => {
    test.fail(true, 'Known issue, fixed in Phase 4: no saved game');
    await open(page, slug, { fakeClock: false });
    const key = await page.evaluate(() => Object.keys(localStorage).find((k) => /-game$/.test(k) && /spades|gin|eights/.test(k)));
    expect(key).toBeTruthy();
  });
}
