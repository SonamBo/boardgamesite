// The translated card-game pages load, show their own language, and play without errors.
import { test, expect } from '@playwright/test';

const PAGES = {
  '/es/jugar/solitario-spider': 'Solitario Spider', '/fr/jouer/spider-solitaire': 'Spider Solitaire', '/de/spielen/spider-solitaer': 'Spider Solitär', '/pt/jogar/paciencia-spider': 'Paciência Spider',
  '/es/jugar/freecell': 'FreeCell', '/fr/jouer/freecell': 'FreeCell', '/de/spielen/freecell': 'FreeCell', '/pt/jogar/freecell': 'FreeCell',
  '/es/jugar/corazones': 'Corazones', '/fr/jouer/dame-de-pique': 'Dame de pique', '/de/spielen/hearts': 'Hearts', '/pt/jogar/copas': 'Copas',
  '/es/jugar/picas': 'Picas', '/fr/jouer/spades': 'Spades', '/de/spielen/spades': 'Spades', '/pt/jogar/espadas': 'Espadas',
  '/es/jugar/ocho-loco': 'Ocho loco', '/fr/jouer/huit-americain': 'Huit américain', '/de/spielen/verrueckte-acht': 'Verrückte Acht', '/pt/jogar/oito-maluco': 'Oito maluco',
  '/es/jugar/gin-rummy': 'Gin Rummy', '/fr/jouer/gin-rami': 'Gin Rami', '/de/spielen/gin-rommee': 'Gin Rommé', '/pt/jogar/gin-rummy': 'Gin Rummy',
  '/es/jugar/tripeaks': 'TriPeaks', '/fr/jouer/tripeaks': 'TriPeaks', '/de/spielen/tripeaks': 'TriPeaks', '/pt/jogar/tripeaks': 'TriPeaks',
  '/es/jugar/solitario-piramide': 'Solitario Pirámide', '/fr/jouer/solitaire-pyramide': 'Réussite Pyramide', '/de/spielen/pyramiden-solitaer': 'Pyramiden-Solitär', '/pt/jogar/paciencia-piramide': 'Paciência Pirâmide',
  '/es/jugar/solitario-golf': 'Solitario Golf', '/fr/jouer/solitaire-golf': 'Réussite Golf', '/de/spielen/golf-solitaer': 'Golf-Solitär', '/pt/jogar/paciencia-golf': 'Paciência Golf'
};
for (const [url, h1] of Object.entries(PAGES)) {
  test(`${url} loads in its language`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
    await page.goto(url);
    await expect(page.locator('h1')).toHaveText(h1);
    await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
    // the game script runs: cards are on the table
    await expect.poll(() => page.locator('#area .pc').count(), { timeout: 30000 }).toBeGreaterThan(0);
    // the status line written by the game script is translated too
    await expect(page.locator('#status')).not.toContainText(/\b(build|Pick|Your turn|Your bid|Play a card|Remove pairs)\b/);
    // the English page links to this one
    expect(await page.locator(`link[rel="alternate"][href$="${url}"]`).count()).toBe(1);
    expect(errors).toEqual([]);
  });
}
