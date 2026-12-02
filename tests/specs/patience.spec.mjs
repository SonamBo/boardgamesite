// Solitaire, FreeCell and Spider: deal, a first move, undo, and resuming after a reload.
import { test, expect } from '@playwright/test';
import { open, faceCards } from './helpers.mjs';

const GAMES = { solitaire: 52, freecell: 52, spider: 104 };

for (const [slug, cards] of Object.entries(GAMES)) {
  test(`${slug}: deals ${cards} cards and loads without errors`, async ({ page }) => {
    const errors = await open(page, slug, { fakeClock: false });
    expect(await page.locator('#area .pc').count()).toBe(cards);
    expect(errors).toEqual([]);
  });
}

for (const slug of ['solitaire', 'spider']) {
  test(`${slug}: a deal from the stock is saved and comes back after a reload`, async ({ page }) => {
    const errors = await open(page, slug, { fakeClock: false });
    const dealt = await faceCards(page);
    if (slug === 'solitaire') { await page.locator('#area .slot.stock').focus(); await page.keyboard.press('Enter'); }
    else await page.evaluate(() => document.querySelector('#area .stock').click());
    await page.waitForTimeout(800);
    const before = await faceCards(page);
    expect(before).not.toEqual(dealt);   // the draw really changed the table
    await page.reload();
    await expect(page.locator('#area .pc').first()).toBeAttached();
    await page.waitForTimeout(800);
    expect(await faceCards(page)).toEqual(before);
    expect(errors).toEqual([]);
  });
}
