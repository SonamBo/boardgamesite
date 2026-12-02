// Phase 4b/4c: fixes from the Solitaire, FreeCell, Spider, TriPeaks, Pyramid and Golf audits.
import { test, expect } from '@playwright/test';
import { open } from './helpers.mjs';

test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.setItem('bgs-consent', JSON.stringify('no'))); });

for (const slug of ['solitaire', 'spider', 'tripeaks', 'hearts']) {
  test(`${slug}: a face-down card doesn't give away its suit or id`, async ({ page }) => {
    await open(page, slug, { fakeClock: false });
    const leaks = await page.evaluate(() => [...document.querySelectorAll('#area .pc.back')]
      .filter((el) => el.classList.contains('red') || el.classList.contains('court') || el.dataset.id != null || el.dataset.c != null || el.querySelector('.ix')).length);
    expect(await page.locator('#area .pc.back').count()).toBeGreaterThan(0);
    expect(leaks).toBe(0);
  });
}

test('spider: with one suit, every card is read out as a spade', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bgs-spider-level', JSON.stringify('easy')));
  await open(page, 'spider', { fakeClock: false });
  const names = await page.evaluate(() => [...document.querySelectorAll('#area .pc.face')].map((el) => el.getAttribute('aria-label')));
  expect(names.length).toBe(10);
  for (const n of names) expect(n).toMatch(/of spades$/);
});

test('solitaire: Undo takes a move off the count', async ({ page }) => {
  await open(page, 'solitaire', { fakeClock: false });
  await page.getByRole('button', { name: 'Draw from the deck', exact: true }).focus();   // the deck's cards sit on top of it
  await page.keyboard.press('Enter');
  await expect(page.locator('#moves')).toHaveText('1');
  await page.click('#undo');
  await expect(page.locator('#moves')).toHaveText('0');
});

test('tripeaks: Undo survives a reload, and a deck draw clears it', async ({ page }) => {
  await open(page, 'tripeaks', { fakeClock: false });
  // play free cards until one fits, drawing when nothing does
  for (let i = 0; i < 30; i++) {
    const played = await page.evaluate(() => {
      const before = document.getElementById('stock-left').textContent;
      for (const el of document.querySelectorAll('#area .pc[tabindex="0"]')) { el.click(); if (!document.getElementById('undo').disabled) return true; }
      return before === '0' ? 'stuck' : false;
    });
    if (played === true) break;
    if (played === 'stuck') test.skip(true, 'no playable card in this deal');
    await page.locator('#area .stock').click({ force: true });
  }
  await expect(page.locator('#undo')).toBeEnabled();
  await page.reload();
  await expect(page.locator('#area .pc').first()).toBeAttached();
  await expect(page.locator('#undo')).toBeEnabled();
  await page.locator('#area .stock').click({ force: true });
  await expect(page.locator('#undo')).toBeDisabled();
});

test('golf: the record leads with the score, not games cleared', async ({ page }) => {
  await open(page, 'golf', { fakeClock: false });
  await expect(page.locator('#record')).toHaveText('0 rounds played');
});
