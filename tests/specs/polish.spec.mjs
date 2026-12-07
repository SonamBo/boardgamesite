// Settings in the full-screen menu, Spider's deal bank, Five Dice's open-boxes view.
import { test, expect } from '@playwright/test';

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"')));

test('Solitaire: Draw and Level are in the full-screen menu', async ({ page }) => {
  await page.goto('/play/solitaire');
  await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
  await page.click('#max-btn');
  await expect(page.locator('.sol-options')).toBeHidden();
  await page.click('#max-menu-btn');
  await expect(page.locator('.sol-options [data-draw="3"]')).toBeVisible();
  await expect(page.locator('.sol-options [data-level="hard"]')).toBeVisible();
});

test('Spider: a 4-suit Hard first deal comes from the bank at once', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('bgs-spider-level', '"hard"'); localStorage.setItem('bgs-spider-deal-level', '"hard"'); });
  const t = Date.now();
  await page.goto('/play/spider');
  await expect(page.locator('#area[data-dealt="1"]')).toHaveCount(1, { timeout: 30000 });
  expect(Date.now() - t).toBeLessThan(6000);
  const seen = await page.evaluate(() => JSON.parse(localStorage.getItem('bgs-spider-bank-seen') || '{}'));
  expect(seen['4:hard']).toHaveLength(1);
});

test('Five Dice on a phone: filled boxes fold away, and can be shown again', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
  await page.goto('/play/five-dice');
  await expect(page.locator('#fd-open-only')).toBeVisible();
  await page.evaluate(() => document.querySelector('#card-body tr').classList.add('fd-filled'));
  await expect(page.locator('#card-body tr').first()).toBeHidden();
  await page.click('#fd-open-only');
  await expect(page.locator('#card-body tr').first()).toBeVisible();
  await ctx.close();
});
