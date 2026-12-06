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
// the same dice every run: Math.random from a seeded generator (mulberry32)
const seeded = (page, seed) => page.addInitScript((s0) => {
  let a = s0 >>> 0;
  Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}, seed);
const text = (page, sel) => page.locator(sel).textContent();
// click a button on the "Start a new game?" / "Welcome back" card
const answer = (page, label) => page.locator('.resume-card button', { hasText: label }).click();

test.describe('Pig', () => {
  // Roll until Hold can be pressed. A 1 passes the turn to the computer, so then wait for it to come back.
  const rollUntilHold = async (page) => {
    for (let i = 0; i < 60 && !(await page.locator('#hold').isEnabled()); i++) {
      if ((await text(page, '#status')).startsWith('Your turn') || !(await page.locator('#roll').getAttribute('aria-disabled')).startsWith('t')) await page.click('#roll');
      await tick(page, 1500);
    }
  };
  const PIG = { 'bgs-pig-opp': 'cpu', 'bgs-pig-level': 'medium', 'bgs-pig-starter': 1 };   // starter 1 → this game starts with you

  for (const delay of [100, 700, 1300, 1900, 2500]) test(`changing level ${delay} ms into the computer's turn starts a clean game (PG1)`, async ({ page }) => {
    {
      const errors = await open(page, 'pig', PIG);
      // roll until we have points, then hold, so the computer plays
      await rollUntilHold(page);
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
    await rollUntilHold(page);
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
    await seeded(page, 7);
    await open(page, 'hot-dice', CPU_FIRST);
    await logStatus(page);
    for (let i = 0; i < 40 && !(await text(page, '#status')).startsWith('Your'); i++) await tick(page, 1000);
    const log = await page.evaluate(() => window.__st);
    // (a Farkle on its first roll leaves nothing to keep)
    expect(log.some((s) => /^Computer rolled \d/.test(s)) || log.some((s) => s.startsWith('Farkle'))).toBeTruthy();
    expect(log.some((s) => /^Computer keeps .+ this turn$/.test(s)) || log.some((s) => s.startsWith('Farkle'))).toBeTruthy();
    expect(log.filter((s) => s.startsWith('Pick scoring'))).toEqual([]);
    expect(log.filter((s) => / 0 points/.test(s))).toEqual([]);   // HD13
  });

  test('R rolls, 1–6 pick dice, B banks; dice say whether they score (HD11, HD15)', async ({ page }) => {
    await seeded(page, 3);
    await open(page, 'hot-dice', HD);
    await page.keyboard.press('r');
    await tick(page, 1200);
    const st = await text(page, '#status');
    if (st.startsWith('Farkle')) return;   // nothing to pick this time
    const labels = await page.locator('#hd-dice .die').evaluateAll((d) => d.map((b) => b.getAttribute('aria-label')));
    expect(labels.every((l) => /, (can score|doesn’t score)$/.test(l))).toBeTruthy();
    // a 1 or a 5 scores on its own (one die of a triple doesn't)
    const k = labels.findIndex((l) => /showing [15], can score$/.test(l));
    if (k < 0) return;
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

test.describe('Dice Poker', () => {
  // starter 1 → this game starts with you; starter 0 → with the computer
  const DP = { 'bgs-poker-opp': 'cpu', 'bgs-poker-level': 'medium', 'bgs-poker-starter': 1 };
  const CPU_FIRST = { ...DP, 'bgs-poker-starter': 0 };
  const logStatus = (page) => page.evaluate(() => {
    window.__st = [];
    new MutationObserver(() => window.__st.push(document.getElementById('status').textContent)).observe(document.getElementById('status'), { childList: true, characterData: true, subtree: true });
  });
  const myTurn = async (page) => { for (let i = 0; i < 30 && !(await text(page, '#status')).startsWith('Your turn'); i++) await tick(page, 1000); };

  for (const delay of [100, 800, 1500, 2300, 3200]) test(`changing level ${delay} ms into the computer's turn starts a clean game (DP1, DP6)`, async ({ page }) => {
    const errors = await open(page, 'dice-poker', CPU_FIRST);
    await tick(page, delay);
    await page.click('[data-level="hard"]');
    if (await page.locator('.resume-card').isVisible()) await answer(page, 'New game');
    await tick(page, 8000);
    await expect(page.locator('#status')).toHaveText('Your turn: roll');
    expect((await text(page, '#hand0')).trim()).toBe('');
    expect(errors).toEqual([]);
  });

  test('a round\'s hands stay until Next round; New game then starts one clean game (DP2, DP5, DP12)', async ({ page }) => {
    await open(page, 'dice-poker', DP);
    await page.click('#roll'); await tick(page, 1200);
    await page.click('#stand'); await tick(page, 12000);
    await expect(page.locator('#roll-text')).toHaveText('Next round');
    expect((await text(page, '#hand0')).trim()).not.toBe('');
    expect((await text(page, '#hand1')).trim()).not.toBe('');
    await tick(page, 10000);
    await expect(page.locator('#roll-text')).toHaveText('Next round');   // nothing moves on by itself
    await page.click('#new-game');
    await answer(page, 'New game');
    await logStatus(page);
    await tick(page, 15000);
    // the computer starts this game: one turn, then yours, with your dice untouched
    await expect(page.locator('#status')).toContainText('Your turn: roll');
    expect((await text(page, '#hand0')).trim()).toBe('');
    const log = await page.evaluate(() => window.__st);
    expect(log.filter((s) => s.startsWith('Computer rolled')).length).toBe(1);
  });

  test('"Your turn", and the computer describes its own turn (DP7, DP16)', async ({ page }) => {
    await open(page, 'dice-poker', CPU_FIRST);
    await logStatus(page);
    await myTurn(page);
    const log = await page.evaluate(() => window.__st);
    expect(log.some((s) => s.includes('You’s'))).toBeFalsy();
    expect(log.some((s) => /^Computer rolled /.test(s))).toBeTruthy();
    expect(log.some((s) => /^Computer (keeps|stands|rolls all)/.test(s))).toBeTruthy();
    expect(log.some((s) => s.startsWith('Computer') && /or stand/.test(s))).toBeFalsy();
  });

  test('a reload offers to resume, and New game asks and counts a loss (DP3, DP4, DP11)', async ({ page }) => {
    await open(page, 'dice-poker', DP);
    await page.click('#roll'); await tick(page, 1200);
    await page.click('#stand'); await tick(page, 12000);
    await expect(page.locator('#roll-text')).toHaveText('Next round');
    const before = [await text(page, '#score-you'), await text(page, '#score-cpu')];
    await page.reload();
    await page.clock.runFor(300);
    await expect(page.locator('.resume-card')).toBeVisible();
    await answer(page, 'Resume game');
    expect([await text(page, '#score-you'), await text(page, '#score-cpu')]).toEqual(before);
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toContainText('count as a loss');
    await answer(page, 'New game');
    await expect(page.locator('#record')).toHaveText('0 wins · 1 loss');
  });

  test('R rolls, 1–5 keep, S stands; Roll keeps focus (DP8, DP15)', async ({ page }) => {
    await open(page, 'dice-poker', DP);
    await page.focus('#roll');
    await page.keyboard.press('Enter');
    await tick(page, 1200);
    expect(await page.evaluate(() => document.activeElement.id)).toBe('roll');
    await page.keyboard.press('2');
    await expect(page.locator('#dp-dice0 .die').nth(1)).toHaveAttribute('aria-label', /^Your die 2: \d, kept$/);
    await expect(page.locator('#stand')).toBeVisible();
    await page.keyboard.press('s');
    await tick(page, 300);
    await expect(page.locator('#status')).toContainText('Computer');
  });

  test('game length can be 3, 5 or 7 rounds (DP13)', async ({ page }) => {
    await open(page, 'dice-poker', DP);
    await page.click('[data-target="5"]');
    await expect(page.locator('#dp-target-note')).toContainText('First to 5');
    await page.reload();
    await page.clock.runFor(300);
    await expect(page.locator('[data-target="5"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('Hard stands when already ahead and works out its keep otherwise (DP14)', async ({ page }) => {
    await open(page, 'dice-poker', DP);
    const r = await page.evaluate(async () => {
      const m = await import('/assets/js/dice-poker.js');
      return [
        m.bestKeep([6, 6, 6, 2, 3], m.handValue([5, 5, 5, 4, 1])).keep,
        m.bestKeep([2, 2, 3, 4, 6], m.handValue([6, 6, 6, 4, 4])).keep,
        m.bestKeep([4, 4, 1, 3, 6], null).keep,
      ];
    });
    expect(r[0]).toEqual([true, true, true, true, true]);
    expect(r[1].every(Boolean)).toBeFalsy();
    expect(r[2]).toEqual([true, true, false, false, false]);
  });
});

test.describe('Ship, Captain and Crew', () => {
  const SC = { 'bgs-scc-opp': 'cpu', 'bgs-scc-level': 'medium', 'bgs-scc-starter': 1 };
  const CPU_FIRST = { ...SC, 'bgs-scc-starter': 0 };
  const logStatus = (page) => page.evaluate(() => {
    window.__st = [];
    new MutationObserver(() => window.__st.push(document.getElementById('status').textContent)).observe(document.getElementById('status'), { childList: true, characterData: true, subtree: true });
  });
  // play your turn: roll until it's over (keeping any cargo on the last roll)
  const playTurn = async (page) => {
    for (let i = 0; i < 3; i++) {
      if ((await page.locator('#rolls').textContent()).startsWith('0') || !(await page.locator('#roll').getAttribute('aria-disabled')).startsWith('f')) break;
      await page.click('#roll'); await tick(page, 1500);
    }
    await tick(page, 1200);
  };

  for (const delay of [100, 900, 1800, 2700, 3600, 4500]) test(`changing level ${delay} ms into the computer's turn starts a clean game (SC1, SC6)`, async ({ page }) => {
    const errors = await open(page, 'ship-captain-crew', CPU_FIRST);
    await tick(page, delay);
    await page.click('[data-level="hard"]');
    if (await page.locator('.resume-card').isVisible()) await answer(page, 'New game');
    await tick(page, 8000);
    await expect(page.locator('#status')).toHaveText('Your turn: roll');
    await expect(page.locator('#rolls')).toHaveText('3 rolls left');
    expect([await text(page, '#score-you'), await text(page, '#score-cpu')]).toEqual(['0', '0']);
    expect(errors).toEqual([]);
  });

  test('the round stays on the board until Next round, and New game then starts clean (SC2, SC5, SC12)', async ({ page }) => {
    await open(page, 'ship-captain-crew', SC);
    await playTurn(page);
    await tick(page, 15000);   // the computer's turn
    await expect(page.locator('#roll-text')).toHaveText('Next round');
    await expect(page.locator('#res0 span')).not.toHaveText('–');
    await expect(page.locator('#res1 span')).not.toHaveText('–');
    await page.click('#new-game');
    await answer(page, 'New game');
    await tick(page, 15000);
    await expect(page.locator('#status')).toContainText('Your turn');
    await expect(page.locator('#rolls')).toHaveText('3 rolls left');
  });

  test('"Computer has", dice and slots say their roles (SC8, SC15)', async ({ page }) => {
    await open(page, 'ship-captain-crew', CPU_FIRST);
    await logStatus(page);
    for (let i = 0; i < 20 && !(await text(page, '#status')).startsWith('Your'); i++) await tick(page, 1000);
    const log = await page.evaluate(() => window.__st);
    expect(log.some((s) => /Computer have|beat no crew/.test(s))).toBeFalsy();
    await page.click('#roll'); await tick(page, 1500);
    const labels = await page.locator('#scc-dice .die').evaluateAll((d) => d.map((b) => b.getAttribute('aria-label')));
    expect(labels.every((l) => /^Die showing \d/.test(l))).toBeTruthy();
    if (labels.some((l) => l.endsWith('ship'))) await expect(page.locator('[data-slot]').first()).toHaveAttribute('aria-label', 'Ship (6): found');
    else await expect(page.locator('[data-slot]').first()).toHaveAttribute('aria-label', 'Ship (6): still needed');
  });

  test('a reload offers to resume, and New game asks and counts a loss (SC3, SC4, SC11)', async ({ page }) => {
    await open(page, 'ship-captain-crew', SC);
    await playTurn(page);
    await tick(page, 15000);
    await expect(page.locator('#roll-text')).toHaveText('Next round');
    const before = [await text(page, '#score-you'), await text(page, '#score-cpu')];
    await page.reload();
    await page.clock.runFor(300);
    await expect(page.locator('.resume-card')).toBeVisible();
    await answer(page, 'Resume game');
    expect([await text(page, '#score-you'), await text(page, '#score-cpu')]).toEqual(before);
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toContainText('count as a loss');
    await answer(page, 'New game');
    await expect(page.locator('#record')).toHaveText('0 wins · 1 loss');
  });

  test('R rolls and Roll keeps focus (SC14)', async ({ page }) => {
    await open(page, 'ship-captain-crew', SC);
    await page.focus('#roll');
    await page.keyboard.press('r');
    await tick(page, 1500);
    await expect(page.locator('#rolls')).toHaveText('2 rolls left');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('roll');
  });

  test('second to play, Medium and Hard roll on until they are ahead (SC7)', async ({ page }) => {
    await open(page, 'ship-captain-crew', SC);
    const r = await page.evaluate(async () => {
      const { cpuStops } = await import('/assets/js/ship-captain-crew.js');
      return [cpuStops(10, 2, 11, 'hard'), cpuStops(10, 1, 11, 'medium'), cpuStops(9, 1, 8, 'medium'), cpuStops(10, 0, 11, 'hard'), cpuStops(9, 2, null, 'hard'), cpuStops(9, 1, null, 'hard')];
    });
    expect(r).toEqual([false, false, true, true, false, true]);
  });
});

test.describe('Shut the Box', () => {
  const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  test('a reload brings back the same tiles and unused roll, without counting another game (SB1)', async ({ page }) => {
    await open(page, 'shut-the-box', { 'bgs-box9-game': { open: ALL.filter((n) => n !== 9), roll: 7, vals: [3, 4] }, 'bgs-box9-stats': { played: 1, won: 0 } });
    await expect(page.locator('.sb-tile[data-n="9"]')).toHaveClass(/shut/);
    await expect(page.locator('#sb-roll-total')).toHaveText('7');
    await expect(page.locator('#status')).toContainText('You rolled 7');
    await page.reload(); await page.clock.runFor(300);
    await expect(page.locator('#sb-roll-total')).toHaveText('7');
    await expect(page.locator('#record')).toHaveText('0 of 1 boxes shut');
  });

  test('Undo reopens the tiles just shut, until the next roll (SB6)', async ({ page }) => {
    await open(page, 'shut-the-box', { 'bgs-box9-game': { open: ALL, roll: 7, vals: [3, 4] }, 'bgs-box9-stats': { played: 1, won: 0 } });
    await page.click('.sb-tile[data-n="7"]');
    await expect(page.locator('.sb-tile[data-n="7"]')).toHaveClass(/shut/);
    await page.click('#sb-undo');
    await expect(page.locator('.sb-tile[data-n="7"]')).not.toHaveClass(/shut/);
    await expect(page.locator('#sb-roll-total')).toHaveText('7');
    await page.keyboard.press('4'); await page.keyboard.press('3');
    await expect(page.locator('.sb-tile[data-n="4"]')).toHaveClass(/shut/);
    await page.keyboard.press('Shift+R');   // capital R rolls too (SB9)
    await tick(page, 1200);
    await expect(page.locator('#sb-undo')).toBeDisabled();
  });

  test('New game asks first (SB2)', async ({ page }) => {
    await open(page, 'shut-the-box', { 'bgs-box9-game': { open: ALL.filter((n) => n !== 9), roll: 0, vals: [4, 5] }, 'bgs-box9-stats': { played: 1, won: 0 } });
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toContainText('game not shut');
    await answer(page, 'Cancel');
    await expect(page.locator('.sb-tile[data-n="9"]')).toHaveClass(/shut/);
  });

  test('after a roll from the keyboard, focus moves to the tiles (SB8)', async ({ page }) => {
    await open(page, 'shut-the-box');
    await page.focus('#sb-roll');
    await page.keyboard.press('Enter');
    await tick(page, 1200);
    if ((await page.locator('#result').isHidden())) expect(await page.evaluate(() => document.activeElement.classList.contains('sb-tile'))).toBeTruthy();
  });

  test('O rolls one die once 7, 8 and 9 are shut (SB9)', async ({ page }) => {
    await open(page, 'shut-the-box', { 'bgs-box9-game': { open: [1, 2, 3, 4, 5, 6], roll: 0, vals: [4, 5] } });
    await expect(page.locator('#sb-one')).toBeEnabled();
    await page.keyboard.press('o');
    await tick(page, 1200);
    await expect(page.locator('#sb-dice .die:not([hidden])')).toHaveCount(1);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    test('tiles are at least 44 px wide, and the totals are on the board (SB3, SB5)', async ({ page }) => {
      await open(page, 'shut-the-box');
      const widths = await page.locator('.sb-tile').evaluateAll((t) => t.map((b) => b.getBoundingClientRect().width));
      expect(Math.min(...widths)).toBeGreaterThanOrEqual(44);
      const board = await page.locator('.sb-wrap').boundingBox();
      const stats = await page.locator('.sb-stats').boundingBox();
      expect(stats.y + stats.height).toBeLessThanOrEqual(board.y + board.height);
    });
  });
});

test.describe('Five Dice', () => {
  const CPU = { 'bgs-dice5-mode': 'cpu', 'bgs-dice5-level': 'hard' };
  const allBut = (skip, v = 0) => Object.fromEntries(['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'three', 'four', 'full', 'small', 'large', 'five', 'chance'].filter((k) => !skip.includes(k)).map((k) => [k, v]));
  // every die lands on 1
  const ones = (page) => page.addInitScript(() => { Math.random = () => 0; });
  const diceShown = (page) => page.locator('#tray .die').evaluateAll((d) => d.map((b) => b.getAttribute('aria-label')));

  test('R during the computer\'s turn leaves its dice alone (FD1)', async ({ page }) => {
    await open(page, 'five-dice', { ...CPU, 'bgs-dice5-game': { mode: 'cpu', cards: [{ ones: 3 }, {}], turn: 1, dice: [1, 2, 3, 4, 6], held: [], rollsLeft: 2 } });
    const before = await diceShown(page);
    await page.keyboard.press('r');
    await tick(page, 100);
    expect(await diceShown(page)).toEqual(before);
  });

  test('New game during the computer\'s turn asks, and starts one clean game (FD2, FD8, FD18)', async ({ page }) => {
    const errors = await open(page, 'five-dice', { ...CPU, 'bgs-dice5-game': { mode: 'cpu', cards: [{ ones: 3 }, {}], turn: 1, dice: [1, 2, 3, 4, 6], held: [], rollsLeft: 2 } });
    await tick(page, 900);
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toContainText('count as a loss');
    await answer(page, 'New game');
    await tick(page, 8000);
    await expect(page.locator('#status')).toHaveText('Your turn: roll the dice');
    await expect(page.locator('#rolls-left')).toHaveText('3 rolls this turn');
    expect(await text(page, '#score-cpu')).toBe('0');
    expect(errors).toEqual([]);
  });

  test('a tie with the computer is recorded as a draw (FD3)', async ({ page }) => {
    await ones(page);
    await open(page, 'five-dice', { ...CPU, 'bgs-dice5-stats': { played: 1, won: 0, drawn: 0 }, 'bgs-dice5-game': { mode: 'cpu', cards: [allBut(['chance']), { ...allBut([]), chance: 5 }], turn: 0, dice: [0, 0, 0, 0, 0], held: [], rollsLeft: 3 } });
    // the computer has 5; your Chance of five 1s makes 5 too
    await page.click('#roll'); await tick(page, 800);
    await page.click('.box[data-box="chance"][data-p="0"]');
    await tick(page, 300);
    await expect(page.locator('#record')).toContainText('0 wins · 0 losses · 1 draw');
  });

  test('a 0 takes a second tap; Solo games stay out of the computer record, and Undo takes a score back (FD4, FD19)', async ({ page }) => {
    await ones(page);
    await open(page, 'five-dice', { 'bgs-dice5-mode': 'solo', 'bgs-dice5-stats': { played: 2, won: 1 } });
    await page.click('#roll'); await tick(page, 800);
    const twos = page.locator('.box[data-box="twos"][data-p="0"]');
    await twos.click();
    await expect(twos).toHaveText('0?');
    await expect(page.locator('#status')).toContainText('again to score 0');
    await page.locator('.box[data-box="ones"][data-p="0"]').click();
    await expect(page.locator('.box[data-box="ones"][data-p="0"]')).toHaveText('5');
    await page.click('#undo');
    await expect(page.locator('.box[data-box="ones"][data-p="0"]')).toHaveClass(/maybe/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bgs-dice5-stats')).played)).toBe(2);
  });

  test('a second Five of a kind earns 100 and works as a joker (FD9)', async ({ page }) => {
    await ones(page);
    await open(page, 'five-dice', { 'bgs-dice5-mode': 'solo', 'bgs-dice5-game': { mode: 'solo', cards: [{ five: 50 }], turn: 0, dice: [0, 0, 0, 0, 0], held: [], rollsLeft: 3 } });
    await page.click('#roll'); await tick(page, 800);
    await expect(page.locator('.box[data-box="large"][data-p="0"]')).toHaveText('40');
    await page.locator('.box[data-box="large"][data-p="0"]').click();
    await expect(page.locator('[data-extra="0"]')).toHaveText('100');
    await expect(page.locator('[data-total="0"]')).toHaveText('190');
  });

  test('scoring from the keyboard puts focus back on Roll; Player 2 isn\'t in computer red (FD15, FD23)', async ({ page }) => {
    await open(page, 'five-dice', { 'bgs-dice5-mode': 'friend' });
    await page.click('#roll'); await tick(page, 800);
    await page.locator('.box[data-box="chance"][data-p="0"]').focus();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('roll');
    await expect(page.locator('#status')).toContainText('Player 2');
    await expect(page.locator('#status')).not.toHaveClass(/cpu/);
  });

  test('the computer says what it rolled and kept (FD24)', async ({ page }) => {
    await open(page, 'five-dice', { ...CPU, 'bgs-dice5-game': { mode: 'cpu', cards: [{ ones: 3 }, {}], turn: 1, dice: [0, 0, 0, 0, 0], held: [], rollsLeft: 3 } });
    await page.evaluate(() => {
      window.__st = [];
      new MutationObserver(() => window.__st.push(document.getElementById('status').textContent)).observe(document.getElementById('status'), { childList: true, characterData: true, subtree: true });
    });
    for (let i = 0; i < 20 && !(await text(page, '#status')).startsWith('Your'); i++) await tick(page, 1000);
    const log = await page.evaluate(() => window.__st);
    expect(log.some((s) => /^Computer rolled \d \d \d \d \d$/.test(s))).toBeTruthy();
    expect(log.some((s) => /^Computer scores \d+ for /.test(s))).toBeTruthy();
  });
});

test.describe('Liar\'s Dice', () => {
  const LD = { 'bgs-liars-seats': 3, 'bgs-liars-level': 'medium' };
  // a saved game: your turn, Mei bid 3 × 4s
  const SAVED = { seats: 3, counts: [4, 5, 3, 5], hands: [[1, 2, 4, 4], [2, 3, 3, 5, 6], [4, 4, 6], [1, 2, 3, 5, 6]], turn: 0, bid: { q: 3, f: 4, by: 3 }, log: ['Mei: 3 × 4s'], revealed: false, pending: null, lastBid: [null, null, null, { q: 3, f: 4 }], result: '' };
  const mine = (page) => page.locator('#ld-mine .die:not([hidden])').evaluateAll((d) => d.map((b) => b.getAttribute('aria-label')));

  test('a reload offers to resume with the same dice and bid (LD1)', async ({ page }) => {
    await open(page, 'liars-dice', { ...LD, 'bgs-liars-game': SAVED });
    await expect(page.locator('.resume-card')).toBeVisible();
    await answer(page, 'Resume game');
    expect((await mine(page)).length).toBe(4);
    await expect(page.locator('#ld-bid')).toContainText('by Mei');
    await expect(page.locator('#ld-total')).toHaveText('17');
    await expect(page.locator('.ld-seat').nth(2)).toHaveAttribute('aria-label', /^Mei, 5 dice, last bid 3 × 4s/);   // LD10
  });

  test('New game asks and counts a loss, even while a computer thinks (LD2, LD3)', async ({ page }) => {
    await open(page, 'liars-dice', { ...LD, 'bgs-liars-game': SAVED });
    await answer(page, 'Resume game');
    await page.click('[data-face="5"]');
    await page.click('#do-bid');   // 3 × 5s; Rosa thinks
    await tick(page, 200);
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toContainText('count as a loss');
    await answer(page, 'New game');
    await expect(page.locator('#record')).toHaveText('0 wins · 1 loss');
    await expect(page.locator('#ld-total')).toHaveText('20');
  });

  test('"You call … a liar!", and the reveal stays until Next round with your matches marked (LD4, LD8)', async ({ page }) => {
    await open(page, 'liars-dice', { ...LD, 'bgs-liars-game': SAVED });
    await answer(page, 'Resume game');
    await page.evaluate(() => {
      window.__st = [];
      new MutationObserver(() => window.__st.push([document.getElementById('status').textContent, document.getElementById('status').className])).observe(document.getElementById('status'), { childList: true, characterData: true, subtree: true, attributes: true });
    });
    await page.keyboard.press('l');
    await tick(page, 1200);
    const log = await page.evaluate(() => window.__st);
    const call = log.find(([t]) => t.includes('a liar'));
    expect(call[0]).toBe('You call Mei a liar!');
    expect(call[1]).not.toMatch(/cpu/);
    await expect(page.locator('#bid-text')).toHaveText('Next round');
    await tick(page, 10000);
    await expect(page.locator('#bid-text')).toHaveText('Next round');
    await expect(page.locator('#ld-mine .die.hit')).toHaveCount(3);   // 1, 4, 4
    await expect(page.locator('#ld-result')).toContainText('= ');
    await page.keyboard.press('n');
    await expect(page.locator('#bid-text')).toHaveText('Bid');
  });

  test('keys set the bid and Enter bids; focus is on Bid when your turn comes (LD9)', async ({ page }) => {
    await open(page, 'liars-dice', { ...LD, 'bgs-liars-game': SAVED });
    await answer(page, 'Resume game');
    await page.keyboard.press('6');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('#qty')).toHaveText('4');
    await page.keyboard.press('Enter');
    await expect(page.locator('#ld-bid')).toContainText('by You');
    await expect(page.locator('#ld-bid > b')).toHaveText('4');
    for (let i = 0; i < 30 && !(await text(page, '#status')).startsWith('Your') && !(await text(page, '#status')).includes('Raise'); i++) await tick(page, 1000);
    if (!(await page.locator('#bid-text').textContent()).startsWith('Next')) expect(await page.evaluate(() => document.activeElement.id)).toBe('do-bid');
  });
});

test.describe('Snakes and Ladders', () => {
  const SL = { 'bgs-snakes-opp': 'cpu', 'bgs-snakes-n': 2 };
  const squares = (page) => page.locator('#sl-players span').allTextContents();

  test('New game straight after your move leaves both counters on 1 and Roll waiting (SL1, SL4, SL5)', async ({ page }) => {
    for (const delay of [50, 400, 900]) {
      await seeded(page, 11);
      const errors = await open(page, 'snakes-and-ladders', SL);
      await page.click('#roll');
      await tick(page, 2500 + delay);   // your move, then into the computer's
      await page.click('#new-game');
      await answer(page, 'New game');
      await tick(page, 6000);
      expect(await squares(page)).toEqual(['Square 1', 'Square 1']);
      await expect(page.locator('#status')).toHaveText('Your turn: roll');
      expect(errors).toEqual([]);
    }
  });

  test('a reload offers to resume, and New game asks and counts a loss (SL2, SL3)', async ({ page }) => {
    await open(page, 'snakes-and-ladders', { ...SL, 'bgs-snakes-game': { opp: 'cpu', n: 2, pos: [14, 30], turn: 0 } });
    await expect(page.locator('.resume-card')).toContainText('You on 14, Computer on 30');
    await answer(page, 'Resume game');
    expect(await squares(page)).toEqual(['Square 14', 'Square 30']);
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toContainText('count as a loss');
    await answer(page, 'New game');
    await expect(page.locator('#record')).toHaveText('0 wins · 1 loss');
  });

  test('the board is a checkerboard, counters are labelled, and the layout is described (SL6, SL8, SL12)', async ({ page }) => {
    await open(page, 'snakes-and-ladders', { ...SL, 'bgs-snakes-n': 4 });
    const bad = await page.evaluate(() => {
      const cls = {};
      document.querySelectorAll('#sl-board > rect[width="10"]').forEach((r) => { cls[r.getAttribute('x') + ',' + r.getAttribute('y')] = r.getAttribute('class'); });
      let n = 0;
      for (const [k, c] of Object.entries(cls)) {
        const [x, y] = k.split(',').map(Number);
        const right = cls[(x + 10) + ',' + y], down = cls[x + ',' + (y + 10)];
        if ((c === 'sq1' || c === 'sq2') && ((right === c) || (down === c))) n++;
      }
      return n;
    });
    expect(bad).toBe(0);
    await expect(page.locator('#sl-tokens .pl')).toHaveText(['C1', 'C2', 'C3', 'Y']);
    const fills = await page.locator('#sl-tokens .pb').evaluateAll((p) => p.map((e) => getComputedStyle(e).fill));
    expect(new Set(fills).size).toBe(4);
    await expect(page.locator('#sl-layout')).toContainText('Ladders: 3 to 22');
  });

  test('messages say the square; R works with a button focused and in capitals (SL10, SL11)', async ({ page }) => {
    await seeded(page, 5);
    await open(page, 'snakes-and-ladders', { ...SL, 'bgs-snakes-opp': 'friend' });
    await page.focus('#new-game');
    await page.keyboard.press('Shift+R');
    await tick(page, 3000);
    await expect(page.locator('#status')).toContainText(/Player 1 rolled \d.*(square \d+|from \d+ to \d+)/);
  });
});

test.describe('Backgammon', () => {
  // animations off: the checkers' slides run on real time, not the test's clock
  const BG = { 'bgs-backgammon-opp': 'cpu', 'bgs-backgammon-level': 'hard', 'bgs-anim': 'off' };
  const START = { pts: [-2, 0, 0, 0, 0, 5, 0, 3, 0, 0, 0, -5, 5, 0, 0, 0, -3, 0, -5, 0, 0, 0, 0, 2], bar: [0, 0], off: [0, 0] };
  const key = (page, p) => page.evaluate((q) => document.querySelector('#bg-keys button[data-p="' + q + '"]').click(), String(p));
  const pipText = async (page) => [await text(page, '#score-you'), await text(page, '#score-cpu')];

  for (const delay of [100, 700, 1400, 2200]) test(`New game ${delay} ms into the computer's turn starts one clean game (BG1, BG5, BG8)`, async ({ page }) => {
    const errors = await open(page, 'backgammon', { ...BG, 'bgs-bg-game': { opp: 'cpu', st: START, turn: 1, dice: null } });
    await answer(page, 'Resume game');
    await tick(page, delay);
    await page.click('#new-game');
    await answer(page, 'New game');
    await tick(page, 6000);
    expect(await pipText(page)).toEqual(['Pips 167', 'Pips 167']);
    await expect(page.locator('#roll-text')).toHaveText('Roll to start');
    expect(errors).toEqual([]);
  });

  test('a reload keeps the dice of the roll, from the start of the turn (BG2)', async ({ page }) => {
    await open(page, 'backgammon', { ...BG, 'bgs-bg-game': { opp: 'cpu', st: START, turn: 0, dice: [3, 1] } });
    await answer(page, 'Resume game');
    await expect(page.locator('#bg-dice .die').first()).toHaveAttribute('aria-label', /showing 3/);
    await key(page, 7); await key(page, 4);   // 8 → 5
    await tick(page, 800);
    await page.reload(); await page.clock.runFor(300);
    await answer(page, 'Resume game');
    await expect(page.locator('#bg-dice .die').first()).toHaveAttribute('aria-label', /showing 3/);
    await expect(page.locator('#bg-dice .die').nth(1)).toHaveAttribute('aria-label', /showing 1/);
    expect(await pipText(page)).toEqual(['Pips 167', 'Pips 167']);
  });

  test('Done ends the turn, and Undo takes back one move at a time (BG13, BG14)', async ({ page }) => {
    await open(page, 'backgammon', { ...BG, 'bgs-bg-game': { opp: 'cpu', st: START, turn: 0, dice: [3, 1] } });
    await answer(page, 'Resume game');
    await key(page, 7); await key(page, 4); await tick(page, 800);   // 8 → 5
    await key(page, 5); await key(page, 4); await tick(page, 800);   // 6 → 5
    await expect(page.locator('#roll-text')).toHaveText('Done');
    await tick(page, 3000);
    await expect(page.locator('#roll-text')).toHaveText('Done');   // it waits for you
    await page.click('#undo');
    await expect(page.locator('#roll-text')).toHaveText('Roll');
    await expect(page.locator('#score-you')).toHaveText('Pips 164');   // the 3 is still played
    await key(page, 5); await key(page, 4); await tick(page, 800);
    await page.keyboard.press('d');
    await expect(page.locator('#status')).toContainText('Computer');
  });

  test('New game asks and counts a loss; the opening roll decides who starts (BG4, BG6)', async ({ page }) => {
    await open(page, 'backgammon', { ...BG, 'bgs-bg-game': { opp: 'cpu', st: START, turn: 0, dice: null } });
    await answer(page, 'Resume game');
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toContainText('count as a loss');
    await answer(page, 'New game');
    await expect(page.locator('#record')).toHaveText('0 wins · 1 loss');
    await page.click('#roll');
    await tick(page, 3000);
    // one die each, then the higher plays both (the computer may already have moved)
    await expect(page.locator('#bg-log li').first()).toHaveText(/^Opening: You \d, Computer \d$/);
    await expect(page.locator('#roll-text')).not.toHaveText('Roll to start');
  });

  test('the board can be played from the keyboard, and Ivory isn\'t in computer red (BG12, BG17)', async ({ page }) => {
    await open(page, 'backgammon', { ...BG, 'bgs-backgammon-opp': 'friend', 'bgs-bg-game': { opp: 'friend', st: START, turn: 0, dice: [3, 1] } });
    await answer(page, 'Resume game');
    await page.locator('#bg-keys button[tabindex="0"]').focus();
    // from point 13 (top left) go down to the bottom row and right to point 8
    await page.keyboard.press('ArrowDown');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    await expect(page.locator('#bg-keys button[tabindex="0"]')).toHaveAttribute('aria-label', /^Point 8, 3 Gold checkers, can move/);
    await page.keyboard.press('Enter');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');   // past the bar to point 5
    await expect(page.locator('#bg-keys button[tabindex="0"]')).toHaveAttribute('aria-label', /^Point 5, .*move here/);
    await page.keyboard.press('Enter');
    await tick(page, 800);
    await expect(page.locator('#score-you')).toHaveText('Pips 164');
    await key(page, 5); await key(page, 4); await tick(page, 800);
    await page.click('#roll');   // Done
    await expect(page.locator('#status')).toContainText('Ivory');
    await expect(page.locator('#status')).not.toHaveClass(/cpu/);
  });

  test('the computer\'s moves are described and listed (BG18)', async ({ page }) => {
    await open(page, 'backgammon', { ...BG, 'bgs-bg-game': { opp: 'cpu', st: START, turn: 1, dice: [6, 5] } });
    await answer(page, 'Resume game');
    await page.evaluate(() => {
      window.__st = [];
      new MutationObserver(() => window.__st.push(document.getElementById('status').textContent)).observe(document.getElementById('status'), { childList: true, characterData: true, subtree: true });
    });
    await tick(page, 8000);
    const log = await page.evaluate(() => window.__st);
    expect(log.some((s) => /^Computer (moved|entered|bore)/.test(s))).toBeTruthy();
    await expect(page.locator('#bg-log li').first()).toContainText('Computer 6-5');
  });
});

test.describe('Ludo', () => {
  const LU = { 'bgs-ludo-opp': 'cpu', 'bgs-ludo-n': 4, 'bgs-anim': 'off' };
  const BASE = [[-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]];
  const fixed = (page, r) => page.addInitScript((x) => { Math.random = () => x; }, r);   // every roll the same
  const inBase = (page) => page.locator('#lu-tokens .tok[aria-label*="in base"]').count();

  for (const delay of [100, 700, 1300]) test(`New game ${delay} ms into a computer's turn starts one clean game (LU1, LU5, LU6)`, async ({ page }) => {
    const errors = await open(page, 'ludo', { ...LU, 'bgs-ludo-game': { opp: 'cpu', n: 4, tokens: [[5, -1, -1, -1], [3, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1]], turn: 1, sixes: 0 } });
    await answer(page, 'Resume game');
    await tick(page, delay);
    await page.click('#new-game');
    await answer(page, 'New game');
    await tick(page, 5000);
    expect(await inBase(page)).toBe(16);
    await expect(page.locator('#status')).toHaveText('Your turn: roll. A 6 brings a counter out');
    expect(errors).toEqual([]);
  });

  test('a reload offers to resume, and New game asks and counts a loss (LU2, LU3)', async ({ page }) => {
    await open(page, 'ludo', { ...LU, 'bgs-ludo-game': { opp: 'cpu', n: 4, tokens: [[12, 56, -1, -1], [3, -1, -1, -1], BASE[2], BASE[3]], turn: 0, sixes: 0 } });
    await expect(page.locator('.resume-card')).toContainText('You 1/4 home');
    await answer(page, 'Resume game');
    expect(await inBase(page)).toBe(13);
    await page.click('#new-game');
    await expect(page.locator('.resume-card')).toContainText('count as a loss');
    await answer(page, 'New game');
    await expect(page.locator('#record')).toHaveText('0 wins · 1 loss');
  });

  test('friends mode names the colour that starts; a 6 with everyone in base moves without asking (LU4, LU11)', async ({ page }) => {
    await fixed(page, 0.99);   // 6s
    await open(page, 'ludo', { ...LU, 'bgs-ludo-opp': 'friend' });
    await expect(page.locator('#status')).toContainText('Blue’s turn');
    await page.click('#roll');
    await tick(page, 1500);
    expect(await page.locator('#lu-tokens .tok[aria-label^="Blue"][aria-label*="in base"]').count()).toBe(3);
  });

  test('keyboard: focus moves to your counters after a roll, and labels say where they are (LU14, LU15)', async ({ page }) => {
    await fixed(page, 0.5);   // 4s
    await open(page, 'ludo', { ...LU, 'bgs-ludo-game': { opp: 'cpu', n: 4, tokens: [[10, 20, -1, -1], BASE[1], BASE[2], BASE[3]], turn: 0, sixes: 0 } });
    await answer(page, 'Resume game');
    await page.focus('#roll');
    await page.keyboard.press('Shift+R');
    await tick(page, 1000);
    await page.focus('#roll');
    expect(await page.locator('#lu-tokens .tok.can').count()).toBe(2);
    await page.locator('#lu-tokens .tok.can').first().focus();
    await expect(page.locator('#lu-tokens .tok.can').first()).toHaveAttribute('aria-label', /squares from home, can move/);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await tick(page, 1500);
    // one of your counters (on 10 or 20) moved 4 squares
    const blue = await page.locator('#lu-tokens .tok[aria-label^="Blue"]').evaluateAll((t) => t.map((e) => e.getAttribute('aria-label')).join(' | '));
    expect(blue).toMatch(/(42|32) squares from home/);
  });

  test('counters waiting in base sit in the middle of their yard', async ({ page }) => {
    await open(page, 'ludo', LU);
    const off = await page.evaluate(() => {
      const yards = [...document.querySelectorAll('#lu-board .yard')].map((y) => y.getBoundingClientRect());
      const toks = [...document.querySelectorAll('#lu-tokens .tok .pw')].map((t) => t.getBoundingClientRect());
      return yards.map((y, i) => {
        const m = toks.slice(i * 4, i * 4 + 4);
        const cx = (Math.min(...m.map((t) => t.left)) + Math.max(...m.map((t) => t.right))) / 2, cy = (Math.min(...m.map((t) => t.top)) + Math.max(...m.map((t) => t.bottom))) / 2;
        return Math.max(Math.abs(cx - (y.left + y.width / 2)), Math.abs(cy - (y.top + y.height / 2)));
      });
    });
    off.forEach((d) => expect(d).toBeLessThan(1));
  });

  test('the computers\' moves are announced, and the end shows the standings (LU12, LU16)', async ({ page }) => {
    await fixed(page, 0);   // 1s
    await open(page, 'ludo', { ...LU, 'bgs-ludo-n': 2, 'bgs-ludo-game': { opp: 'cpu', n: 2, tokens: [[56, 56, 56, 55], [56, 56, 40, 3]], turn: 1, sixes: 0 } });
    await answer(page, 'Resume game');
    await page.evaluate(() => {
      window.__st = [];
      new MutationObserver(() => window.__st.push(document.getElementById('status').textContent)).observe(document.getElementById('status'), { childList: true, characterData: true, subtree: true });
    });
    await tick(page, 3000);
    const log = await page.evaluate(() => window.__st);
    expect(log.some((s) => /^Yellow rolled 1: moved a counter 1 squares?/.test(s))).toBeTruthy();
    await page.click('#roll');
    await tick(page, 2000);
    await expect(page.locator('#result-sub')).toContainText('1. You (4 home) · 2. Yellow (2 home)');
  });
});
