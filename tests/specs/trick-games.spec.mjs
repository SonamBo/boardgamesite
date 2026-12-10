// Spades and Hearts: computer opponents, tricks of four cards.
import { test, expect } from '@playwright/test';
import { open, drive } from './helpers.mjs';

// one Spades step: bid when asked (only once the prompt is up), play a random legal card, stop at the end of the round
const spadesStep = (fastBid) => {
  const $ = (id) => document.getElementById(id);
  const st = $('status').textContent;
  if (!$('next-round').hidden || !$('result').hidden) return 'done';
  if (!$('bid-box').hidden && (fastBid || /^How many/.test(st))) { $('bid-btn').click(); return 'bid'; }
  const legal = [...document.querySelectorAll('#area .pc[role=button]')];
  if (legal.length && /Your (turn|lead)|Lead the/.test(st)) {
    const c = legal[Math.floor(Math.random() * legal.length)];
    const name = c.getAttribute('aria-label');
    c.click();
    // count it only if the card really left your hand (it is no longer a playable card)
    if (![...document.querySelectorAll('#area .pc[role=button]')].some((x) => x.getAttribute('aria-label') === name)) window.__myPlays = (window.__myPlays || 0) + 1;
    return 'play';
  }
  return 'wait';
};
// how many cards you played yourself this round: 13 unless the computer played some for you
const myPlays = (page) => page.evaluate(() => { const n = window.__myPlays || 0; window.__myPlays = 0; return n; });
const tricksWon = (page) => page.evaluate(() =>
  [...document.querySelectorAll('#area *')].filter((e) => !e.children.length && /bid (\d+|nil) · won \d+/.test(e.textContent))
    .reduce((a, e) => a + Number(e.textContent.match(/won (\d+)/)[1]), 0));

test('Spades: a round of legal play wins exactly 13 tricks', async ({ page }) => {
  const errors = await open(page, 'spades');
  await drive(page, spadesStep, { arg: false });
  expect(await tricksWon(page)).toBe(13);
  expect(await myPlays(page)).toBe(13);
  expect(errors).toEqual([]);
});

test('Spades: bidding the moment the bid box appears keeps one game loop (audit issue 1)', async ({ page }) => {
  const errors = await open(page, 'spades');
  await drive(page, spadesStep, { arg: false });            // round 1: you bid first
  await myPlays(page);
  await page.evaluate(() => document.getElementById('next-round').click());
  // round 2: the computers bid first; click Bid as soon as the box shows, as a quick player would
  await drive(page, () => (document.getElementById('bid-box').hidden ? 'wait' : 'done'), { ms: 50 });
  await page.evaluate(() => document.getElementById('bid-btn').click());
  await drive(page, spadesStep, { arg: false });
  expect(await tricksWon(page)).toBe(13);
  expect(await myPlays(page)).toBe(13);   // with two loops running, the computer plays some of your cards
  expect(errors).toEqual([]);
});

const heartsStep = () => {
    const $ = (id) => document.getElementById(id);
    if (!$('next-round').hidden || !$('result').hidden) return 'done';
    const hand = [...document.querySelectorAll('#area .pc[role=button]')];
    if (!$('pass-btn').hidden) {
      const picked = [...document.querySelectorAll('#area .pc.sel, #area .pc.picked')];
      if (picked.length < 3 && hand.length) { hand.find((c) => !c.classList.contains('sel') && !c.classList.contains('picked')).click(); return 'pick'; }
      $('pass-btn').click(); return 'pass';
    }
    if (hand.length) { hand[Math.floor(Math.random() * hand.length)].click(); return 'play'; }
    return 'wait';
};

test('Hearts: a round with passing and legal play ends cleanly', async ({ page }) => {
  const errors = await open(page, 'hearts');
  await drive(page, heartsStep);
  expect(errors).toEqual([]);
});

for (const slug of ['spades', 'hearts']) {
  test(`${slug}: New game during the computer's turn starts one clean game`, async ({ page }) => {
    const errors = await open(page, slug);
    // let the computer players start, then press New game while one of them is "thinking"
    if (slug === 'spades') await page.evaluate(() => document.getElementById('bid-btn').click());   // you bid first
    else await drive(page, () => {   // pass 3 cards
      const btn = document.getElementById('pass-btn');
      if (btn.hidden) return 'done';
      const free = [...document.querySelectorAll('#area .pc[role=button]')].filter((c) => !c.classList.contains('sel') && !c.classList.contains('picked'));
      if (document.querySelectorAll('#area .pc.sel, #area .pc.picked').length < 3) free[0].click(); else btn.click();
      return 'pick';
    }, { ms: 100 });
    // wait until a computer player is "thinking" (it has just bid or passed), then press New game
    await drive(page, () => (/bids|received/i.test(document.getElementById('status').textContent) ? 'done' : 'wait'), { ms: 100 });
    await page.evaluate(() => document.getElementById('new-game').click());
    if (slug === 'spades') {
      await drive(page, spadesStep, { arg: false });
      expect(await tricksWon(page)).toBe(13);
      expect(await myPlays(page)).toBe(13);
    } else await drive(page, heartsStep);
    await page.clock.runFor(5000);
    expect(errors).toEqual([]);
  });
}

// Easy's slips (it plays its highest card about a third of the time) must still be legal play
test('Spades on Easy: a round of legal play wins exactly 13 tricks', async ({ page }) => {
  const errors = await open(page, 'spades');
  await page.click('[data-level="easy"]');
  await drive(page, spadesStep, { arg: false });
  expect(await tricksWon(page)).toBe(13);
  expect(errors).toEqual([]);
});
test('Hearts on Easy: a round with passing and legal play ends cleanly', async ({ page }) => {
  const errors = await open(page, 'hearts');
  await page.click('[data-level="easy"]');
  await drive(page, heartsStep);
  expect(errors).toEqual([]);
});
test('Hearts on Hard: a round with passing and legal play ends cleanly', async ({ page }) => {
  const errors = await open(page, 'hearts');
  await page.click('[data-level="hard"]');
  await drive(page, heartsStep);
  expect(errors).toEqual([]);
});
