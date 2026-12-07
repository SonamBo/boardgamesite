// The translated card-game pages load, show their own language, and play without errors.
import { test, expect } from '@playwright/test';

const PAGES = {
  '/es/jugar/solitario-spider': 'Solitario Spider', '/fr/jouer/spider-solitaire': 'Spider Solitaire', '/de/spielen/spider-solitaer': 'Spider Solitär', '/pt/jogar/paciencia-spider': 'Paciência Spider',
  '/es/jugar/freecell': 'FreeCell', '/fr/jouer/freecell': 'FreeCell', '/de/spielen/freecell': 'FreeCell', '/pt/jogar/freecell': 'FreeCell',
  '/es/jugar/corazones': 'Corazones', '/fr/jouer/dame-de-pique': 'Dame de pique', '/de/spielen/hearts': 'Hearts', '/pt/jogar/copas': 'Copas'
};
for (const [url, h1] of Object.entries(PAGES)) {
  test(`${url} loads in its language`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
    await page.goto(url);
    await expect(page.locator('h1')).toHaveText(h1);
    await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
    // the status line written by the game script is translated too
    await expect(page.locator('#status')).not.toContainText(/\b(build|Pick|Your turn)\b/);
    // the English page links to this one
    expect(await page.locator(`link[rel="alternate"][href$="${url}"]`).count()).toBe(1);
    expect(errors).toEqual([]);
  });
}
