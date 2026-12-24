// A Klondike solver that sees every card, face down too (as solvers do when they say a deal "can be won").
// Used to deal only winnable games, to grade them, and for hints. Unlimited passes through the deck, as on the site.
import { deal as klDeal, move, canMove, drawCards } from './solitaire-engine.js';
import { keyFor } from './position-key.js';
// Game state (solitaire-engine.js): { stock: [ids, top last], waste: [ids], found: [[ids] x4], tab: [[{c, up}] x7], draw }
const suitOf = (c) => Math.floor(c / 13), rankOf = (c) => (c % 13) + 1;
const red = (c) => { const s = suitOf(c); return s === 1 || s === 2; };
const onto = (c, t) => rankOf(t) === rankOf(c) + 1 && red(t) !== red(c);

// Internal position: tab columns as { down: [ids], up: [ids] }, the deck as one list in the order it is turned
// (T) with p cards turned onto the waste, found as counts.
function fromGame(s) {
  return {
    tab: s.tab.map((col) => ({ down: col.filter((x) => !x.up).map((x) => x.c), up: col.filter((x) => x.up).map((x) => x.c) })),
    T: s.waste.concat(s.stock.slice().reverse()),
    p: s.waste.length,
    found: s.found.map((f) => f.length),
    draw: s.draw || 1
  };
}
const copy = (P) => ({ tab: P.tab.map((c) => ({ down: c.down.slice(), up: c.up.slice() })), T: P.T.slice(), p: P.p, found: P.found.slice(), draw: P.draw });
const keyOf = (P) => P.tab.map((c) => c.down.length + ':' + c.up.join('.')).join('|') + '/' + P.T.join('.') + '@' + (P.draw === 1 ? 0 : P.p) + '/' + P.found.join('.');
const canFound = (P, c) => P.found[suitOf(c)] === rankOf(c) - 1;
// turn over a column's new top card
const flip = (col) => { if (!col.up.length && col.down.length) col.up.push(col.down.pop()); };

// Deck cards that can be brought to the top of the waste (with as many passes as needed): index -> true
function reachable(P) {
  const n = P.T.length, out = new Set();
  if (!n) return out;
  if (P.draw === 1) { for (let j = 0; j < n; j++) out.add(j); return out; }
  if (P.p > 0) out.add(P.p - 1);
  // from the current position to the end, then from a fresh pass
  for (let j = P.p + 2; j < n; j += 3) out.add(j);
  out.add(n - 1);
  for (let j = 2; j < n; j += 3) out.add(j);
  return out;
}
// Cards that are safe to send up: no card of the other colour still needs them to build on
function isSafe(P, c) {
  if (!canFound(P, c)) return false;
  const r = rankOf(c);
  if (r <= 2) return true;
  const opp = red(c) ? [0, 3] : [1, 2];
  return opp.every((s) => P.found[s] >= r - 1);
}
function autoPlay(P) {
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < 7; i++) {
      const col = P.tab[i], c = col.up[col.up.length - 1];
      if (c != null && isSafe(P, c)) { col.up.pop(); P.found[suitOf(c)]++; flip(col); again = true; }
    }
  }
}
function score(P) {
  let s = 52 - P.found.reduce((a, b) => a + b, 0);
  let down = 0;
  for (const c of P.tab) down += c.down.length;
  return s * 2 + down * 3 + P.T.length * 0.5;
}

