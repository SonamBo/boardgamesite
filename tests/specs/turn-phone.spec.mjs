// Turning a phone sideways and back: the pieces stay on the board, and the game looks as it did before.
// Safari can keep old sizes when a board shrinks, so on GitHub this file also runs in Safari's engine (playwright.config.mjs).
import { test, expect } from '@playwright/test';
import { GAMES } from '../../public/assets/js/games-data.js';

const UP = { width: 390, height: 676 }, SIDE = { width: 844, height: 390 };
// too wide for a phone held sideways (dice; Cryptogram's long words), until these games get their own sideways layout
const SIDE_LATER = ['five-dice', 'hot-dice', 'backgammon', 'cryptogram'];

// the board's size and place, and how far its pieces reach past its edge
const measure = () => {
  const frames = [...document.querySelectorAll('.board-fit, .card-table, .sol-table, .cs-board, .mc-board, .gm-board, .go-board, .wgd-grid')].filter((e) => e.offsetParent);
  const y = document.body.classList.contains('maxed') ? 0 : scrollY;
  let spill = 0, piece = '';
  for (const f of frames) {
    const q = f.getBoundingClientRect();
    for (const e of f.querySelectorAll('button:not([id]), .pc, [role="gridcell"], .cs-board, .mc-board, .gm-board, .go-board, .wgd-grid')) {
      const r = e.getBoundingClientRect(), s = getComputedStyle(e);
      if (r.width < 3 || !e.offsetParent || s.visibility === 'hidden' || s.opacity === '0') continue;
      const over = Math.max(r.right - q.right, q.left - r.left, r.bottom - q.bottom, q.top - r.top);
      if (over > spill) { spill = over; piece = e.id || e.className || e.tagName; }
    }
  }
  // a board drawn to one shape keeps it: Mancala's pits can miss their hollows without leaving the board
  // (long side ÷ short side: in full screen Mancala stands up on an upright phone)
  const shapes = frames.filter((f) => f.matches('.cs-board, .mc-board, .gm-board, .go-board')).map((f) => f.getBoundingClientRect()).map((r) => Math.round((Math.max(r.width, r.height) / Math.min(r.width, r.height)) * 100) / 100);
  return { shapes, spill: Math.round(spill), piece, frames: frames.map((f) => { const r = f.getBoundingClientRect(); return [r.left, r.top + y, r.width, r.height].map(Math.round); }) };
};
const settle = async (page) => {   // measured until two looks agree
  // cards glide to their new places: on a slow machine two looks can agree halfway through
  await page.evaluate(() => Promise.race([
    new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))).then(() => Promise.allSettled(document.getAnimations().filter((a) => a.transitionProperty).map((a) => a.finished))),
    new Promise((r) => setTimeout(r, 3000))
  ]).then(() => null));
  let last = await page.evaluate(measure);
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(200);
    const now = await page.evaluate(measure);
    if (JSON.stringify(now) === JSON.stringify(last)) return now;
    last = now;
  }
  return last;
};
const moved = (a, b) => a.frames.length !== b.frames.length || a.frames.some((f, i) => f.some((v, k) => Math.abs(v - b.frames[i][k]) > 8));

test.use({ viewport: UP });
for (const full of [false, true]) {
  for (const part of [0, 1]) {
    test(`every game after turning the phone, ${full ? 'full screen' : 'on the page'}, part ${part + 1}`, async ({ page }) => {
      test.setTimeout(400000);
      await page.addInitScript(() => {
        localStorage.setItem('bgs-consent', '"no"');
        localStorage.setItem('bgs-anim', '"fast"');
        Element.prototype.requestFullscreen = undefined;   // as on an iPhone: the page itself fills the window
      });
      const bad = [];
      for (const { slug } of GAMES.filter((g, i) => i % 2 === part)) {
        await page.setViewportSize(UP);
        await page.goto('/play/' + slug);
        await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
        await page.waitForTimeout(250);
        if (full) { await page.click('#max-btn'); await page.waitForTimeout(400); }
        await page.evaluate(() => document.fonts.ready.then(() => { window.dispatchEvent(new Event('resize')); }));   // measured once everything has loaded
        const before = await settle(page);
        await page.setViewportSize(SIDE);
        await page.waitForTimeout(300);
        const side = await settle(page);
        if (side.spill > before.spill + 8 && !SIDE_LATER.includes(slug)) bad.push(`${slug}, sideways: ${side.piece} is ${side.spill}px off the board`);
        if (side.shapes.some((v, i) => Math.abs(v / before.shapes[i] - 1) > 0.03)) bad.push(`${slug}, sideways: the board's shape was ${before.shapes}, now ${side.shapes}`);
        await page.setViewportSize(UP);
        await page.waitForTimeout(300);
        let after = await settle(page);
        if (after.spill > before.spill + 8) bad.push(`${slug}, turned back: ${after.piece} is ${after.spill}px off the board`);
        if (moved(before, after)) bad.push(`${slug}, turned back: the board was ${JSON.stringify(before.frames)}, now ${JSON.stringify(after.frames)}`);
        // and quickly there and back
        await page.setViewportSize(SIDE);
        await page.waitForTimeout(60);
        await page.setViewportSize(UP);
        await page.waitForTimeout(300);
        after = await settle(page);
        if (after.spill > before.spill + 8 || moved(before, after)) bad.push(`${slug}, turned quickly: ${after.piece} is ${after.spill}px off the board, ${JSON.stringify(after.frames)}`);
      }
      expect(bad).toEqual([]);
    });
  }
}

test('cards are laid out again when their table changes width without the window changing', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-anim', '"fast"'); });
  for (const slug of ['freecell', 'spider', 'solitaire', 'crazy-eights', 'gin-rummy', 'hearts', 'spades', 'tripeaks', 'pyramid', 'golf']) {
    await page.goto('/play/' + slug);
    await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
    const before = await settle(page);
    await page.locator('.card-table, .sol-table').first().evaluate((e) => { e.parentElement.style.boxSizing = 'border-box'; e.parentElement.style.paddingRight = '60px'; });
    await page.waitForTimeout(300);
    const after = await settle(page);
    expect(after.frames[0][2], slug).toBeLessThan(before.frames[0][2] - 40);
    expect(after.spill, slug + ': ' + after.piece).toBeLessThanOrEqual(before.spill + 8);
  }
});
