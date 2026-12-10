// Five in a Row computer players, without page code (five-in-a-row.js uses them; tests run them in Node).
// A 15×15 board: b[i] is 0 (empty), 1 or 2; i = row * 15 + column.
export const N = 15;
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const rc = (i) => [Math.floor(i / N), i % N];
const idx = (r, c) => (r >= 0 && c >= 0 && r < N && c < N ? r * N + c : -1);

// the five (or more) in a row through point i for player p, or null
export function lineAt(b, i, p) {
  const [r, c] = rc(i);
  for (const [dr, dc] of DIRS) {
    const line = [i];
    for (const s of [1, -1]) { let k = 1; while (true) { const j = idx(r + dr * k * s, c + dc * k * s); if (j < 0 || b[j] !== p) break; line.push(j); k++; } }
    if (line.length >= 5) return line;
  }
  return null;
}

// How good a spot is for player p: counts each direction's run and how many open ends it has.
export function spotValue(b, i, p) {
  const [r, c] = rc(i);
  let total = 0;
  for (const [dr, dc] of DIRS) {
    let count = 1, open = 0;
    for (const s of [1, -1]) {
      let k = 1;
      while (true) { const j = idx(r + dr * k * s, c + dc * k * s); if (j < 0 || b[j] !== p) { if (j >= 0 && b[j] === 0) open++; break; } count++; k++; }
    }
    if (count >= 5) total += 1e6;
    else if (count === 4) total += open === 2 ? 1e5 : open === 1 ? 1e4 : 0;
    else if (count === 3) total += open === 2 ? 5e3 : open === 1 ? 400 : 0;
    else if (count === 2) total += open === 2 ? 300 : open === 1 ? 40 : 0;
    else total += open * 5;
  }
  return total;
}

// empty points within 2 of a stone (the centre on an empty board)
function candidates(b) {
  const out = [];
  const any = b.some((x) => x);
  for (let i = 0; i < N * N; i++) {
    if (b[i]) continue;
    if (!any) { if (i === idx(7, 7)) out.push(i); continue; }
    const [r, c] = rc(i);
    let near = false;
    for (let dr = -2; dr <= 2 && !near; dr++) for (let dc = -2; dc <= 2; dc++) { const j = idx(r + dr, c + dc); if (j >= 0 && b[j]) { near = true; break; } }
    if (near) out.push(i);
  }
  return out;
}

// a point's worth to p this move: its own attack plus blocking the opponent there
const worth = (b, i, p, defendW) => spotValue(b, i, p) + spotValue(b, i, 3 - p) * defendW;
const topSpots = (b, p, k, defendW) => candidates(b).map((i) => ({ i, v: worth(b, i, p, defendW) })).sort((x, y) => y.v - x.v).slice(0, k);

// The whole board's worth to p, who moves next: every run of p's stones along every line, by length and open
// ends, minus the same for the opponent. p's runs count double: the side to move gets to extend them first.
const LINES = (() => {
  const out = [];
  for (const [dr, dc] of DIRS) {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      if (idx(r - dr, c - dc) >= 0) continue;   // start only at a line's first point
      const line = [];
      for (let k = 0; idx(r + dr * k, c + dc * k) >= 0; k++) line.push(idx(r + dr * k, c + dc * k));
      if (line.length >= 5) out.push(line);
    }
  }
  return out;
})();
const RUN = (count, open) => (count >= 5 ? 1e6 : count === 4 ? (open === 2 ? 1e5 : open === 1 ? 1e4 : 0)
  : count === 3 ? (open === 2 ? 5e3 : open === 1 ? 400 : 0) : count === 2 ? (open === 2 ? 300 : open === 1 ? 40 : 0) : 0);
function boardValue(b, p) {
  let mine = 0, theirs = 0;
  for (const line of LINES) {
    let k = 0;
    while (k < line.length) {
      const who = b[line[k]];
      if (!who) { k++; continue; }
      let e = k; while (e < line.length && b[line[e]] === who) e++;
      const open = (k > 0 && !b[line[k - 1]] ? 1 : 0) + (e < line.length && !b[line[e]] ? 1 : 0);
      if (who === p) mine += RUN(e - k, open); else theirs += RUN(e - k, open);
      k = e;
    }
  }
  return mine * 2 - theirs;
}

