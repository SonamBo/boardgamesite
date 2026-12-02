// The deck must work from the keyboard: reach it with Tab, draw with Enter.
import { test, expect } from '@playwright/test';
import { open } from './helpers.mjs';

const DECKS = {
  'gin-rummy': 'Draw from the deck',
  'crazy-eights': 'Draw a card',
  tripeaks: 'Draw from the deck',
  pyramid: 'Draw from the deck, or turn it over',
  golf: 'Draw from the deck',
  spider: /^Deal \d+ more cards/,
  solitaire: 'Draw from the deck',
};

for (const [slug, label] of Object.entries(DECKS)) {
  test(`${slug}: the deck can be reached with Tab and used with Enter`, async ({ page }) => {
    const errors = await open(page, slug, { fakeClock: false });
    const deck = page.getByRole('button', typeof label === 'string' ? { name: label, exact: true } : { name: label });
    await expect(deck).toHaveCount(1);
    // Tab from the start of the page until the deck has focus
    let reached = false;
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await deck.evaluate((el) => el === document.activeElement);
    }
    expect(reached).toBe(true);
    const before = await page.locator('#area').innerHTML();
    if (slug === 'crazy-eights') {
      // you may only draw when nothing in your hand plays: Enter must at least be handled (draw or a message)
      await page.keyboard.press('Enter');
      await expect(page.locator('#status')).not.toHaveText('');
    } else {
      await page.keyboard.press('Enter');
      await expect.poll(() => page.locator('#area').innerHTML()).not.toBe(before);
    }
    expect(errors).toEqual([]);
  });
}
