// Hints in Solitaire, Spider and FreeCell follow one winning line to the end; results that say the right thing.
import { test, expect } from '@playwright/test';

test.beforeEach(({ page }) => page.addInitScript(() => {
  localStorage.setItem('bgs-consent', '"no"');
  localStorage.setItem('bgs-anim', '"off"');
}));
const dealt = (page) => expect(page.locator('#area[data-dealt="0"]')).toHaveCount(0, { timeout: 60000 });

// Press Hint, then tap the card it lights; until the game is won. Returns the number of hints.
async function followHints(page, { result, moved, max = 900 }) {
  for (let n = 0; n < max; n++) {
    if (await page.evaluate((r) => !document.querySelector(r).hidden, result)) return n;
    const r = await page.evaluate(async ({ moved, result }) => {
      const $ = (id) => document.getElementById(id);
      const wait = (ms) => new Promise((f) => setTimeout(f, ms));
      const at = () => document.querySelector(moved).textContent;
      document.querySelectorAll('.hinted').forEach((e) => e.classList.remove('hinted'));
      $('status').textContent = '';
      $('hint').click();
      for (let i = 0; i < 2000 && !/^(Hint|No|The|Try)/.test($('status').textContent); i++) await wait(5);
      const runs = $('runs')?.textContent, say = $('status').textContent, lit = [...document.querySelectorAll('.hinted')], was = at();
      const fail = (why) => ({ bad: why + ': "' + say + '" ' + lit.map((e) => e.getAttribute('aria-label') || e.className).join(' / ') });
      if (!lit.length) return fail('no move lit');
      if (/deck|deal a new row/.test(say)) {
        lit[0].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
        lit[0].click();
        return at() === was ? fail('the deck did nothing') : {};
      }
      if (lit.length !== 2) return fail('not a card and a place');
      if (lit.some((e) => e.classList.contains('back'))) return fail('a face-down card is lit');
      // which of the two moves: onto a place, the card; in a column, the lower card; up a suit, the higher one
      const RANKS = ['Ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King'];
      const read = (e) => { const m = e.classList.contains('pc') && (e.getAttribute('aria-label') || '').match(/^(\w+) of (\w+)/); return m ? { r: RANKS.indexOf(m[1]), s: m[2] } : null; };
      const [x, y] = lit.map(read), up = x && y && x.s === y.s && !location.pathname.includes('spider');
      const [a, b] = !y || (x && (up ? x.r > y.r : x.r < y.r)) ? lit : [lit[1], lit[0]];
      a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }));
      a.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 }));
      a.click();
      // a tap on the lit card takes it to the lit place (left: the column, or the pile), unless it finished a run
      if (at() !== was && $('runs')?.textContent === runs && !location.pathname.includes('freecell') && Math.abs(parseFloat(a.style.left) - parseFloat(b.style.left)) > 1) return fail('went somewhere else');
      return at() === was ? fail('cannot be played') : {};
    }, { moved, result });
    expect(r.bad, 'hint ' + (n + 1)).toBeUndefined();
  }
  throw new Error('not won after ' + max + ' hints');
}

for (const [level, draw] of [['easy', 1], ['hard', 1], ['medium', 3]]) {
  test(`Solitaire ${level}, Draw ${draw}: every hint can be played, and they win the game`, async ({ page }) => {
    test.setTimeout(180000);
    await page.addInitScript(([l, d]) => { localStorage.setItem('bgs-sol-level', JSON.stringify(l)); localStorage.setItem('bgs-sol-draw', JSON.stringify(d)); }, [level, draw]);
    await page.goto('/play/solitaire');
    await dealt(page);
    await followHints(page, { result: '#sol-result', moved: '#moves' });
  });
}

test('the winning lines never repeat a position, so hints can’t go in circles', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/play/solitaire');
  const r = await page.evaluate(async () => {
    const K = await import('/assets/js/klondike-solver.js');
    const E = await import('/assets/js/solitaire-engine.js');
    const P = await import('/assets/js/spider-solver.js');
    const { BANK } = await import('/assets/js/spider-bank.js');
    const out = [];
    const note = (name, L) => out.push([name, L.win, L.steps.length > 0 && new Set(L.steps.map((s) => s[0])).size === L.steps.length]);
    for (const draw of [1, 3]) for (const l of ['easy', 'hard']) note('klondike ' + l + draw, K.line(E.deal(K.seededRandom(K.findDeal(l, draw)), draw), { cap: 15000 }));
    for (const k in BANK) note('spider ' + k, P.line(P.dealFrom(Array.from(atob(BANK[k][0]), (c) => c.charCodeAt(0))), { suits: +k[0], cap: 15000 }));
    return out;
  });
  expect(r.length).toBeGreaterThan(6);
  for (const [name, win, once] of r) { expect(win, name).toBe(true); expect(once, name + ' repeats a position').toBe(true); }
});

