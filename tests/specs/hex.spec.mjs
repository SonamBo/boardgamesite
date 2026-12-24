// Hex: the swap rule, resigning, changing the level mid-game, the hint and the keyboard.
import { test, expect } from '@playwright/test';

const cell = (page, i) => page.locator(`#hx-board .hx[data-i="${i}"]`);
const played = (page) => page.locator('#hx-board .hx:is(.p1, .p2)');
const myTurn = (page) => expect(page.locator('#status')).toContainText('Your turn', { timeout: 15000 });
const place = async (page, i) => { await cell(page, i).dispatchEvent('click'); await myTurn(page); await page.waitForTimeout(260); };

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto('/play/hex');
  await page.click('[data-hsize="9"]');
  await myTurn(page);
});
test.afterEach(async ({ page }) => { expect(page.errors).toEqual([]); });

test('swap rule: the computer opens on a fair cell, offers the swap, and takes over a centre stone', async ({ page }) => {
  await page.click('[data-hswap="on"]');
  await page.click('[data-side="second"]');
  await expect(page.locator('#status')).toHaveText('Your turn: place a stone, or swap', { timeout: 15000 });
  await expect(cell(page, 40)).not.toHaveClass(/p1/);
  await page.click('#swap');
  await expect(played(page)).toHaveCount(2, { timeout: 15000 });
  await myTurn(page);
  await page.waitForTimeout(260);
  await page.click('#undo');   // takes back the swap: the offer is there again
  await expect(page.locator('#swap')).toBeVisible();
  await page.click('[data-side="first"]');
  await page.click('.resume-card [data-r="1"]');
  await cell(page, 40).dispatchEvent('click');
  await expect(page.locator('#status')).toHaveText('The computer swapped. Your turn', { timeout: 5000 });
});

test('resign: asks first, then counts as a loss, even while the computer thinks', async ({ page }) => {
  await expect(page.locator('#resign')).toBeDisabled();
  await cell(page, 40).dispatchEvent('click');
  await page.click('#resign');
  await page.click('.resume-card [data-r="0"]');
  await expect(page.locator('#result')).toBeHidden();
  await page.click('#resign');
  await page.click('.resume-card [data-r="1"]');
  await expect(page.locator('#result-text')).toHaveText('You resigned');
  await expect(page.locator('#record')).toContainText('1 loss');
  const n = await played(page).count();
  await page.waitForTimeout(1500);
  await expect(played(page)).toHaveCount(n);   // no late reply
});

test('changing the level mid-game asks first', async ({ page }) => {
  await place(page, 40);
  await page.click('[data-level="easy"]');
  await page.click('.resume-card [data-r="0"]');
  await expect(page.locator('[data-level="medium"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(played(page)).toHaveCount(2);
  await page.click('[data-level="easy"]');
  await page.click('.resume-card [data-r="1"]');
  await expect(page.locator('[data-level="easy"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(played(page)).toHaveCount(0);
});

test('hint on Medium, and arrow keys to move and place', async ({ page }) => {
  await cell(page, 40).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(cell(page, 50)).toHaveClass(/p1/);
  await myTurn(page);
  await expect(cell(page, 50)).toBeFocused();
  await page.waitForTimeout(260);
  await page.click('#hint');
  await expect(page.locator('#hx-board .hinted')).toHaveCount(1, { timeout: 10000 });
});

test('New game mid-game asks first', async ({ page }) => {
  await place(page, 40);
  await page.click('#new-game');
  await page.click('.resume-card [data-r="0"]');
  await expect(played(page)).toHaveCount(2);
  await page.click('#new-game');
  await page.click('.resume-card [data-r="1"]');
  await expect(played(page)).toHaveCount(0);
});