function movesFrom(P) {
  const out = [];
  const reach = reachable(P);
  // tableau to foundation
  P.tab.forEach((col, i) => { const c = col.up[col.up.length - 1]; if (c != null && canFound(P, c)) out.push({ kind: 'tf', i }); });
  // deck to foundation or tableau
  for (const j of reach) {
    const c = P.T[j];
    if (canFound(P, c)) out.push({ kind: 'df', j });
    let emptyDone = false;
    P.tab.forEach((col, i) => {
      const t = col.up[col.up.length - 1];
      if (t != null) { if (onto(c, t)) out.push({ kind: 'dt', j, i }); }
      else if (!col.down.length && rankOf(c) === 13 && !emptyDone) { emptyDone = true; out.push({ kind: 'dt', j, i }); }
    });
  }
  // tableau to tableau: the whole face-up run (to turn a card over or empty the column), or part of it if the
  // card left behind can then go up to the foundation
  P.tab.forEach((col, i) => {
    if (!col.up.length) return;
    for (let k = 0; k < col.up.length; k++) {
      const c = col.up[k];
      const whole = k === 0;
      if (!whole && !canFound(P, col.up[k - 1])) continue;
      let emptyDone = false;
      P.tab.forEach((dst, j) => {
        if (j === i) return;
        const t = dst.up[dst.up.length - 1];
        if (t != null) { if (onto(c, t)) out.push({ kind: 'tt', i, k, j }); }
        else if (!dst.down.length && rankOf(c) === 13 && !(whole && !col.down.length) && !emptyDone) { emptyDone = true; out.push({ kind: 'tt', i, k, j }); }
      });
    }
  });
  // foundation back to the tableau (sometimes needed to make room for a card)
  P.found.forEach((n, s) => {
    if (n < 3) return;
    const c = s * 13 + n - 1;
    P.tab.forEach((dst, j) => { const t = dst.up[dst.up.length - 1]; if (t != null && onto(c, t)) out.push({ kind: 'ft', s, j }); });
  });
  return out;
}
function apply(P, m) {
  const Q = copy(P);
  if (m.kind === 'tf') { const col = Q.tab[m.i]; const c = col.up.pop(); Q.found[suitOf(c)]++; flip(col); }
  else if (m.kind === 'df' || m.kind === 'dt') {
    const c = Q.T[m.j];
    Q.T.splice(m.j, 1);
    Q.p = m.j;   // the cards before it are on the waste
    if (m.kind === 'df') Q.found[suitOf(c)]++; else Q.tab[m.i].up.push(c);
  } else if (m.kind === 'tt') {
    const col = Q.tab[m.i]; const run = col.up.splice(m.k); flip(col); Q.tab[m.j].up.push(...run);
  } else if (m.kind === 'ft') { Q.found[m.s]--; Q.tab[m.j].up.push(m.s * 13 + Q.found[m.s]); }
  return Q;
}

class Heap {
  constructor() { this.a = []; }
  push(x) { const a = this.a; a.push(x); let i = a.length - 1; while (i) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l].f < a[m].f) m = l; if (r < a.length && a[r].f < a[m].f) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top;
  }
  get size() { return this.a.length; }
}

// Solve from a game state. Returns { win: true | false | null (gave up), nodes, path } where each step of the
// path says what to move in the game's own terms (see toGameMove).
export function solve(state, { cap = 100000, ms = 0 } = {}) {
  const deadline = ms ? Date.now() + ms : 0;
  const P0 = fromGame(state);
  autoPlay(P0);
  const seen = new Map();
  const k0 = keyOf(P0);
  seen.set(k0, null);
  const heap = new Heap();
  heap.push({ f: score(P0), P: P0, key: k0 });
  let nodes = 0;
  while (heap.size) {
    const { P, key } = heap.pop();
    if (P.found.every((n) => n === 13)) {
      const path = [];
      for (let k = key; seen.get(k); k = seen.get(k)[0]) path.unshift(seen.get(k)[1]);
      return { win: true, nodes, path };
    }
    // gives up after `cap` positions, or when `ms` milliseconds have passed (hints think for a set time)
    if (++nodes > cap || (deadline && (nodes & 511) === 0 && Date.now() > deadline)) return { win: null, nodes, path: [] };
    for (const m of movesFrom(P)) {
      const Q = apply(P, m);
      autoPlay(Q);
      const k = keyOf(Q);
      if (seen.has(k)) continue;
      // describe the move in game terms while P is at hand
      seen.set(k, [key, describe(P, m)]);
      heap.push({ f: score(Q), P: Q, key: k });
    }
  }
  return { win: false, nodes, path: [] };
}
// A move as the player would make it: the card to pick up (id), and where it goes.
// Deck moves name the card; the player draws until it's on top of the waste.
function describe(P, m) {
  if (m.kind === 'tf') { const col = P.tab[m.i]; return { card: col.up[col.up.length - 1], to: 'found' }; }
  if (m.kind === 'df') return { card: P.T[m.j], to: 'found', fromDeck: true, onTop: m.j === P.p - 1 };
  if (m.kind === 'dt') return { card: P.T[m.j], to: 'tab', col: m.i, fromDeck: true, onTop: m.j === P.p - 1 };
  if (m.kind === 'tt') return { card: P.tab[m.i].up[m.k], to: 'tab', col: m.j };
  return { card: m.s * 13 + P.found[m.s] - 1, to: 'tab', col: m.j, fromFound: true };
}

