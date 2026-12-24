// Five in a Row: questions before a game is lost, resigning, resuming, the hint, the keyboard and tap to confirm.
import { test, expect } from '@playwright/test';

const cell = (page, i) => page.locator('#gm-board .gm').nth(i);
const played = (page) => page.locator('#gm-board .gm:is(.p1, .p2)');
const card = (page, r) => page.click(`.resume-card [data-r="${r}"]`);
const place = async (page, i) => {
  await cell(page, i).click();
  await expect(page.locator('#status')).toContainText('Your turn', { timeout: 15000 });
  await page.waitForTimeout(260);
};

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto('/play/five-in-a-row');
});
test.afterEach(async ({ page }) => { expect(page.errors).toEqual([]); });

for (const [name, button] of [['New game', '#new-game'], ['changing the level', '[data-level="hard"]']]) {
  test(`${name} mid-game asks first`, async ({ page }) => {
    await place(page, 112);
    await page.click(button);
    await card(page, 0);
    await expect(played(page)).toHaveCount(2);
    await expect(page.locator('[data-level="medium"]')).toHaveAttribute('aria-pressed', 'true');
    await page.click(button);
    await card(page, 1);
    await expect(played(page)).toHaveCount(0);
  });
}

test('resign counts as a loss, even while the computer thinks', async ({ page }) => {
  await page.click('[data-level="hard"]');
  await expect(page.locator('#resign')).toBeDisabled();
  await place(page, 112);
  await place(page, 14);   // a corner: the computer never replies there, so it's always free
  await cell(page, 0).click();
  await page.click('#resign');
  await card(page, 1);
  await expect(page.locator('#result-text')).toHaveText('You resigned');
  await expect(page.locator('#record')).toContainText('1 loss');
  const n = await played(page).count();
  await page.waitForTimeout(1500);
  await expect(played(page)).toHaveCount(n);
});

test('a saved game resumes; changing the level instead starts a new one', async ({ page }) => {
  await place(page, 112);
  await page.reload();
  await card(page, 1);
  await expect(played(page)).toHaveCount(2);
  await page.reload();
  await page.click('[data-level="easy"]');
  await expect(page.locator('.resume-card')).toHaveCount(0);
  await expect(played(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.resume-card')).toHaveCount(0);
});

test('hint on Medium; arrow keys cross stones and Enter places', async ({ page }) => {
  await cell(page, 111).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#status')).toContainText('Your turn', { timeout: 15000 });
  await page.waitForTimeout(260);
  await page.click('#hint');
  await expect(page.locator('#gm-board .hinted')).toHaveCount(1, { timeout: 10000 });
  await cell(page, 110).focus();
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, 111)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, 112)).toBeFocused();
});

test('on a phone the first tap shows a faint stone, the second places it', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await page.goto('/play/five-in-a-row');
  await cell(page, 112).tap();
  await expect(cell(page, 112)).toHaveClass(/preview/);
  expect(await cell(page, 112).evaluate((e) => getComputedStyle(e, '::before').backgroundImage)).toContain('stone-black');
  await expect(played(page)).toHaveCount(0);
  await cell(page, 112).tap();
  await expect(cell(page, 112)).toHaveClass(/p1/);
  expect((await cell(page, 0).boundingBox()).width).toBeGreaterThan(23);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
