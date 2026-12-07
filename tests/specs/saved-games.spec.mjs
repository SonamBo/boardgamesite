// Phase 4a: the four games against the computer keep a game in progress across a reload, and starting a new
// game in the middle asks first and counts the abandoned game as a loss.
import { test, expect } from '@playwright/test';
import { open, tick } from './helpers.mjs';

const GAMES = {
  spades: { key: 'bgs-spades-game', score: 'bgs-spades-score', async act(page) {
    for (let i = 0; i < 40 && !(await page.locator('#bid-box').isVisible()); i++) await tick(page, 400);
    await page.click('#bid-btn');
    await tick(page, 300);
  } },
  hearts: { key: 'bgs-hearts-game', score: 'bgs-hearts-score', async act(page) {
    const cards = page.locator('#area .pc[tabindex="0"]');
    for (let k = 0; k < 3; k++) await cards.nth(k * 2).click();
    await page.click('#pass-btn');
    await tick(page, 300);
  } },
  'gin-rummy': { key: 'bgs-gin-game', score: 'bgs-gin-score', async act(page) {
    for (let i = 0; i < 40 && !(await page.locator('#area .stock.drop').count()); i++) await tick(page, 400);
    await page.locator('#area .stock').click({ force: true });   // the deck's cards sit on top of its slot
    await tick(page, 300);
  } },
  'crazy-eights': { key: 'bgs-eights-game', score: 'bgs-eights-score', async act(page) {
    for (let i = 0; i < 40 && !(await page.locator('#area .pc[tabindex="0"]').count()); i++) await tick(page, 400);
    const playable = page.locator('#area .pc[tabindex="0"]:not(.dim)');
    if (await playable.count()) await playable.first().click(); else await page.locator('#area .stock').click({ force: true });
    if (await page.locator('#suit-pick').isVisible()) await page.click('#suit-pick [data-suit="1"]');
    await tick(page, 300);
  } }
};

for (const [slug, g] of Object.entries(GAMES)) {
  test(`${slug}: a game in progress survives a reload`, async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('bgs-consent', JSON.stringify('no')); localStorage.setItem('bgs-eights-level', '"easy"'); localStorage.setItem('bgs-eights-start', '"you"'); });
    const errors = await open(page, slug);
    await g.act(page);
    const before = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), g.key);
    expect(before, 'saved game').toBeTruthy();
    expect(before.acted).toBe(true);
    await page.reload();
    await expect(page.locator('#area .pc').first()).toBeAttached();
    const after = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), g.key);
    // the same hand after the reload: the saved game was picked up, not a new deal
    expect(after.hands[0].slice().sort()).toEqual(before.hands[0].slice().sort());
    expect(errors).toEqual([]);
  });

  test(`${slug}: New game mid-game asks first and counts a loss`, async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('bgs-consent', JSON.stringify('no')); localStorage.setItem('bgs-eights-level', '"easy"'); localStorage.setItem('bgs-eights-start', '"you"'); });
    await open(page, slug);
    await g.act(page);
    const losses = async () => (await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), g.score)).l || 0;
    const l0 = await losses();
    await page.click('#new-game');
    const dialog = page.locator('.resume-card[role="dialog"]');
    await expect(dialog).toContainText('It will count as a loss.');
    await dialog.locator('[data-r="0"]').click();   // Cancel keeps the game
    expect(await losses()).toBe(l0);
    await page.click('#new-game');
    await dialog.locator('[data-r="1"]').click();
    expect(await losses()).toBe(l0 + 1);
    expect((await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), g.key)).acted).toBe(false);
  });
}
