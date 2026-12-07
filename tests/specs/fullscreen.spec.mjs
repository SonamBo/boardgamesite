// The Rules button and full screen, on every game page.
import { test, expect } from '@playwright/test';

const PAGES = ['backgammon', 'checkers', 'cryptogram', 'dice-poker', 'five-dice', 'five-in-a-row', 'freecell', 'gin-rummy', 'golf', 'hearts', 'hex', 'letter-tiles', 'light-switch', 'ludo', 'mines', 'peg-solitaire', 'pig', 'pyramid', 'russian-checkers', 'ship-captain-crew', 'slide-merge', 'snakes-and-ladders', 'solitaire', 'spider', 'tic-tac-toe', 'tower-of-hanoi', 'tripeaks', 'word-chain', 'word-guess', 'word-ladder', 'box-pusher', 'chess', 'crazy-eights', 'dots-and-boxes', 'four-in-a-row', 'go', 'hangman', 'hot-dice', 'letter-hive', 'liars-dice', 'mancala', 'nine-mens-morris', 'picture-logic', 'reversi', 'shut-the-box', 'sliding-tiles', 'spades', 'sudoku', 'tile-match', 'unscramble', 'word-grid', 'word-search'];
const open = async (page, slug, extra = {}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((x) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('bgs-consent', '"no"');
    localStorage.setItem('bgs-theme', 'light');
    for (const [k, v] of Object.entries(x)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, extra);
  await page.goto('/play/' + slug);
  return errors;
};

test('the Rules button goes down to How to play', async ({ page }) => {
  await open(page, 'pig');
  await page.click('#rules-btn');
  await expect(page.locator('#guide-h')).toBeInViewport();
  await expect(page.locator('#guide-h')).toBeFocused();
});

test('full screen: the board alone on the dark table, with a corner menu and the rules in a pop-up', async ({ page }) => {
  await open(page, 'pig');
  await page.click('#max-btn');
  await expect(page.locator('body')).toHaveClass(/maxed/);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined();   // dark, whatever the page theme
  await expect(page.locator('.panel')).toBeHidden();
  await expect(page.locator('#board-title')).toBeHidden();
  await expect(page.locator('.board-col #new-game, .panel #new-game').first()).toBeHidden();
  await page.click('#max-menu-btn');
  await expect(page.locator('.max-menu button', { hasText: 'New game' })).toBeVisible();
  await expect(page.locator('.panel')).toBeVisible();   // the settings, under the shortcuts
  await page.locator('.max-menu button', { hasText: 'Rules' }).click();
  await expect(page.locator('#rules-dlg')).toBeVisible();
  await expect(page.locator('#rules-dlg h2')).toHaveText('How to play Pig');
  await page.keyboard.press('Escape');
  await expect(page.locator('#rules-dlg')).toBeHidden();
  await expect(page.locator('body')).toHaveClass(/maxed/);   // Escape closed the pop-up only
  await page.click('#max-exit');
  await expect(page.locator('body')).not.toHaveClass(/maxed/);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');   // the theme comes back
});

test('New game from the menu', async ({ page }) => {
  await open(page, 'shut-the-box');
  await page.click('#max-btn');
  await page.click('#sb-roll');
  await page.waitForTimeout(1500);
  await page.click('#max-menu-btn');
  await page.locator('.max-menu button', { hasText: 'New game' }).click();
  await expect(page.locator('.resume-card')).toBeVisible();   // a game under way asks first
});

test('every game fills the screen without side panel or overflow', async ({ page }) => {
  test.setTimeout(240000);
  const bad = [];
  for (const slug of PAGES) {
    const errors = [];
    const onErr = (e) => errors.push(e.message);
    page.on('pageerror', onErr);
    await page.goto('/play/' + slug);
    await page.waitForTimeout(300);
    const btn = page.locator('#max-btn');
    if (!(await btn.count())) { bad.push(slug + ': no full-screen button'); page.off('pageerror', onErr); continue; }
    await btn.click();
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const root = document.querySelector('[data-max-root]');
      const panel = root.querySelector('.panel');
      return { overflowX: root.scrollWidth > root.clientWidth + 2, panelShown: !!panel && panel.offsetParent !== null, fab: !!document.querySelector('.max-fab') && getComputedStyle(document.querySelector('.max-fab')).display !== 'none' };
    });
    if (r.overflowX) bad.push(slug + ': wider than the screen');
    if (r.panelShown) bad.push(slug + ': side panel showing');
    if (!r.fab) bad.push(slug + ': no corner menu');
    if (errors.length) bad.push(slug + ': ' + errors.join('; '));
    page.off('pageerror', onErr);
  }
  expect(bad).toEqual([]);
});

// In full screen the side panel is hidden: the end-of-game card must still pop up, with its scene
for (const slug of ['spider', 'freecell', 'tripeaks', 'hearts', 'pig', 'chess', 'crazy-eights']) {
  test(`${slug}: in full screen the result pops up with its scene, and the status stays in view`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('bgs-consent', '"no"'));
    await page.goto('/play/' + slug);
    await expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 30000 });
    await page.click('#max-btn');
    await expect(page.locator('body.maxed')).toHaveCount(1);
    const st = await page.locator('#status').boundingBox();
    expect(st.y).toBeGreaterThanOrEqual(0);
    await page.evaluate(() => import('/assets/js/game-ui.js').then((m) => m.showResult('win', 'You won!', 'Well played.')));
    await expect(page.locator('#result.as-pop')).toBeVisible();
    await expect(page.locator('.celebrate.win')).toHaveCount(1);
    const r = await page.locator('#result').boundingBox();
    expect(r.y).toBeGreaterThanOrEqual(0);
    await page.locator('.result-peek').click();
    await expect(page.locator('.celebrate')).toHaveCount(0);
    await expect(page.locator('.panel #result, #result')).toHaveCount(1);
    expect(await page.evaluate(() => !!document.getElementById('result').closest('.panel, .sol-result, [data-max-root]'))).toBe(true);
  });
}
