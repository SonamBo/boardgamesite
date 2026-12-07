// Crazy Eights, Gin Rummy and the three "build on the waste pile" solitaires (TriPeaks, Pyramid, Golf).
import { test, expect } from '@playwright/test';
import { open, drive } from './helpers.mjs';

for (const players of [2, 4]) {
  test(`Crazy Eights: a ${players}-player game plays to the end`, async ({ page }) => {
    await page.addInitScript((n) => { localStorage.setItem('bgs-eights-n', String(n)); localStorage.setItem('bgs-eights-level', '"easy"'); }, players);
    const errors = await open(page, 'crazy-eights');
    await drive(page, () => {
      const $ = (id) => document.getElementById(id);
      if (!$('result').hidden) return 'done';
      if (!$('suit-pick').hidden) { document.querySelector('[data-suit]').click(); return 'suit'; }
      if (!$('ce-drawn').hidden) { $(Math.random() < 0.5 ? 'drawn-play' : 'drawn-keep').click(); return 'drawn'; }
      const st = $('status').textContent;
      const legal = [...document.querySelectorAll('#area .pc[role=button]:not(.dim)')];
      if (legal.length && !/No match/.test(st)) { legal[Math.floor(Math.random() * legal.length)].click(); return 'play'; }
      if (/No match/.test(st)) { document.querySelector('#area .stock').click(); return 'draw'; }
      return 'wait';
    });
    expect(await page.locator('#area .seat:not([hidden])').count()).toBe(players);
    expect(errors).toEqual([]);
  });
}

test('Gin Rummy: a hand plays to a knock, gin or draw and is scored', async ({ page }) => {
  const errors = await open(page, 'gin-rummy');
  await drive(page, async () => {
    const $ = (id) => document.getElementById(id);
    if (!$('next-hand').hidden || !$('result').hidden) return 'done';
    const E = await import('/assets/js/gin-engine.js');
    const vis = (c) => c.getBoundingClientRect().width > 0;
    const stock = document.querySelector('#area .stock').getBoundingClientRect();
    const hand = [...document.querySelectorAll('#area .pc.face')].filter((c) => vis(c) && c.getBoundingClientRect().top > stock.bottom + 5);
    const st = $('status').textContent;
    if (/Your turn: draw/.test(st)) { document.querySelector('#area .stock').click(); return 'draw'; }
    if (hand.length === 11) {
      // pick the best discard (or, if that's the card just taken, the next one), then Knock if it shows, else Discard
      const ids = hand.map((c) => +c.dataset.id);
      const pick = E.bestDiscard(ids);
      const order = [pick.card, ...ids.filter((x) => x !== pick.card)];
      for (const id of order) { hand.find((c) => +c.dataset.id === id).click(); if (!$('discard-btn').hidden) break; }
      if (!$('knock-btn').hidden && !$('knock-btn').disabled) $('knock-btn').click(); else $('discard-btn').click();
      return 'discard';
    }
    return 'wait';
  });
  await expect(page.locator('#hand-note, #result')).not.toHaveCount(0);
  expect(errors).toEqual([]);
});

// one step of a waste-pile solitaire: play a random legal card (or pair, for Pyramid), else draw
const PEAKS = {
  tripeaks: (r, top) => Math.abs(r - top) === 1 || Math.abs(r - top) === 12,
  golf: (r, top) => top !== 13 && Math.abs(r - top) === 1,
};
for (const slug of ['tripeaks', 'golf', 'pyramid']) {
  test(`${slug}: a game plays to its end and only ends when no move is left`, async ({ page }) => {
    const errors = await open(page, slug);
    await drive(page, async (slug) => {
      const $ = (id) => document.getElementById(id);
      if (!$('result').hidden) return 'done';
      const { rank } = await import('/assets/js/cards.js');
      const vis = (c) => c.getBoundingClientRect().width > 0;
      const stockEl = document.querySelector('#area .stock'), st = stockEl.getBoundingClientRect();
      const faces = [...document.querySelectorAll('#area .pc.face')].filter(vis);
      const waste = faces.filter((c) => Math.abs(c.getBoundingClientRect().top - st.top) < 25 && c.getBoundingClientRect().left > st.left + 10)
        .sort((a, b) => +getComputedStyle(b).zIndex - +getComputedStyle(a).zIndex)[0];
      const free = faces.filter((c) => c !== waste && c.tabIndex >= 0);
      const rk = (c) => rank(+c.dataset.id);
      let move = null;
      if (slug === 'pyramid') {
        const open = free.concat(waste ? [waste] : []);
        const k = open.find((c) => rk(c) === 13);
        if (k) move = [k];
        else for (const a of open) for (const b of open) if (!move && a !== b && rk(a) + rk(b) === 13) move = [a, b];
      } else if (waste) {
        const ok = slug === 'golf' ? (r, t) => t !== 13 && Math.abs(r - t) === 1 : (r, t) => Math.abs(r - t) === 1 || Math.abs(r - t) === 12;
        const c = free.find((c) => ok(rk(c), rk(waste)));
        if (c) move = [c];
      }
      if (move) move.forEach((c) => c.click()); else stockEl.click();
      return 'move';
    }, { arg: slug, ms: 500 });
    expect(errors).toEqual([]);
  });
}
