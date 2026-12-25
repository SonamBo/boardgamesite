// Nine Men's Morris rules and the computer player, without page code (nine-mens-morris.js draws the board;
// think-worker.js runs Hard's search in the background; tests run it in Node).
// Points 0–23 (see XY in the page); state: { b: [0|1|2 ×24], hand: [_, n1, n2] }; players 1 and 2.
export const MILLS = [[0,1,2],[3,4,5],[6,7,8],[9,10,11],[12,13,14],[15,16,17],[18,19,20],[21,22,23],[0,9,21],[3,10,18],[6,11,15],[1,4,7],[16,19,22],[8,12,17],[5,13,20],[2,14,23]];
const ADJ = Array.from({ length: 24 }, () => []);
MILLS.forEach(([a, b, c]) => { ADJ[a].push(b); ADJ[b].push(a, c); ADJ[c].push(b); });

// state: { b: [0|1|2 ×24], hand: [_, n1, n2], turn, removing }
export const onBoard = (s, p) => s.b.filter((x) => x === p).length;
export const inMill = (b, i) => MILLS.some((m) => m.includes(i) && m.every((j) => b[j] === b[i] && b[i]));
export const phase = (s, p) => (s.hand[p] > 0 ? 'place' : onBoard(s, p) === 3 ? 'fly' : 'move');
export function moves(s, p) {
  const out = [], ph = phase(s, p);
  if (ph === 'place') { s.b.forEach((x, i) => { if (!x) out.push({ to: i }); }); return out; }
  s.b.forEach((x, i) => {
    if (x !== p) return;
    const targets = ph === 'fly' ? s.b.map((y, j) => (y ? -1 : j)).filter((j) => j >= 0) : ADJ[i].filter((j) => !s.b[j]);
    targets.forEach((j) => out.push({ from: i, to: j }));
  });
  return out;
}
export function removable(b, p) { // opponent pieces p can remove
  const o = 3 - p;
  const all = b.map((x, i) => (x === o ? i : -1)).filter((i) => i >= 0);
  const free = all.filter((i) => !inMill(b, i));
  return free.length ? free : all;
}
export function apply(s, p, m) {
  const b = s.b.slice(), hand = s.hand.slice();
  if (m.from != null) b[m.from] = 0; else hand[p]--;
  b[m.to] = p;
  const mill = MILLS.some((ml) => ml.includes(m.to) && ml.every((j) => b[j] === p));
  if (mill && m.take != null) b[m.take] = 0;
  return { b, hand };
}
export const lost = (s, p) => (s.hand[p] === 0 && onBoard(s, p) < 3) || (onBoard(s, p) + s.hand[p] >= 3 && !moves(s, p).length);

// ---------- The computer ----------
export function fullMoves(s, p) { // moves with the capture chosen
  const out = [];
  for (const m of moves(s, p)) {
    const b = s.b.slice(); if (m.from != null) b[m.from] = 0; b[m.to] = p;
    if (MILLS.some((ml) => ml.includes(m.to) && ml.every((j) => b[j] === p))) removable(b, p).forEach((t) => out.push({ ...m, take: t }));
    else out.push(m);
  }
  return out;
}
export function evaluate(s, p) {
  const o = 3 - p;
  if (lost(s, o)) return 10000;
  if (lost(s, p)) return -10000;
  let v = (onBoard(s, p) + s.hand[p] - onBoard(s, o) - s.hand[o]) * 100;
  v += (moves(s, p).length - moves(s, o).length) * 2;
  MILLS.forEach((m) => { const c = m.map((j) => s.b[j]); const mine = c.filter((x) => x === p).length, theirs = c.filter((x) => x === o).length; if (mine === 2 && !theirs) v += 12; if (theirs === 2 && !mine) v -= 12; });
  return v;
}
// The computer. Easy looks 2 moves ahead and picks among moves that cost it less than about half a piece, the
// better ones more often; one move in five it plays without looking ahead. Medium plays its best move 2 moves
// ahead, with a move like that one time in seven. Hard searches deeper and deeper (up to 8 moves) until about a
// second has gone, and plays its best.
// seen: how often each position has come up (posKey), so a side that is ahead makes progress instead of repeating.
export const posKey = (s, turn) => s.b.join('') + s.hand.join(',') + turn;
let deadline = Infinity, nodes = 0;
function timedSearch(s, p, depth, alpha, beta, me) {
  if ((++nodes & 1023) === 0 && Date.now() > deadline) throw new Error('time');
  if (depth === 0 || lost(s, 1) || lost(s, 2)) return evaluate(s, me);
  const ms = fullMoves(s, p);
  if (!ms.length) return p === me ? -10000 : 10000;
  let best = p === me ? -Infinity : Infinity;
  for (const m of ms) {
    const v = timedSearch(apply(s, p, m), 3 - p, depth - 1, alpha, beta, me);
    if (p === me) { best = Math.max(best, v); alpha = Math.max(alpha, v); } else { best = Math.min(best, v); beta = Math.min(beta, v); }
    if (beta <= alpha) break;
  }
  return best;
}
const scoreAll = (s, p, ms, depth) => ms.map((m) => ({ m, v: timedSearch(apply(s, p, m), 3 - p, depth - 1, -Infinity, Infinity, p) }));

// a move without looking ahead: often a mill if there is one, otherwise anything
function careless(ms, rnd) {
  const mills = ms.filter((m) => m.take != null), from = mills.length && rnd() < 0.6 ? mills : ms;
  return from[Math.floor(rnd() * from.length)];
}
export function pickMove(s, p, lvl = 'medium', rnd = Math.random, timeMs = 1000, seen = null) {
  const ms = fullMoves(s, p);
  if (ms.length <= 1) return ms[0];
  if (rnd() < ({ easy: 0.2, medium: 0.15 }[lvl] || 0)) return careless(ms, rnd);
  // going back to a position that has been on the board is worth no more than a draw
  const again = (x) => (seen && x.v > 0 && seen[posKey(apply(s, p, x.m), 3 - p)] ? { m: x.m, v: 0 } : x);
  if (lvl === 'hard') {
    deadline = Date.now() + timeMs; nodes = 0;
    let scored = scoreAll(s, p, ms, 2).map(again).map((x) => ({ ...x, v: x.v + rnd() }));
    try {
      for (let d = 3; d <= 8; d++) {
        // best moves first, so a search cut short still covered the likeliest ones
        scored = scoreAll(s, p, scored.sort((a, b) => b.v - a.v).map((x) => x.m), d).map(again).map((x) => ({ ...x, v: x.v + rnd() }));
      }
    } catch (e) { /* out of time: keep the last full depth */ }
    deadline = Infinity;
    return scored.reduce((a, b) => (b.v > a.v ? b : a)).m;
  }
  deadline = Infinity;
  const scored = scoreAll(s, p, ms, 2).map(again).map((x) => ({ ...x, v: x.v + rnd() }));
  const top = Math.max(...scored.map((x) => x.v));
  if (lvl !== 'easy') return scored.find((x) => x.v === top).m;
  const pool = scored.filter((x) => x.v >= top - 60);
  const w = pool.map((x) => Math.exp((x.v - top) / 25));
  let r = rnd() * w.reduce((a, c) => a + c, 0);
  for (let k = 0; k < pool.length; k++) { r -= w[k]; if (r <= 0) return pool[k].m; }
  return pool[0].m;
}
