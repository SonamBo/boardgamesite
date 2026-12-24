// Reversi rules and computer player. No DOM here.
// Board: 64 cells, index r*8+c. 1 = black, moves first (YOU); -1 = white (CPU). The names are
// from when the person always moved first; either colour can be the computer.
export const YOU = 1;
export const CPU = -1;
const DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

export function startBoard() {
  const b = new Array(64).fill(0);
  b[27] = CPU; b[36] = CPU;   // d4, e5
  b[28] = YOU; b[35] = YOU;   // e4, d5
  return b;
}

// Discs flipped if `side` plays at i (empty array = not a legal move).
export function flipsFor(b, i, side) {
  if (b[i] !== 0) return [];
  const r0 = i >> 3, c0 = i & 7, out = [];
  for (const [dr, dc] of DIRS) {
    const line = [];
    let r = r0 + dr, c = c0 + dc;
    while (r >= 0 && r < 8 && c >= 0 && c < 8 && b[r * 8 + c] === -side) {
      line.push(r * 8 + c); r += dr; c += dc;
    }
    if (line.length && r >= 0 && r < 8 && c >= 0 && c < 8 && b[r * 8 + c] === side) out.push(...line);
  }
  return out;
}

export function legalMoves(b, side) {
  const out = [];
  for (let i = 0; i < 64; i++) if (b[i] === 0 && flipsFor(b, i, side).length) out.push(i);
  return out;
}

export function play(b, i, side) {
  const flips = flipsFor(b, i, side);
  const nb = b.slice();
  nb[i] = side;
  for (const f of flips) nb[f] = side;
  return { board: nb, flips };
}

export function count(b) {
  let you = 0, cpu = 0;
  for (const v of b) { if (v === YOU) you++; else if (v === CPU) cpu++; }
  return { you, cpu, empty: 64 - you - cpu };
}

export const isOver = (b) => !legalMoves(b, YOU).length && !legalMoves(b, CPU).length;

// ---------- Computer player ----------
//   Easy    plays like a beginner: usually takes a corner, likes flipping lots of discs, now and then slips
//   Medium  looks two moves ahead, with some turns played like Easy
//   Hard    searches as deep as it can in about a second, and plays the ending perfectly
const CORNER = new Set([0, 7, 56, 63]);
// what a square is worth when choosing which move to try first
const W = [
  100, -20, 10, 5, 5, 10, -20, 100,
  -20, -50, -2, -2, -2, -2, -50, -20,
  10, -2, 1, 1, 1, 1, -2, 10,
  5, -2, 1, 0, 0, 1, -2, 5,
  5, -2, 1, 0, 0, 1, -2, 5,
  10, -2, 1, 1, 1, 1, -2, 10,
  -20, -50, -2, -2, -2, -2, -50, -20,
  100, -20, 10, 5, 5, 10, -20, 100
];

// The search plays moves on one board and takes them back, with a border (9) round it so no edge checks are
// needed: square i is at[i], on rows of 10.
const at = Array.from({ length: 64 }, (_, i) => (i >> 3) * 10 + (i & 7) + 11);
const STEP = [-11, -10, -9, -1, 1, 9, 10, 11];
const g = new Int8Array(100), worth = new Int8Array(100);
at.forEach((q, i) => { worth[q] = W[i]; });
const ORDER = at.slice().sort((x, y) => worth[y] - worth[x]);
const flipped = new Int16Array(4096);   // discs turned over, newest last
let turned = 0, empty = 0, lead = 0;    // lead: black's discs minus white's
function load(b) {
  g.fill(9); turned = 0; empty = 0; lead = 0;
  for (let i = 0; i < 64; i++) { g[at[i]] = b[i]; if (!b[i]) empty++; lead += b[i]; }
}
function canPlay(q, s) {
  if (g[q]) return false;
  for (const d of STEP) {
    let k = q + d;
    if (g[k] !== -s) continue;
    do k += d; while (g[k] === -s);
    if (g[k] === s) return true;
  }
  return false;
}
function put(q, s) {
  const from = turned;
  for (const d of STEP) {
    let k = q + d;
    if (g[k] !== -s) continue;
    do k += d; while (g[k] === -s);
    if (g[k] === s) for (k -= d; k !== q; k -= d) { g[k] = s; flipped[turned++] = k; }
  }
  g[q] = s; empty--; lead += s * (2 * (turned - from) + 1);
  return from;
}
function takeBack(q, s, from) {
  lead -= s * (2 * (turned - from) + 1);
  while (turned > from) g[flipped[--turned]] = -s;
  g[q] = 0; empty++;
}