// The winning line in the game's own moves, one per position on the way: steps of [position key, move], where a
// move is { draw } or { card, to: 'found' | 'tab', col }. The solver sends safe cards up without counting them as
// moves; the game leaves that to the player, so they are steps here too. Every step is checked against the rules.
export function line(state, opts = {}) {
  const r = solve(state, opts), steps = [];
  if (!r.win) return { win: r.win, steps };
  let s = state;
  const step = (m) => { steps.push([keyFor.klondike(s), m]); };
  const find = (card) => {
    if (s.waste[s.waste.length - 1] === card) return { from: 'waste' };
    if (s.found[suitOf(card)].includes(card)) return { from: 'found', suit: suitOf(card) };
    for (let col = 0; col < 7; col++) { const idx = s.tab[col].findIndex((x) => x.c === card); if (idx >= 0) return { from: 'tab', col, idx }; }
    return null;
  };
  const go = (card, dest) => {
    const src = find(card);
    if (!src || !canMove(s, src, dest)) return false;
    step({ card, ...dest });
    s = move(s, src, dest);
    return true;
  };
  const sendSafe = () => {
    for (let again = true; again;) {
      again = false;
      const P = fromGame(s);
      for (let col = 0; col < 7 && !again; col++) {
        const up = P.tab[col].up, c = up[up.length - 1];
        if (c != null && isSafe(P, c)) again = go(c, { to: 'found' });
      }
    }
  };
  sendSafe();
  for (const m of r.path) {
    if (m.fromDeck) {
      // turn the deck until the card is on top (two times through at most)
      for (let n = 0; s.waste[s.waste.length - 1] !== m.card && n < 60; n++) { step({ draw: true }); s = drawCards(s); }
    }
    if (!go(m.card, m.to === 'found' ? { to: 'found' } : { to: 'tab', col: m.col })) break;
    sendSafe();
  }
  return { win: true, steps };
}

// How a simple player does who sees only the face-up cards and never looks ahead: always the first useful
// move in a fixed order. Deals this player wins are Easy.
export function greedyWins(state) {
  const P = fromGame(state);
  let idle = 0;   // deck cards turned since the last useful move
  for (let steps = 0; steps < 3000; steps++) {
    autoPlay(P);
    if (P.found.every((n) => n === 13)) return true;
    const top = P.p - 1;
    // only the waste card can be played from the deck: the player turns cards and plays what they see
    const ms = movesFrom(P).filter((m) => m.kind !== 'ft' && (m.kind === 'df' || m.kind === 'dt' ? m.j === top : true));
    // first a card to the foundation, then a run that turns a card over, then the waste card, then other runs;
    // never a run that turns nothing over (a King moving from one empty column to another, say)
    const rankMove = (m) => (m.kind === 'tf' ? 0 : m.kind === 'tt' && m.k === 0 && P.tab[m.i].down.length ? 1 : m.kind === 'df' ? 2 : m.kind === 'dt' ? 3 : 4);
    const good = ms.filter((m) => !(m.kind === 'tt' && (m.k !== 0 || !P.tab[m.i].down.length) && !(m.k > 0)))
      .sort((a, b) => rankMove(a) - rankMove(b))[0];
    if (good) { Object.assign(P, apply(P, good)); idle = 0; continue; }
    // nothing to do: turn the deck (over again when it runs out); a whole pass with nothing played is the end
    if (!P.T.length || idle > P.T.length + 3) return false;
    P.p = P.p >= P.T.length ? Math.min(P.T.length, P.draw) : Math.min(P.T.length, P.p + P.draw);
    idle += P.draw;
  }
  return false;
}

// The site's seeded shuffle (the same as rng() in solo.js), so a deal can be found here and replayed by seed.
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Levels, from how hard the solver had to search: Easy deals have a direct way through, Hard ones are full of
// dead ends. Counts measured on thousands of deals: about half Easy, a third Medium and a fifth Hard.
export const KLONDIKE_BANDS = { 1: { easy: [0, 50], medium: [51, 600], hard: [601, Infinity] }, 3: { easy: [0, 111], medium: [112, 1400], hard: [1401, Infinity] } };
export function gradeOf(nodes, draw) {
  const b = KLONDIKE_BANDS[draw === 3 ? 3 : 1];
  return nodes <= b.easy[1] ? 'easy' : nodes <= b.medium[1] ? 'medium' : 'hard';
}
// Is there any move at all, now or after turning the deck? (No: the game is stuck for good.)
export function anyMoveLeft(state) {
  const P = fromGame(state);
  return movesFrom(P).some((m) => m.kind !== 'ft');
}

// A seed whose deal the solver can win, at the level asked for (draw 1 or 3). Deals it gives up on are skipped.
// Should no deal of that level turn up, one of another level that can be won is better than an unchecked one.
export function findDeal(level, draw) {
  let other = null;
  for (let tries = 0; tries < 300 || other == null; tries++) {
    const seed = Math.floor(Math.random() * 4294967296);
    const r = solve(klDeal(seededRandom(seed), draw), { cap: 15000 });
    if (r.win && gradeOf(r.nodes, draw) === level) return seed;
    if (r.win) other = seed;
  }
  return other;
}
