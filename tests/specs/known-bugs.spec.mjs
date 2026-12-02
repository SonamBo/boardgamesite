// Bugs found in the audits that are not fixed yet. Each test describes the correct behaviour and is
// marked test.fail(): when a fix lands, the test starts passing, Playwright reports it, and the
// test.fail() line is removed so it guards against the bug coming back.
import { test, expect } from '@playwright/test';
import { open } from './helpers.mjs';

for (const slug of ['spades', 'gin-rummy', 'crazy-eights']) {
  test(`${slug}: a game in progress survives a reload`, async ({ page }) => {
    test.fail(true, 'Known issue, fixed in Phase 4: no saved game');
    await open(page, slug, { fakeClock: false });
    const key = await page.evaluate(() => Object.keys(localStorage).find((k) => /-game$/.test(k) && /spades|gin|eights/.test(k)));
    expect(key).toBeTruthy();
  });
}