// Who stands better, for `s` to move: more choices of move, fewer discs open to attack, corners and the safe
// discs that grow out from them, and not standing next to an empty corner. Discs count only near the end.
const EDGES = [[11, 12, 21, 22, 1, 10], [18, 17, 28, 27, -1, 10], [81, 82, 71, 72, 1, -10], [88, 87, 78, 77, -1, -10]];
function judge(s) {
  let mine = 0, theirs = 0, open = 0, corners = 0;
  for (const q of at) {
    if (g[q]) { for (const d of STEP) if (g[q + d] === 0) { open += g[q]; break; } }
    else { if (canPlay(q, s)) mine++; if (canPlay(q, -s)) theirs++; }
  }
  for (const [k, a, e, x, dx, dy] of EDGES) {
    const v = g[k];
    if (!v) { corners -= (g[a] + g[e]) * 18 + g[x] * 40; continue; }
    corners += v * 90;
    for (let j = k + dx, n = 0; n < 6 && g[j] === v; j += dx, n++) corners += v * 14;
    for (let j = k + dy, n = 0; n < 6 && g[j] === v; j += dy, n++) corners += v * 14;
  }
  const late = empty < 20;
  return (mine - theirs) * 9 + 60 * (mine - theirs) / (mine + theirs + 2) + s * (corners - open * (late ? 3 : 5) + (late ? lead : 0));
}