test('a Solitaire hint sends a safe card up first when the way to win needs it', async ({ page }) => {
  await page.goto('/play/solitaire');
  const first = await page.evaluate(async () => {
    const K = await import('/assets/js/klondike-solver.js');
    // the A♠ covers the 2♠: the first step is the Ace, not the 2
    const up = (...c) => c.map((x) => ({ c: x, up: true }));
    const rest = (s, from) => Array.from({ length: 13 - from }, (_, i) => s * 13 + 12 - i);
    const tab = [[{ c: 1, up: false }, { c: 0, up: true }], up(...rest(0, 2)), up(...rest(1, 0)), up(...rest(2, 0)), up(...rest(3, 0)), [], []];
    return K.line({ stock: [], waste: [], found: [[], [], [], []], tab, draw: 1 }).steps[0][1];
  });
  expect(first).toEqual({ card: 0, to: 'found' });
});

test('Spider, 4 suits: hints win the game, also after a reload', async ({ page }) => {
  test.setTimeout(240000);
  await page.addInitScript(() => { if (!localStorage.getItem('bgs-spider-level')) { localStorage.setItem('bgs-spider-level', '"hard"'); localStorage.setItem('bgs-spider-deal-level', '"easy"'); } });
  await page.goto('/play/spider');
  await dealt(page);
  await followHints(page, { result: '#result', moved: '#moves', max: 12 }).catch((e) => { if (!/not won after/.test(e.message)) throw e; });
  await page.reload();
  await expect(page.locator('#moves')).toHaveText('12');
  await followHints(page, { result: '#result', moved: '#moves' });
});

test('FreeCell: hints win the game', async ({ page }) => {
  test.setTimeout(180000);
  await page.addInitScript(() => localStorage.setItem('bgs-fc-level', '"hard"'));
  // the same Hard deal every time: about 3 in 100 take the solver longer than a hint may, and it then says so
  await page.addInitScript(() => { Math.random = () => 0.5; });
  await page.goto('/play/freecell');
  await followHints(page, { result: '#result', moved: '#moves' });
});

test('Golf: a first round with cards left is no trophy; a low score or a new best is', async ({ page }) => {
  // one card left to turn, a 2, and only 7s to 10s at the foot of the columns: the round ends with all 35 cards left
  const foot = [6, 7, 8, 9, 19, 20, 21], others = [...Array(52).keys()].filter((c) => c !== 1 && !foot.includes(c));
  const cols = foot.map((c, i) => others.slice(i * 4, i * 4 + 4).concat(c));
  const game = { S: { cols, stock: [1], waste: others.slice(28), wrap: false, level: 'classic' }, elapsed: 0, history: [] };
  for (const [low, text, fox] of [[null, 'Score: 35', /fox-three/], [36, 'New best score: 35', /fox-trophy/], [20, 'Score: 35', /fox-three/]]) {
    await page.goto('/about');
    await page.evaluate(([g, l]) => { localStorage.setItem('bgs-golf-game', JSON.stringify(g)); if (l == null) localStorage.removeItem('bgs-golf-low'); else localStorage.setItem('bgs-golf-low', String(l)); }, [game, low]);
    await page.goto('/play/golf');
    await page.evaluate(() => document.querySelector('#area .stock').click());
    await expect(page.locator('#result-text')).toHaveText(text);
    await expect(page.locator('#result-img')).toHaveAttribute('src', fox);
  }
});

test('TriPeaks and Pyramid: a lost deal suggests Undo only when Undo can help', async ({ page }) => {
  for (const g of ['tripeaks', 'pyramid']) {
    await page.addInitScript((k) => localStorage.setItem('bgs-' + k + '-level', '"hard"'), g);
    await page.goto('/play/' + g);
    await dealt(page);
    // turn cards without playing any until the deal is lost
    let say = '';
    // (a Hard deal can take seconds to find, so this waits for its cards, and goes by time, not by the number of taps)
    await expect(page.locator('#area .pc:not(.back)').first()).toBeVisible({ timeout: 60000 });
    for (const end = Date.now() + 40000; Date.now() < end && !/any more/.test(say);) {
      await page.evaluate(() => { document.querySelector('#area .stock').click(); document.getElementById('hint').click(); });
      await page.waitForTimeout(60);
      say = await page.locator('#status').textContent();
    }
    expect(say).toMatch(/can’t be cleared from here any more\. Start a new game, or play on/);
    await expect(page.locator('#undo')).toBeDisabled();
  }
});

test('Spades: with a nil from both partners the round line starts with yours', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bgs-spades-game', JSON.stringify({ v: 1, hands: [[1], [14], [2], [27]], bids: [0, 6, 0, 6], tricks: [0, 6, 0, 6], totals: [0, 0], bags: [0, 0], dealer: 3, phase: 'play', trick: [], turn: 1, broken: true, myBid: 0, history: [], seen: [], acted: true })));
  await page.goto('/play/spades');
  await expect(async () => {
    await page.evaluate(() => document.querySelector('#area .pc[tabindex="0"]')?.click());
    await expect(page.locator('#status')).toContainText(/^Your nil worked and North’s nil failed: /, { timeout: 200 });
  }).toPass({ timeout: 20000 });
});
