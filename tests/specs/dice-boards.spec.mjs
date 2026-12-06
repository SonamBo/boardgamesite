// The dice games share one ornate board (maroon felt, gold frame, cream dice). Nothing on the board may use the
// page's own text colour: in the light theme that's dark brown on dark red, which is how Hold, Bank, Stand, Liar!,
// the race-bar names and Liar's Dice's bid quantity became unreadable.
import { test, expect } from '@playwright/test';

const DICE = ['five-dice', 'hot-dice', 'liars-dice', 'dice-poker', 'shut-the-box', 'pig', 'ship-captain-crew'];
const PAGE_TEXT_LIGHT = 'rgb(58, 36, 24)';   // --text in the light theme

for (const theme of ['light', 'dark']) {
  test.describe(theme, () => {
    for (const slug of DICE) {
      test(`${slug}: board text is readable on the felt`, async ({ page }) => {
        await page.addInitScript((t) => { localStorage.setItem('bgs-consent', JSON.stringify('no')); localStorage.setItem('bgs-theme', t); }, theme);
        await page.goto(`/play/${slug}`);
        await page.waitForTimeout(300);
        // roll once, so the buttons that only appear mid-turn (Stand, Keep this cargo) are showing
        if (await page.locator('#roll').count()) await page.locator('#roll').click({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(700);
        const bad = await page.evaluate((dark) => {
          const board = document.querySelector('.ornate .dice-felt, .ornate .dice-tray');
          if (!board) return ['no ornate board'];
          return [...board.querySelectorAll('*')].filter((el) => {
            if (!el.getClientRects().length || !el.textContent.trim() || el.closest('.die')) return false;
            const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
            return own && getComputedStyle(el).color === dark;
          }).map((el) => (el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + el.className) + ' "' + el.textContent.trim().slice(0, 20) + '"');
        }, PAGE_TEXT_LIGHT);
        expect(bad).toEqual([]);
      });
    }
  });
}
