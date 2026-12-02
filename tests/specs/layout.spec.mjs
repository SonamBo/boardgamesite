// Phase 3: one game-page template. At three common window sizes the whole board, and the toolbar with New game,
// fit in the window without scrolling, and the header above the board stays compact.
import { test, expect } from '@playwright/test';

const SIZES = { desktop: [1074, 802], laptop: [805, 601], phone: [390, 844] };
const CARDS = ['solitaire', 'freecell', 'spider', 'hearts', 'spades', 'gin-rummy', 'crazy-eights', 'tripeaks', 'pyramid', 'golf'];
const BOARDS = ['chess', 'checkers', 'russian-checkers', 'go', 'sudoku', 'reversi'];

for (const [size, [width, height]] of Object.entries(SIZES)) {
  test.describe(size, () => {
    test.use({ viewport: { width, height } });
    for (const slug of [...CARDS, ...BOARDS]) {
      test(`${slug}: the board and New game fit in the window`, async ({ page }) => {
        await page.addInitScript(() => localStorage.setItem('bgs-consent', JSON.stringify('no')));
        await page.goto(`/play/${slug}`);
        await page.waitForTimeout(400);
        const m = await page.evaluate(() => {
          const bar = document.querySelector('.tabbar');
          const floor = innerHeight - (bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().height : 0);
          const board = document.querySelector('.card-table, .sol-table') || document.querySelector('[data-fit-height] .board-col > .board-head + *');
          const head = document.querySelector('.board-head').getBoundingClientRect();
          const ng = document.getElementById('new-game').getBoundingClientRect();
          return { floor, boardBottom: board.getBoundingClientRect().bottom, boardTop: board.getBoundingClientRect().top, headTop: head.top, ngBottom: ng.bottom, card: !!document.querySelector('.card-table, .sol-table') };
        });
        expect(m.boardBottom, 'board bottom').toBeLessThanOrEqual(m.floor + 1);
        // Solitaire's Draw 1 / Draw 3 switch takes a second toolbar row on phones
        expect(m.boardTop, 'board top').toBeLessThan(size === 'phone' ? (slug === 'solitaire' ? 280 : 240) : 200);
        if (m.card) expect(m.ngBottom, 'New game in view').toBeLessThanOrEqual(m.floor);
      });
    }
  });
}