// Look-ahead for Hard: the side to move tries its 12 most promising points, `depth` moves deep.
const WIN = 1e8;
function negamax(b, p, depth, alpha, beta) {
  const spots = topSpots(b, p, 12, 1);
  if (!spots.length) return 0;
  if (spotValue(b, spots[0].i, p) >= 1e6) return WIN + depth;   // p can make five now
  if (depth === 0) return boardValue(b, p);
  let best = -Infinity;
  for (const { i } of spots) {
    b[i] = p;
    const v = -negamax(b, 3 - p, depth - 1, -beta, -alpha);
    b[i] = 0;
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

// Victory by continuous fours: can p win by making a four on every move (each one forces a single block)
// until a five or an open four? Returns the first move of such a sequence, or -1. Fours in this game must be
// blocked at once, so this finds wins (and, run for the opponent, dangers) far deeper than the main search.
function fourAt(b, i, p) {
  // after p plays i: the empty points that would complete five (the blocks the opponent must make)
  const [r, c] = rc(i);
  const ends = [];
  for (const [dr, dc] of DIRS) {
    let count = 1; const open = [];
    for (const s of [1, -1]) {
      let k = 1;
      while (true) { const j = idx(r + dr * k * s, c + dc * k * s); if (j < 0 || b[j] !== p) { if (j >= 0 && b[j] === 0) open.push(j); break; } count++; k++; }
    }
    if (count === 4) ends.push(...open);
  }
  return ends;
}
export function vcf(b, p, depth = 8) {
  if (depth <= 0) return -1;
  const o = 3 - p;
  const cands = candidates(b);
  if (cands.some((i) => spotValue(b, i, o) >= 1e6)) return -1;   // they have a four of their own: no time
  for (const i of cands) {
    if (spotValue(b, i, p) >= 1e6) return i;                    // five
    b[i] = p;
    const ends = fourAt(b, i, p);
    let wins = false;
    if (ends.length >= 2) wins = true;                          // an open four (or two fours): can't stop both
    else if (ends.length === 1) {
      const j = ends[0];
      b[j] = o;
      wins = !lineAt(b, j, o) && vcf(b, p, depth - 1) >= 0;
      b[j] = 0;
    }
    b[i] = 0;
    if (wins) return i;
  }
  return -1;
}

// Easy and Medium score each point by itself (Easy with much more randomness and less care about blocking).
// Hard looks for a forced win by fours, avoids moves that allow one, and otherwise searches 4 moves ahead over
// the most promising points, so it sees double threats coming and sets up its own.
export function pickSpot(b, p, lvl = 'medium', rnd = Math.random) {
  if (lvl !== 'hard') {
    // every level takes a five and stops yours (missing those looks absurd, not human); after that Easy
    // judges loosely (it often misses your open three), Medium carefully
    const cands = candidates(b);
    const five = cands.find((i) => spotValue(b, i, p) >= 1e6) ?? cands.find((i) => spotValue(b, i, 3 - p) >= 1e6);
    if (five != null) return five;
    const defendW = lvl === 'easy' ? 0.3 : 0.85;
    const noise = lvl === 'easy' ? 15000 : 200;
    let best = -1, bv = -Infinity;
    for (const i of cands) {
      const v = worth(b, i, p, defendW) + rnd() * (noise + 1);
      if (v > bv) { bv = v; best = i; }
    }
    return best;
  }
  const spots = topSpots(b, p, 12, 1);
  if (spots.length === 1 || spotValue(b, spots[0].i, p) >= 1e6) return spots[0].i;   // the only move, or a win
  const block = candidates(b).find((i) => spotValue(b, i, 3 - p) >= 1e6);
  if (block != null) return block;                                                     // stop their five
  const win = vcf(b, p);
  if (win >= 0) return win;                                                            // a forced win by fours
  let best = spots[0].i, bv = -Infinity;
  for (const { i } of spots) {
    b[i] = p;
    // a move that lets them win by fours is as bad as losing
    const v = vcf(b, 3 - p, 6) >= 0 ? -WIN : -negamax(b, 3 - p, 3, -Infinity, Infinity) + rnd();
    b[i] = 0;
    if (v > bv) { bv = v; best = i; }
  }
  return best;
}
