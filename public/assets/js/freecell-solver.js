// A FreeCell solver: best-first search over positions, used to grade the numbered deals, for hints, and to tell
// when a game can no longer be won. Cards are 0-51: suit = floor(c / 13) (spades, hearts, diamonds, clubs),
// rank = c % 13 + 1. A position is { cols: [8 arrays, bottom card last], cells: [4, null when empty], found: [4] }.
import { keyFor } from './position-key.js';
const suitOf = (c) => Math.floor(c / 13), rankOf = (c) => (c % 13) + 1;
const red = (c) => { const s = suitOf(c); return s === 1 || s === 2; };
const fits = (c, onto) => onto == null || (rankOf(onto) === rankOf(c) + 1 && red(onto) !== red(c));

// Cards it's always safe to send up (the same rule the game uses): no lower card of the other colour needs them.
function autoPlay(P, moves) {
  for (let again = true; again;) {
    again = false;
    const safe = (c) => {
      if (P.found[suitOf(c)] !== rankOf(c) - 1) return false;
      const r = rankOf(c);
      if (r <= 2) return true;
      const opp = red(c) ? [0, 3] : [1, 2];
      return opp.every((s) => P.found[s] >= r - 1);
    };
    for (let i = 0; i < P.cells.length; i++) {
      const c = P.cells[i];
      if (c != null && safe(c)) { P.cells[i] = null; P.found[suitOf(c)]++; if (moves) moves.push({ from: ['cell', i], to: ['found', suitOf(c)], card: c, auto: true }); again = true; }
    }
    for (let i = 0; i < 8; i++) {
      const col = P.cols[i], c = col[col.length - 1];
      if (c != null && safe(c)) { col.pop(); P.found[suitOf(c)]++; if (moves) moves.push({ from: ['col', i], to: ['found', suitOf(c)], card: c, auto: true }); again = true; }
    }
  }
}
const copy = (P) => ({ cols: P.cols.map((c) => c.slice()), cells: P.cells.slice(), found: P.found.slice() });
const keyOf = (P) => P.cols.map((c) => String.fromCharCode(...c.map((x) => x + 48))).sort().join(',') + '|' + P.cells.filter((x) => x != null).sort((a, b) => a - b).join('.');
// lower is better: cards still out, plus cards sitting on top of a lower card of their own column
function score(P) {
  let s = 52 - P.found[0] - P.found[1] - P.found[2] - P.found[3];
  let bury = 0;
  for (const col of P.cols) {
    let min = 99;
    for (const c of col) { const r = rankOf(c); if (r > min) bury++; else min = r; }
  }
  const freeCells = P.cells.filter((x) => x == null).length, empty = P.cols.filter((c) => !c.length).length;
  return s * 2 + bury * 1.5 - freeCells * 0.5 - empty;
}
function movesFrom(P) {
  const out = [];
  const freeCells = P.cells.filter((x) => x == null).length;
  const empties = P.cols.filter((c) => !c.length).length;
  const cap = (toEmpty) => (freeCells + 1) * 2 ** Math.max(0, empties - (toEmpty ? 1 : 0));
  // to the foundations
  P.cells.forEach((c, i) => { if (c != null && P.found[suitOf(c)] === rankOf(c) - 1) out.push({ from: ['cell', i], to: ['found', suitOf(c)], n: 1 }); });
  P.cols.forEach((col, i) => { const c = col[col.length - 1]; if (c != null && P.found[suitOf(c)] === rankOf(c) - 1) out.push({ from: ['col', i], to: ['found', suitOf(c)], n: 1 }); });
  // from a free cell to a column
  P.cells.forEach((c, i) => {
    if (c == null) return;
    let emptyDone = false;
    P.cols.forEach((col, j) => {
      if (!col.length) { if (!emptyDone) { emptyDone = true; out.push({ from: ['cell', i], to: ['col', j], n: 1 }); } }
      else if (fits(c, col[col.length - 1])) out.push({ from: ['cell', i], to: ['col', j], n: 1 });
    });
  });
  // ordered runs from column to column
  P.cols.forEach((col, i) => {
    if (!col.length) return;
    let k = col.length - 1;
    while (k > 0 && fits(col[k], col[k - 1])) k--;
    let emptyDone = false;
    for (let j = 0; j < 8; j++) {
      if (j === i) continue;
      const dst = P.cols[j];
      if (dst.length) {
        const t = dst[dst.length - 1];
        // the one card in the run that fits on t
        for (let m = k; m < col.length; m++) if (fits(col[m], t)) { if (col.length - m <= cap(false)) out.push({ from: ['col', i, m], to: ['col', j], n: col.length - m }); break; }
      } else if (!emptyDone) {
        emptyDone = true;
        // into an empty column: the longest run that fits (not the whole column), and the single card
        const m = Math.max(k, col.length - cap(true));
        if (m > 0) out.push({ from: ['col', i, m], to: ['col', j], n: col.length - m });
        if (col.length - 1 !== m && col.length > 1) out.push({ from: ['col', i, col.length - 1], to: ['col', j], n: 1 });
      }
    }
    // the bottom card to a free cell
    if (freeCells) out.push({ from: ['col', i, col.length - 1], to: ['cell', P.cells.indexOf(null)], n: 1 });
  });
  return out;
}
function apply(P, mv) {
  const Q = copy(P);
  let cards;
  if (mv.from[0] === 'cell') { cards = [Q.cells[mv.from[1]]]; Q.cells[mv.from[1]] = null; }
  else { const col = Q.cols[mv.from[1]]; const m = mv.from[2] ?? col.length - 1; cards = col.splice(m); }
  if (mv.to[0] === 'found') Q.found[mv.to[1]]++;
  else if (mv.to[0] === 'cell') Q.cells[mv.to[1]] = cards[0];
  else Q.cols[mv.to[1]].push(...cards);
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

// Solve from a position. cells: how many free cells to allow (fewer than 4 makes it harder; used to grade).
// Returns { win: true | false | null (gave up after `cap` positions), nodes, path: the moves to the win }.
export function solve(start, { cap = 200000, cells = 4, ms = 0 } = {}) {
  const deadline = ms ? Date.now() + ms : 0;
  const P0 = copy(start);
  if (P0.cells.length > cells) {
    // fewer cells: the extra ones must be empty to start with
    if (P0.cells.slice(cells).some((x) => x != null)) return { win: false, nodes: 0, path: [] };
    P0.cells = P0.cells.slice(0, cells);
  }
  autoPlay(P0);
  const seen = new Map();   // key -> [parent key, move]
  const k0 = keyOf(P0);
  seen.set(k0, null);
  const heap = new Heap();
  heap.push({ f: score(P0), P: P0, key: k0, g: 0 });
  let nodes = 0;
  while (heap.size) {
    const { P, key, g } = heap.pop();
    if (P.found.every((n) => n === 13)) {
      const path = [];
      for (let k = key; seen.get(k); k = seen.get(k)[0]) path.unshift(seen.get(k)[1]);
      return { win: true, nodes, path };
    }
    // gives up after `cap` positions, or when `ms` milliseconds have passed (hints think for a set time)
    if (++nodes > cap || (deadline && (nodes & 511) === 0 && Date.now() > deadline)) return { win: null, nodes, path: [] };
    for (const mv of movesFrom(P)) {
      const Q = apply(P, mv);
      autoPlay(Q);
      const k = keyOf(Q);
      if (seen.has(k)) continue;
      seen.set(k, [key, mv]);
      heap.push({ f: score(Q) + (g + 1) * 0.05, P: Q, key: k, g: g + 1 });
    }
  }
  return { win: false, nodes, path: [] };
}

// The winning line in the game's own moves, one per position on the way: steps of [position key, move].
// The game sends safe cards up by itself after every move, but not on a new deal: there the first is a step.
export function line(state, opts = {}) {
  const r = solve(state, opts), steps = [];
  if (!r.win) return { win: r.win, steps };
  let P = copy(state);
  const safe = [];
  autoPlay(P, safe);
  if (safe.length) steps.push([keyFor.freecell(state), safe[0]]);
  for (const m of r.path) {
    steps.push([keyFor.freecell(P), m]);
    P = apply(P, m);
    autoPlay(P);
  }
  return { win: true, steps };
}

// The classic numbered deals, 1 to 32000 (the same shuffle as the game).
export function dealCards(n) {
  let seed = n;
  const d = Array.from({ length: 52 }, (_, i) => i);
  const order = [];
  for (let i = 52; i > 0; i--) {
    seed = (seed * 214013 + 2531011) % 2147483648;
    const j = (seed >> 16) % i;
    order.push(d[j]);
    d[j] = d[i - 1];
  }
  const SUIT = [3, 2, 1, 0];
  const cols = [[], [], [], [], [], [], [], []];
  order.forEach((k, i) => cols[i % 8].push(SUIT[k % 4] * 13 + Math.floor(k / 4)));
  return { cols, cells: [null, null, null, null], found: [0, 0, 0, 0] };
}