// Negamax with alpha-beta. A finished game scores 1000 a disc. The best move found at a position is remembered
// and tried first next time.
const TABLE = 1 << 16, seen = new Int32Array(TABLE), reply = new Int8Array(TABLE), KEY = new Int32Array(200);
{ let r = 777; for (let i = 0; i < 200; i++) { r ^= r << 13; r ^= r >>> 17; r ^= r << 5; KEY[i] = r; } }
const hash = (s) => { let h = s; for (const q of at) if (g[q]) h ^= KEY[q + (g[q] > 0 ? 100 : 0)]; return h | 0; };
let nodes = 0, stopAt = Infinity, out = false;
function negamax(s, depth, alpha, beta, passed) {
  if ((++nodes & 255) === 0 && Date.now() > stopAt) out = true;
  if (out) return 0;
  let moves = [];
  for (const q of ORDER) if (canPlay(q, s)) moves.push(q);
  if (!moves.length) {
    if (passed || !empty) return lead * s * 1000;
    if (depth <= 0) { for (const q of at) if (canPlay(q, -s)) return judge(s); return lead * s * 1000; }
    return -negamax(-s, depth, -beta, -alpha, true);
  }
  if (depth <= 0) return judge(s);
  let h = 0, slot = 0;
  if (depth > 2) {
    h = hash(s); slot = h & (TABLE - 1);
    const first = seen[slot] === h ? reply[slot] : 0;
    if (first && moves.includes(first)) moves = [first, ...moves.filter((q) => q !== first)];
    else if (depth > 3) {
      // the move that leaves the other side fewest replies first
      moves = moves.map((q) => {
        const from = put(q, s);
        let n = 0;
        for (const e of at) if (canPlay(e, -s)) n++;
        takeBack(q, s, from);
        return [q, n * 8 - worth[q]];
      }).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
    }
  }
  let best = -Infinity, move = 0;
  for (const q of moves) {
    const from = put(q, s);
    const v = -negamax(-s, depth - 1, -beta, -alpha, false);
    takeBack(q, s, from);
    if (out) return 0;
    if (v > best) { best = v; move = q; }
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  if (depth > 2) { seen[slot] = h; reply[slot] = move; }
  return best;
}

// Search every move for `side`, one deeper each round until the time or `maxDepth` is up; once `solve` or
// fewer squares are empty it goes straight to the end after a few rounds. full: score every move exactly, not
// only the best. Returns [{ move, score }] best first, the depth reached and whether that was the end.
function search(b, side, { timeMs = Infinity, maxDepth = 60, solve = 15, full = false } = {}) {
  load(b); seen.fill(0); nodes = 0; out = false; stopAt = Date.now() + timeMs;
  let list = ORDER.filter((q) => canPlay(q, side)).map((q) => ({ q, v: 0 }));
  let depth = 0, exact = false;
  for (let d = 1; d <= maxDepth && !exact && list.length; d++) {
    const end = d >= empty || (d > 6 && empty <= solve && maxDepth >= solve);
    let alpha = -Infinity;
    const done = [];
    for (const { q, v: before } of list) {
      const from = put(q, side);
      const v = -negamax(-side, end ? 64 : d - 1, -Infinity, full ? Infinity : -alpha, false);
      if (out) break;
      takeBack(q, side, from);
      // whoever moves last in a search looks better than they are: average two depths to even that out
      done.push({ q, v, shown: end || d === 1 || Math.abs(v) >= 1000 ? v : (v + before) / 2 });
      if (v > alpha) alpha = v;
    }
    if (out) {
      // a round cut short: the last round's best was tried first, so anything that beat it is better
      load(b);
      const top = done.reduce((x, y) => (y.v > x.v ? y : x), done[0] || { v: -Infinity });
      if (!full && done.length > 1 && top !== done[0]) list = [list.find((x) => x.q === top.q), ...list.filter((x) => x.q !== top.q)];
      break;
    }
    list = done.sort((x, y) => (full ? y.shown - x.shown : y.v - x.v));
    depth = d; exact = end;
  }
  return { scores: list.map((x) => ({ move: at.indexOf(x.q), score: Math.round(x.shown ?? 0) })), depth, exact };
}

const HARD_MS = 1000, HINT_MS = 400, MEDIUM_QUICK = 0.15;

// Easy: takes a corner more often than not, and otherwise likes the move that flips the most, give or take,
// even if that hands you a corner. It never leaves itself open to losing its last disc.
function beginnerMove(b, moves, side, rnd) {
  const safe = moves.filter((m) => {
    const n = play(b, m, side).board;
    return !legalMoves(n, -side).some((r) => !play(n, r, -side).board.includes(side));
  });
  const from = safe.length ? safe : moves;
  const corner = from.filter((m) => CORNER.has(m));
  if (corner.length && rnd() < 0.6) return corner[Math.floor(rnd() * corner.length)];
  if (rnd() < 0.15) return from[Math.floor(rnd() * from.length)];
  const value = from.map((m) => flipsFor(b, m, side).length + rnd() * 2);
  return from[value.indexOf(Math.max(...value))];
}

// `side`: the colour the computer plays. level: 'easy', 'medium', 'hard', or 'hint' (a good move for the
// person, in under half a second). Returns -1 when there is no move.
export function pickComputerMove(b, level = 'medium', rnd = Math.random, side = CPU, timeMs = 0) {
  const moves = legalMoves(b, side);
  if (moves.length <= 1) return moves.length ? moves[0] : -1;
  if (level === 'easy') return beginnerMove(b, moves, side, rnd);
  if (level === 'medium') {
    if (rnd() < MEDIUM_QUICK) return beginnerMove(b, moves, side, rnd);
    // a free corner is taken unless something is clearly better
    const s = search(b, side, { maxDepth: 2, full: true }).scores.map((x) => ({ m: x.move, v: x.score + (CORNER.has(x.move) ? 40 : 0) + rnd() * 12 }));
    return s.reduce((x, y) => (y.v > x.v ? y : x)).m;
  }
  // the first few moves: any of the good ones, so games don't repeat
  if (level === 'hard' && count(b).empty >= 52) {
    const s = search(b, side, { maxDepth: 5, full: true }).scores, good = s.filter((x) => x.score > s[0].score - 12);
    return good[Math.floor(rnd() * good.length)].move;
  }
  return search(b, side, { timeMs: timeMs || (level === 'hint' ? HINT_MS : HARD_MS) }).scores[0].move;
}

// Post-game review: score every legal move for `side` (from side's point of view; 1000 a disc once the end is
// in reach), searching deeper until the time is up. Returns [{ move, score }] best first, and the depth reached.
export function analysePosition(b, side, timeMs = 600) {
  const { scores, depth } = search(b, side, { timeMs, solve: 13, full: true });
  return { scores, depth };
}
