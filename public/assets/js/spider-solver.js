// A Spider solver that sees every card (face down and in the deck), used to deal only winnable games, to grade
// them, and for hints. Game state (spider.js): { cols: [[{ id, up }] x10], stock: [ids, dealt from the end], done }.
// With fewer suits, card id i shows rank i % 13 + 1 in suit floor(i / 13) % suits (spades, then hearts...).
import { keyFor } from './position-key.js';
const RANK = (f) => (f % 13) + 1, SUIT = (f) => Math.floor(f / 13);

function fromGame(s, suits) {
  const face = (id) => (Math.floor(id / 13) % suits) * 13 + (id % 13);
  return {
    cols: s.cols.map((col) => ({ down: col.filter((x) => !x.up).map((x) => face(x.id)), up: col.filter((x) => x.up).map((x) => face(x.id)), ids: col.map((x) => x.id) })),
    stock: s.stock.map(face),
    done: s.done | 0
  };
}
const copy = (P) => ({ cols: P.cols.map((c) => ({ down: c.down.slice(), up: c.up.slice() })), stock: P.stock.slice(), done: P.done });
const keyOf = (P) => P.cols.map((c) => c.down.length + ':' + c.up.join('.')).join('|') + '/' + P.stock.length;
// where the same-suit run at the bottom of a column starts
function runStart(up) {
  let k = up.length - 1;
  while (k > 0 && SUIT(up[k - 1]) === SUIT(up[k]) && RANK(up[k - 1]) === RANK(up[k]) + 1) k--;
  return k;
}
// clear finished King-to-Ace runs and turn over new top cards
function settle(P) {
  for (const c of P.cols) {
    const n = c.up.length;
    if (n >= 13 && RANK(c.up[n - 13]) === 13 && runStart(c.up) <= n - 13) { c.up.length = n - 13; P.done++; }
    if (!c.up.length && c.down.length) c.up.push(c.down.pop());
  }
}
function score(P) {
  let hidden = 0, breaks = 0, empty = 0;
  for (const c of P.cols) {
    hidden += c.down.length;
    if (!c.up.length) empty++;
    for (let k = 1; k < c.up.length; k++) if (!(SUIT(c.up[k - 1]) === SUIT(c.up[k]) && RANK(c.up[k - 1]) === RANK(c.up[k]) + 1)) breaks++;
  }
  const W = [4, 1.5, 0.8, 30, 2];
  return hidden * W[0] + breaks * W[1] + P.stock.length * W[2] - P.done * W[3] - empty * W[4];
}
function movesFrom(P) {
  const out = [];
  let emptyIdx = -1;
  P.cols.forEach((c, j) => { if (!c.up.length && emptyIdx < 0) emptyIdx = j; });
  P.cols.forEach((c, i) => {
    if (!c.up.length) return;
    const k0 = runStart(c.up);
    for (let k = k0; k < c.up.length; k++) {
      const head = c.up[k];
      const below = k > 0 ? c.up[k - 1] : null;   // the face-up card it leaves behind (if any)
      P.cols.forEach((d, j) => {
        if (j === i || !d.up.length) return;
        const t = d.up[d.up.length - 1];
        if (RANK(t) !== RANK(head) + 1) return;
        const same = SUIT(t) === SUIT(head);
        // part of a run only moves to join a card of its own suit when that makes a longer run than it leaves
        if (k > k0 && (!same || runStart(d.up) > d.up.length - 1 - (k - k0))) return;
        if (k === k0 && below != null && RANK(below) === RANK(head) + 1 && !same) return;
        out.push({ kind: 'm', i, k, j });
      });
      // into an empty column: a whole run that turns a card over or frees a column's lower cards
      if (emptyIdx >= 0 && k === k0 && (k > 0 || c.down.length)) out.push({ kind: 'm', i, k, j: emptyIdx });
    }
  });
  if (P.stock.length && emptyIdx < 0) out.push({ kind: 'deal' });
  return out;
}
function apply(P, m) {
  const Q = copy(P);
  if (m.kind === 'deal') { for (const c of Q.cols) c.up.push(Q.stock.pop()); }
  else { const run = Q.cols[m.i].up.splice(m.k); Q.cols[m.j].up.push(...run); }
  settle(Q);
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

// Returns { win: true | false | null (gave up), nodes, path } where each step is { deal } or
// { from: column, k: index in that column (counting face-down cards), to: column }.
export function solve(state, { cap = 30000, suits = 1, ms = 0 } = {}) {
  const deadline = ms ? Date.now() + ms : 0;
  const P0 = fromGame(state, suits);
  settle(P0);
  const seen = new Map();
  const k0 = keyOf(P0);
  seen.set(k0, null);
  const heap = new Heap();
  heap.push({ f: score(P0), P: P0, key: k0 });
  let nodes = 0;
  while (heap.size) {
    const { P, key } = heap.pop();
    if (P.done === 8) {
      const path = [];
      for (let k = key; seen.get(k); k = seen.get(k)[0]) path.unshift(seen.get(k)[1]);
      return { win: true, nodes, path };
    }
    // gives up after `cap` positions, or when `ms` milliseconds have passed (hints think for a set time)
    if (++nodes > cap || (deadline && (nodes & 511) === 0 && Date.now() > deadline)) return { win: null, nodes, path: [] };
    for (const m of movesFrom(P)) {
      const Q = apply(P, m);
      const k = keyOf(Q);
      if (seen.has(k)) continue;
      seen.set(k, [key, m.kind === 'deal' ? { deal: true } : { from: m.i, k: P.cols[m.i].down.length + m.k, to: m.j }]);
      heap.push({ f: score(Q), P: Q, key: k });
    }
  }
  return { win: false, nodes, path: [] };
}
// The winning line in the game's own moves, one per position on the way: steps of [position key, move]
export function line(state, opts = {}) {
  const r = solve(state, opts), steps = [];
  if (!r.win) return { win: r.win, steps };
  const suits = opts.suits || 1;
  const s = JSON.parse(JSON.stringify(state));
  const f = (x) => (Math.floor(x.id / 13) % suits) * 13 + (x.id % 13);
  for (const m of r.path) {
    steps.push([keyFor.spider(s), m]);
    if (m.deal) s.cols.forEach((c) => c.push({ id: s.stock.pop(), up: true }));
    else s.cols[m.to].push(...s.cols[m.from].splice(m.k));
    // finished King-to-Ace runs leave the table, and new top cards turn over, as in the game
    for (const c of s.cols) {
      const run = c.slice(-13);
      if (run.length === 13 && RANK(f(run[0])) === 13 && run.every((x, i) => x.up && f(x) === f(run[0]) - i)) { c.splice(-13); s.done = (s.done | 0) + 1; }
      if (c.length) c[c.length - 1].up = true;
    }
  }
  return { win: true, steps };
}
// Is there any move left at all (a run that can go somewhere, or a row to deal)?
export function anyMoveLeft(state, suits) {
  const P = fromGame(state, suits);
  if (P.stock.length) return true;
  return movesFrom(P).length > 0;
}

// Levels for each number of suits, from how hard the solver had to search (measured on many deals):
// Easy deals have a fairly direct way through, Hard ones need a lot of rearranging.
export const SPIDER_BANDS = { 1: [400, 2000], 2: [700, 5000], 4: [4000, 8000] };
export const gradeOf = (nodes, suits) => { const [e, m] = SPIDER_BANDS[suits] || SPIDER_BANDS[1]; return nodes <= e ? 'easy' : nodes <= m ? 'medium' : 'hard'; };
// The order of the 104 cards for a deal the solver can win at this level (the game deals from this order).
// Should no deal of that level turn up, one of another level that can be won is better than an unchecked one.
export function findDeal(level, suits) {
  let other = null;
  for (let tries = 0; tries < 400 || !other; tries++) {
    const ids = [...Array(104).keys()];
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    const r = solve(dealFrom(ids), { suits, cap: 15000 });
    if (r.win && gradeOf(r.nodes, suits) === level) return ids;
    if (r.win) other = ids;
  }
  return other;
}
// The same deal as spider.js: 54 cards in ten columns (the last of each face up), 50 in the deck
export function dealFrom(ids) {
  const cols = Array.from({ length: 10 }, () => []);
  let k = 0;
  for (let i = 0; i < 54; i++) cols[i % 10].push({ id: ids[k++], up: false });
  cols.forEach((c) => { c[c.length - 1].up = true; });
  return { cols, stock: ids.slice(54), done: 0 };
}
