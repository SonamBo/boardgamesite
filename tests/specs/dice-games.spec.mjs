// The dice games against the computer: the audits' fixes. Timers run on a fake clock, so the computer's pauses pass instantly.
import { test, expect } from '@playwright/test';

async function open(page, slug, init = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((kv) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('bgs-consent', JSON.stringify('no'));
    for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, JSON.stringify(v));
  }, init);
  await page.clock.install();
  await page.goto('/play/' + slug);
  await page.clock.runFor(300);
  return errors;
}
const tick = (page, ms = 400) => page.clock.runFor(ms);
const text = (page, sel) => page.locator(sel).textContent();
// click a button on the "Start a new game?" / "Welcome back" card
const answer = (page, label) => page.locator('.resume-card button', { hasText: label }).click();

test.describe('Pig', () => {
  const PIG = { 'bgs-pig-opp': 'cpu', 'bgs-pig-level': 'medium', 'bgs-pig-starter': 1 };   // starter 1 → this game starts with you

  for (const delay of [100, 700, 1300, 1900, 2500]) test(`changing level ${delay} ms into the computer's turn starts a clean game (PG1)`, async ({ page }) => {
    {
      const errors = await open(page, 'pig', PIG);
      // roll until we have points, then hold, so the computer plays
      for (let i = 0; i < 20 && (await text(page, '#pot')) === '0'; i++) { await page.click('#roll'); await tick(page, 500); }
      await page.click('#hold');
      await tick(page, delay);
      await page.click('[data-level="hard"]');
      await answer(page, 'New game');
      await tick(page, 4000);
      // whoever starts the new game, nobody has scored and nothing was rolled for you
      expect(await text(page, '#num0')).toBe('0');
      expect(await text(page, '#num1')).toBe('0');
      if (!(await page.locator('#status').textContent()).startsWith('Computer')) expect(await text(page, '#pot')).toBe('0');
      expect(errors).toEqual([]);
    }
  });

  test('a reload offers to resume, and New game asks and counts a loss (PG2, PG3)', async ({ page }) => {
    await open(page, 'pig', PIG);
    for (let i = 0; i < 20 && (await text(page, '#pot')) === '0'; i++) { await page.click('#roll'); await tick(page, 500); }
    await page.click('#hold');
    await tick(page, 15000);   // the computer's whole turn
    const before = [await text(page, '#num0'), await text(page, '#num1')];
    await page.reload();
    await page.clock.runFor(300);
    await expect(page.locator('.resume-card')).toBeVisible();
    await answer(page, 'Resume game');
    expect([await text(page, '#num0'), await text(page, '#num1')]).toEqual(before);
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toContainText('count as a loss');
    await answer(page, 'New game');
    await expect(page.locator('#record')).toContainText('1 loss');
  });

  test('R and H work while a button has focus; Player 2 is not shown in computer red (PG8, PG12)', async ({ page }) => {
    await open(page, 'pig', { ...PIG, 'bgs-pig-opp': 'friend' });
    await page.focus('#new-game');
    await page.keyboard.press('Shift+R');
    await tick(page, 600);
    const pot = await text(page, '#pot');
    const st = await text(page, '#status');
    expect(pot !== '0' || /rolled a 1/.test(st)).toBeTruthy();
    if (pot !== '0') { await page.keyboard.press('h'); await tick(page, 800); }
    await expect(page.locator('#status')).toContainText('Player 2');
    await expect(page.locator('#status')).not.toHaveClass(/cpu/);
  });

  test('who starts alternates between games (PG6)', async ({ page }) => {
    await open(page, 'pig', PIG);
    await expect(page.locator('#status')).toContainText('Your turn');
    await page.click('#new-game');
    await tick(page, 100);
    await expect(page.locator('#status')).toContainText('Computer');
  });
});
