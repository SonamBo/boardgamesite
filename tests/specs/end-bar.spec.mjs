// After a game: the bar with Play again, Show result and All games, the buttons that fade, and the fireworks' length.
import { test, expect } from '@playwright/test';
import { GAMES } from '../../public/assets/js/games-data.js';

const open = async (page, slug, extra = {}) => {
  await page.addInitScript((x) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('bgs-consent', '"no"');
    for (const [k, v] of Object.entries(x)) localStorage.setItem(k, JSON.stringify(v));
  }, extra);
  await page.goto('/play/' + slug);
  await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
};
const maximise = async (page) => { await page.click('#max-btn'); await expect(page.locator('body')).toHaveClass(/maxed/); };
const close = async (page) => { await expect(page.locator('#result.as-pop')).toBeVisible({ timeout: 10000 }); await page.click('.result-x'); };
const bar = (page) => page.locator('.end-bar');
const TILES = { 'bgs-tiles-game': { faces: Array(72).fill(1), present: Array.from({ length: 72 }, (_, i) => i === 0 || i === 7), elapsed: 9000 } };
const clearTiles = (page) => page.evaluate(() => [...document.querySelectorAll('.tm-tile.free')].filter((e) => !e.hidden).forEach((e) => e.click()));

for (const [name, w, h] of [['computer', 1280, 720], ['phone', 390, 844]]) {
  test(`every game shows the bar in full screen once the result is closed (${name})`, async ({ page }) => {
    test.setTimeout(300000);
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
    const bad = [];
    for (const { slug } of GAMES) {
      await page.goto('/play/' + slug);
      await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
      await page.waitForTimeout(300);
      await page.click('#max-btn');
      if (slug === 'solitaire') await page.evaluate(() => { document.getElementById('sol-result').hidden = false; });
      else await page.evaluate(() => import('/assets/js/game-ui.js').then((m) => m.showResult('lose', 'The computer won', 'Good game.')));
      await close(page);
      const ok = await bar(page).waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false);
      if (!ok) { bad.push(slug + ': no bar'); continue; }
      await page.waitForTimeout(450);
      const r = await page.evaluate(() => {
        const b = document.querySelector('.end-bar'), q = b.getBoundingClientRect(), f = document.querySelector('.max-fab').getBoundingClientRect();
        return { n: b.querySelectorAll('button, a').length, inside: q.left >= 0 && q.top >= 0 && q.right <= innerWidth && q.bottom <= innerHeight,
          onMenu: q.right > f.left && q.left < f.right && q.top < f.bottom && q.bottom > f.top, focus: b.contains(document.activeElement) };
      });
      if (r.n !== 3) bad.push(`${slug}: ${r.n} buttons`);
      if (!r.inside) bad.push(slug + ': outside the screen');
      if (r.onMenu) bad.push(slug + ': over the menu');
      if (!r.focus) bad.push(slug + ': the keyboard lost its place');
    }
    expect(bad).toEqual([]);
  });
}

test('a real finish: dead buttons fade, Show result brings the window back, Play again starts over', async ({ page }) => {
  await open(page, 'tile-match', TILES);
  await maximise(page);
  await clearTiles(page);
  await close(page);
  await expect(bar(page)).toBeVisible();
  await expect(bar(page)).toContainText('Table cleared!');
  await expect(bar(page).getByRole('button', { name: 'Play again' })).toBeFocused();
  await expect(bar(page).getByRole('link', { name: 'All games' })).toHaveAttribute('href', /\/$/);
  await expect(page.locator('#shuffle')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#hint')).toHaveClass(/ended-off/);
  await bar(page).getByRole('button', { name: 'Show result' }).click();
  await expect(page.locator('#result.as-pop')).toBeVisible();
  await expect(bar(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(bar(page)).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/maxed/);
  await bar(page).getByRole('button', { name: 'Play again' }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator('.ended-off')).toHaveCount(0);
  await expect(page.locator('.tm-tile:visible').first()).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/maxed/);
});

test('on the page itself: the bar shows on a phone, and not beside the side panel on a computer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'tile-match', TILES);
  await clearTiles(page);
  await close(page);
  await expect(bar(page)).toBeInViewport({ ratio: 1 });
  const [b, tabs] = [await bar(page).boundingBox(), await page.locator('.tabbar').boundingBox()];
  expect(b.y + b.height).toBeLessThanOrEqual(tabs.y);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(bar(page)).toBeHidden();
});

test('Solitaire: Hint fades after a win, New game does not', async ({ page }) => {
  await open(page, 'solitaire');
  await page.evaluate(() => { document.getElementById('sol-result').hidden = false; });
  await close(page);
  await expect(page.locator('#hint')).toHaveClass(/ended-off/);
  await expect(page.locator('#new-game')).not.toHaveClass(/ended-off/);
  await page.click('#new-game');
  await expect(page.locator('.ended-off')).toHaveCount(0);
});

test('2048 made: the game goes on, so nothing fades', async ({ page }) => {
  await open(page, 'slide-merge', { 'bgs-merge-game': { grid: [[1024, 1024, 0, 0], [2, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], score: 100, won: false } });
  await maximise(page);
  await page.keyboard.press('ArrowLeft');
  await close(page);
  await expect(bar(page).getByRole('button', { name: 'Keep going' })).toBeVisible();
  await expect(page.locator('.ended-off')).toHaveCount(0);
  await bar(page).getByRole('button', { name: 'Keep going' }).click();
  await expect(bar(page)).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-max-root] .board-fit')).toContainText('2048');
});

test('Box Pusher: the bar goes on to the next level, and Restart still works', async ({ page }) => {
  await open(page, 'box-pusher');
  await maximise(page);
  for (let i = 0; i < 2; i++) await page.click('[data-dir="right"]');
  await close(page);
  await expect(page.locator('[data-dir="up"]')).toHaveClass(/ended-off/);
  await expect(page.locator('#restart')).not.toHaveClass(/ended-off/);
  await bar(page).getByRole('button', { name: 'Next level' }).click();
  await expect(page.locator('#status')).toContainText('Level 2');
});

test('the bar speaks the language of the page', async ({ page }) => {
  await open(page, 'pig');
  await page.goto('/de/spielen/hearts');
  await maximise(page);
  await page.evaluate(() => import('/assets/js/game-ui.js').then((m) => m.showResult('win', 'You won!', '')));
  await close(page);
  await expect(bar(page)).toContainText('Ergebnis zeigen');
  await expect(bar(page)).toContainText('Alle Spiele');
});

test('the fireworks end after about five seconds, however busy the machine is', async ({ page }) => {
  await open(page, 'pig');
  await page.evaluate(() => import('/assets/js/game-ui.js').then((m) => m.showResult('win', 'You won!', '')));
  await expect(page.locator('.celebrate canvas')).toHaveCount(1);
  await page.evaluate(() => { window.slow = setInterval(() => { const t = performance.now(); while (performance.now() - t < 45); }, 60); });
  // the canvas is cleared for good (or taken away) once the last spark is out
  const blank = () => page.evaluate(() => { const c = document.querySelector('.celebrate canvas'); if (!c) return true; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return false; return true; });
  await page.waitForTimeout(1500);
  expect(await blank()).toBe(false);
  await page.waitForTimeout(7000);
  expect(await blank()).toBe(true);
});
