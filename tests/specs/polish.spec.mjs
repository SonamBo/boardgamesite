// Settings in the full-screen menu, Spider's deal bank, Five Dice's open-boxes view.
import { test, expect } from '@playwright/test';

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"')));

test('Solitaire: Draw and Level are in the full-screen menu', async ({ page }) => {
  await page.goto('/play/solitaire');
  await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
  await page.click('#max-btn');
  await expect(page.locator('.sol-options')).toBeHidden();
  await page.click('#max-menu-btn');
  await expect(page.locator('.sol-options [data-draw="3"]')).toBeVisible();
  await expect(page.locator('.sol-options [data-level="hard"]')).toBeVisible();
});

test('Spider: a 4-suit Hard first deal comes from the bank at once', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('bgs-spider-level', '"hard"'); localStorage.setItem('bgs-spider-deal-level', '"hard"'); });
  const t = Date.now();
  await page.goto('/play/spider');
  await expect(page.locator('#area[data-dealt="1"]')).toHaveCount(1, { timeout: 30000 });
  expect(Date.now() - t).toBeLessThan(6000);
  const seen = await page.evaluate(() => JSON.parse(localStorage.getItem('bgs-spider-bank-seen') || '{}'));
  expect(seen['4:hard']).toHaveLength(1);
});

test('Five Dice on a phone: filled boxes fold away, and can be shown again', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
  await page.goto('/play/five-dice');
  await expect(page.locator('#fd-open-only')).toBeVisible();
  await page.evaluate(() => document.querySelector('#card-body tr').classList.add('fd-filled'));
  await expect(page.locator('#card-body tr').first()).toBeHidden();
  await page.click('#fd-open-only');
  await expect(page.locator('#card-body tr').first()).toBeVisible();
  // the switch says which is on and how many are open, and works in full screen too
  await expect(page.locator('#fd-open-only')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#fd-open-only')).toContainText('Open 13');
  await page.click('#max-btn');
  await expect(page.locator('#fd-open-only')).toBeInViewport({ ratio: 1 });
  await page.click('#fd-open-only');
  await expect(page.locator('#fd-open-only')).toHaveAttribute('aria-pressed', 'true');
  await ctx.close();
});

test('Five Dice: the switch shows in full screen on a short phone, and not on a computer', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/play/five-dice');
  await page.click('#max-btn');
  await expect(page.locator('#fd-open-only')).toBeInViewport({ ratio: 1 });
  await page.click('#max-exit');   // a full-screen window can't be resized
  await expect.poll(() => page.evaluate(() => !document.fullscreenElement)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('#fd-open-only')).toBeHidden();
  await expect(page.locator('#card-head .fd-plain')).toBeVisible();
});

test('dice games: every kind of message can be read in full screen', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
  for (const slug of ['backgammon', 'dice-poker', 'five-dice', 'hot-dice', 'liars-dice', 'ludo', 'pig', 'ship-captain-crew', 'shut-the-box', 'snakes-and-ladders']) {
    await page.goto('/play/' + slug);
    await page.click('#max-btn');
    for (const kind of ['', 'cpu', 'neutral']) {
      const c = await page.evaluate((k) => { const s = document.getElementById('status'); s.className = 'status ' + k; return getComputedStyle(s).color.match(/\d+/g).slice(0, 3).map(Number); }, kind);
      expect(Math.min(c[0], c[1]), slug + ' ' + kind + ' ' + c).toBeGreaterThan(180);   // light text on the dark table
    }
  }
});

test('narrow phones: button words, scores and card labels are not cut off', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
  for (const [slug, id, word] of [['dice-poker', 'roll', 'Next round'], ['hot-dice', 'roll', 'Roll 6 dice']]) {
    await page.goto('/play/' + slug);
    const over = await page.evaluate(([i, w]) => {
      const b = document.getElementById(i), n = [...b.childNodes].reverse().find((x) => x.textContent.trim());
      n.textContent = w;
      const r = document.createRange(); r.selectNodeContents(n);
      return Math.round(r.getBoundingClientRect().right - b.getBoundingClientRect().right);
    }, [id, word]);
    expect(over, slug).toBeLessThanOrEqual(-4);
  }
  await page.goto('/play/freecell');
  const s = await page.locator('.sol-stats').boundingBox();
  expect(s.x + s.width).toBeLessThanOrEqual(346);
  await page.goto('/play/gin-rummy');
  await expect(page.locator('#area .pc.back:visible').first()).toBeVisible();
  await page.waitForTimeout(1200);
  const gap = await page.evaluate(() => {
    const label = [...document.querySelectorAll('.table-note.seat')].find((e) => e.textContent.startsWith('Computer')).getBoundingClientRect();
    const low = Math.max(...[...document.querySelectorAll('#area .pc.back')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect()).filter((r) => r.top < label.top).map((r) => r.bottom));
    return label.top - low;
  });
  expect(gap).toBeGreaterThanOrEqual(0);
});
