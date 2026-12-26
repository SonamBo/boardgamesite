// Full screen: the board and its buttons stay inside the window in every game: when it opens, with a long message
// over the board, and when the table grows by a row while you play.
import { test, expect } from '@playwright/test';
import { GAMES } from '../../public/assets/js/games-data.js';

const SIZES = [['laptop', 1280, 720], ['short laptop window', 1280, 620], ['large screen', 1920, 1080], ['phone', 390, 844], ['phone in a browser', 390, 676], ['small phone', 360, 640]];
const LONG = 'One peg isn’t possible from here. Undo 12 jumps to get it back';

// how far the table reaches past the window, and the buttons that can't be seen
const measure = () => {
  const root = document.querySelector('[data-max-root]'), col = root.querySelector('.board-col') || root;
  const hiddenBy = (e) => { for (let p = e.parentElement; p && p !== root; p = p.parentElement) { if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowY)) return true; } return false; };
  const off = [...col.querySelectorAll('button, input, select')].filter((e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || !e.offsetParent || getComputedStyle(e).visibility === 'hidden' || e.closest('.sr-only') || hiddenBy(e)) return false;
    return r.bottom > innerHeight + 6 || r.right > innerWidth + 6 || r.left < -6 || r.top < -6;
  });
  // a part with its own scroll bar hides things just as well
  const scrolls = [...root.querySelectorAll('*')].filter((e) => e.offsetParent && e.clientHeight > 24 && !e.closest('.panel, .pc, svg') && getComputedStyle(e).overflowY !== 'visible' && (e.scrollHeight > e.clientHeight + 4 || e.scrollWidth > e.clientWidth + 4));
  return { inner: scrolls.map((e) => (e.id || e.className) + ' ' + e.scrollHeight + '/' + e.clientHeight), down: root.scrollHeight - root.clientHeight, side: root.scrollWidth - root.clientWidth, off: off.map((e) => (e.getAttribute('aria-label') || e.textContent || e.id).trim().slice(0, 24)).slice(0, 4) };
};
const settle = async (page) => {   // a resize can take a few steps
  let m;
  for (let i = 0; i < 12; i++) { await page.waitForTimeout(150); m = await page.evaluate(measure); if (i > 1 && m.down <= 5 && m.side <= 5 && !m.off.length) break; }
  return m;
};

for (const [name, width, height] of SIZES) {
  for (const half of [0, 1]) {
    test(`every game fits a ${name} (${width}×${height}), part ${half + 1}`, async ({ page }) => {
      test.setTimeout(300000);
      await page.setViewportSize({ width, height });
      await page.addInitScript(() => { localStorage.setItem('bgs-consent', '"no"'); localStorage.setItem('bgs-anim', '"fast"'); });
      const bad = [];
      const check = async (slug, when) => {
        const m = await settle(page);
        if (m.down > 5 || m.side > 5 || m.off.length) bad.push(`${slug}, ${when}: ${m.down}px down, ${m.side}px sideways, out of view: ${m.off.join(', ') || '-'}`);
        if (when === 'at the start' && m.inner.length) bad.push(`${slug}: hidden inside ${m.inner.join(', ')}`);
      };
      for (const { slug } of GAMES.filter((g, i) => i % 2 === half)) {
        await page.goto('/play/' + slug);
        await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
        await page.waitForTimeout(250);
        await page.click('#max-btn');
        await check(slug, 'at the start');
        await page.evaluate((t) => { const s = document.querySelector('.board-head .status, #status'); if (s) s.textContent = t; }, LONG);
        await check(slug, 'with a long message');
        if (slug === 'solitaire') continue;   // no board column to grow: it squeezes its own piles (next test)
        await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'height:60px;flex:none'; (document.querySelector('.board-col') || document.querySelector('[data-max-root]')).appendChild(d); });
        await check(slug, 'one row taller');
      }
      expect(bad).toEqual([]);
    });
  }
}

for (const [name, width, height] of SIZES) {
  test(`Solitaire: the longest possible column stays in view (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => {
      const run = Array.from({ length: 13 }, (_, i) => ({ c: 12 - i + 13 * (i % 2), up: true }));   // King to Ace, on six face-down cards
      const rest = Array.from({ length: 52 }, (_, c) => c).filter((c) => !run.some((x) => x.c === c));
      const down = rest.splice(0, 6).map((c) => ({ c, up: false }));
      localStorage.setItem('bgs-consent', '"no"');
      localStorage.setItem('bgs-sol-game', JSON.stringify({ state: { stock: rest, waste: [], found: [[], [], [], []], tab: [[], [], [], [], [], [], [...down, ...run]], draw: 1 }, history: [], moves: 3, elapsed: 1000, seed: 5 }));
    });
    await page.goto('/play/solitaire');
    await page.click('#max-btn');
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => ({ low: Math.max(...[...document.querySelectorAll('#area .pc')].filter((c) => c.offsetParent).map((c) => c.getBoundingClientRect().bottom)), up: document.querySelectorAll('#area .pc.face').length }));
    expect(r.up).toBe(13);
    expect(r.low).toBeLessThanOrEqual(height + 2);
  });
}
