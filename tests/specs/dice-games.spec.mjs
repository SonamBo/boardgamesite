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

test.describe('Hot Dice', () => {
  // starter 0 → this game starts with the computer; starter 1 → with you
  const HD = { 'bgs-hotdice-opp': 'cpu', 'bgs-hotdice-level': 'medium', 'bgs-hotdice-starter': 1 };
  const CPU_FIRST = { ...HD, 'bgs-hotdice-starter': 0 };
  // every status message, so the computer's turn can be read back
  const logStatus = (page) => page.evaluate(() => {
    window.__st = [];
    new MutationObserver(() => window.__st.push(document.getElementById('status').textContent)).observe(document.getElementById('status'), { childList: true, characterData: true, subtree: true });
  });

  for (const delay of [100, 900, 1700, 2600, 3500]) test(`changing level ${delay} ms into the computer's turn starts a clean game (HD1, HD6)`, async ({ page }) => {
    const errors = await open(page, 'hot-dice', CPU_FIRST);
    await tick(page, delay);
    await page.click('[data-level="hard"]');
    if (await page.locator('.resume-card').isVisible()) await answer(page, 'New game');
    await tick(page, 8000);
    // the new game starts with you, and nothing was rolled or banked for you
    await expect(page.locator('#status')).toHaveText('Your turn: roll');
    expect(await text(page, '#roll-text')).toBe('Roll');
    expect(await text(page, '#num0')).toBe('0');
    expect(await text(page, '#num1')).toBe('0');
    expect(errors).toEqual([]);
  });

  test('a reload offers to resume, and New game asks and counts a loss (HD2, HD3, HD5)', async ({ page }) => {
    await open(page, 'hot-dice', CPU_FIRST);
    for (let i = 0; i < 40 && !(await text(page, '#status')).startsWith('Your'); i++) await tick(page, 1000);
    const before = [await text(page, '#num0'), await text(page, '#num1')];
    await page.reload();
    await page.clock.runFor(300);
    await expect(page.locator('.resume-card')).toBeVisible();
    await answer(page, 'Resume game');
    expect([await text(page, '#num0'), await text(page, '#num1')]).toEqual(before);
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toContainText('count as a loss');
    await answer(page, 'New game');
    await expect(page.locator('#record')).toHaveText('0 wins · 1 loss');   // and no "draws" (HD10)
  });

  test('reaching 4,000 gives the other player one last turn (HD4)', async ({ page }) => {
    await open(page, 'hot-dice', { ...HD, 'bgs-hotdice-game': { opp: 'cpu', totals: [3000, 4100], turn: 0, starter: 1, last: 0 } });
    await answer(page, 'Resume game');
    await expect(page.locator('#status')).toContainText('Your last turn: beat it');
    await expect(page.locator('#final')).toContainText('more than 4,100');
  });

  test('the computer\'s last turn ends the game either way (HD4)', async ({ page }) => {
    await open(page, 'hot-dice', { ...HD, 'bgs-hotdice-game': { opp: 'cpu', totals: [4100, 3000], turn: 1, starter: 1, last: 1 } });
    await answer(page, 'Resume game');
    for (let i = 0; i < 60 && (await page.locator('#result').isHidden()); i++) await tick(page, 1000);
    await expect(page.locator('#result')).toBeVisible();
    await expect(page.locator('#record')).toHaveText(/1 (win|loss)/);
  });

  test('the computer says what it rolled and kept, never "Pick scoring dice" (HD16)', async ({ page }) => {
    await open(page, 'hot-dice', CPU_FIRST);
    await logStatus(page);
    for (let i = 0; i < 40 && !(await text(page, '#status')).startsWith('Your'); i++) await tick(page, 1000);
    const log = await page.evaluate(() => window.__st);
    expect(log.some((s) => /^Computer rolled \d/.test(s))).toBeTruthy();
    expect(log.some((s) => /^Computer keeps .+ this turn$/.test(s)) || log.some((s) => s.startsWith('Farkle'))).toBeTruthy();
    expect(log.filter((s) => s.startsWith('Pick scoring'))).toEqual([]);
    expect(log.filter((s) => / 0 points/.test(s))).toEqual([]);   // HD13
  });

  test('R rolls, 1–6 pick dice, B banks; dice say whether they score (HD11, HD15)', async ({ page }) => {
    await open(page, 'hot-dice', HD);
    await page.keyboard.press('r');
    await tick(page, 1200);
    const st = await text(page, '#status');
    if (st.startsWith('Farkle')) return;   // nothing to pick this time
    const labels = await page.locator('#hd-dice .die').evaluateAll((d) => d.map((b) => b.getAttribute('aria-label')));
    expect(labels.every((l) => /, (can score|doesn’t score)$/.test(l))).toBeTruthy();
    const k = labels.findIndex((l) => l.endsWith('can score'));
    await page.keyboard.press(String(k + 1));
    await expect(page.locator('#hd-dice .die').nth(k)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('b');
    await tick(page, 1200);
    expect(Number((await text(page, '#num0')).replace(',', ''))).toBeGreaterThan(0);
    await expect(page.locator('#status')).toContainText('Computer');
  });

  test('Medium and Hard keep a lone 1 to roll five dice; Easy keeps the 1 and the 5 (HD7)', async ({ page }) => {
    await open(page, 'hot-dice', HD);
    const r = await page.evaluate(async () => {
      const m = await import('/assets/js/hot-dice.js');
      return ['easy', 'medium', 'hard'].map((l) => m.choose([1, 5, 2, 3, 4, 4], 0, l).keep);
    });
    expect(r).toEqual([[0, 1], [0], [0]]);
  });
});
