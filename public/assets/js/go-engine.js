// Go on a 9×9 board: rules, scoring and a Monte Carlo computer player. No page code.
// Points 0..80; 0 empty, 1 black, 2 white.
export const N = 9, KOMI = 6.5;
const NB = Array.from({ length: N * N }, (_, i) => {
  const r = Math.floor(i / N), c = i % N, out = [];
  if (r > 0) out.push(i - N); if (r < N - 1) out.push(i + N); if (c > 0) out.push(i - 1); if (c < N - 1) out.push(i + 1);
  return out;
});
export const neighbours = (i) => NB[i];

// the group containing i and whether it has a liberty
function group(b, i) {
  const col = b[i], stones = [i], seen = new Uint8Array(N * N);
  seen[i] = 1;
  let libs = 0;
  for (let k = 0; k < stones.length; k++) {
    for (const j of NB[stones[k]]) {
      if (seen[j]) continue;
      seen[j] = 1;
      if (b[j] === col) stones.push(j); else if (!b[j]) libs++;
    }
  }
  return { stones, libs };
}
// Play a stone; returns the new board and captures, or null if illegal. `prev` is the board before the opponent's last move (simple ko).
export function play(b, i, col, prev) {
  if (b[i]) return null;
  const nb = b.slice();
  nb[i] = col;
  const opp = 3 - col;
  let captured = 0;
  for (const j of NB[i]) {
    if (nb[j] === opp) { const g = group(nb, j); if (!g.libs) { for (const s of g.stones) nb[s] = 0; captured += g.stones.length; } }
  }
  if (!group(nb, i).libs) return null; // suicide
  if (prev && captured === 1 && nb.every((v, k) => v === prev[k])) return null; // ko
  return { b: nb, captured };
}
// is i an eye of col (all neighbours col, and not a false eye in the middle)?
function isEye(b, i, col) {
  if (b[i]) return false;
  for (const j of NB[i]) if (b[j] !== col) return false;
  const r = Math.floor(i / N), c = i % N;
  let bad = 0, diag = 0;
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    const rr = r + dr, cc = c + dc;
    if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
    diag++;
    if (b[rr * N + cc] === 3 - col) bad++;
  }
  return diag === 4 ? bad <= 1 : bad === 0;
}

// Area score: stones plus empty regions bordered by only one colour. Returns black − white − komi.
export function score(b, dead = null) {
  const bb = b.slice();
  if (dead) dead.forEach((i) => { bb[i] = 0; });
  let black = 0, white = 0;
  const seen = new Uint8Array(N * N);
  const owner = new Int8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    if (bb[i] === 1) { black++; owner[i] = 1; } else if (bb[i] === 2) { white++; owner[i] = 2; }
    else if (!seen[i]) {
      const region = [i]; seen[i] = 1; let touch = 0;
      for (let k = 0; k < region.length; k++) for (const j of NB[region[k]]) {
        if (bb[j]) touch |= bb[j]; else if (!seen[j]) { seen[j] = 1; region.push(j); }
      }
      if (touch === 1) { black += region.length; region.forEach((x) => { owner[x] = 1; }); }
      if (touch === 2) { white += region.length; region.forEach((x) => { owner[x] = 2; }); }
    }
  }
  return { diff: black - white - KOMI, black, white: white + KOMI, owner };
}

// Random numbers for playouts; deadStones swaps in its own.
let R = Math.random;
// One random game to the end; returns the final board.
function playout(b0, col, prev0) {
  let b = b0, c = col, passes = 0, prev = prev0;
  for (let n = 0; n < 200 && passes < 2; n++) {
    const empties = [];
    for (let i = 0; i < N * N; i++) if (!b[i] && !isEye(b, i, c)) empties.push(i);
    let moved = false;
    // try a few random points
    for (let t = empties.length; t > 0; t--) {
      const k = Math.floor(R() * t);
      const i = empties[k];
      empties[k] = empties[t - 1];
      const r = play(b, i, c, prev);
      if (r) { prev = b; b = r.b; moved = true; break; }
    }
    passes = moved ? 0 : passes + 1;
    c = 3 - c;
  }
  return b;
}

// Which stones are dead at the end of the game. The rest is played out many times at random, and each point goes to
// whoever usually ends up with it; a group whose points usually end up the other side's is dead. Whole groups live
// or die together. The random numbers come from the position itself, so the same board always gives the same
// answer, on both devices of an online game too.
export function deadStones(b, samples = 700) {
  let seed = b.reduce((h, v, i) => Math.imul(h ^ (v * 83 + i), 16777619) >>> 0, 2166136261);
  R = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const own = new Float32Array(N * N);
  try {
    for (let s = 0; s < samples; s++) {
      const o = score(playout(b, 1 + (s % 2), null)).owner;
      for (let i = 0; i < N * N; i++) own[i] += o[i] === 1 ? 1 : o[i] === 2 ? -1 : 0;
    }
  } finally { R = Math.random; }
  const seen = new Uint8Array(N * N), dead = [];
  for (let i = 0; i < N * N; i++) {
    if (!b[i] || seen[i]) continue;
    const g = group(b, i).stones;
    let mean = 0;
    for (const j of g) { seen[j] = 1; mean += own[j]; }
    mean /= g.length * samples;
    if (b[i] === 1 ? mean < -0.15 : mean > 0.15) dead.push(...g);
  }
  return dead;
}
// The stones a player means when they tap one to mark it dead or alive: its group, and the groups of the same
// colour in the same area (nothing but empty points between them).
export function sameArea(b, i) {
  const col = b[i], out = [], q = [i], seen = new Uint8Array(N * N);
  seen[i] = 1;
  while (q.length) { const x = q.pop(); if (b[x] === col) out.push(x); for (const j of NB[x]) if (!seen[j] && (b[j] === col || !b[j])) { seen[j] = 1; q.push(j); } }
  return out;
}

// The legal moves for col (not filling its own eyes), each with a small prior: captures are good, and early on
// the edge is a poor place to play.
function candidates(b, col, prev) {
  const cands = [];
  const stones = b.filter(Boolean).length;
  for (let i = 0; i < N * N; i++) {
    if (b[i] || isEye(b, i, col)) continue;
    const r = play(b, i, col, prev);
    if (r) {
      const rr = Math.floor(i / N), cc = i % N, line = Math.min(rr, cc, N - 1 - rr, N - 1 - cc);
      const early = stones < 30 ? (line === 0 ? -0.15 : line === 1 ? -0.04 : 0) : 0;
      cands.push({ i, r, wins: 0, n: 0, bonus: r.captured * 0.08 + early });
    }
  }
  return cands;
}
const wonBy = (end, col) => { const d = score(end).diff; return (col === 1 && d > 0) || (col === 2 && d < 0); };

// Hard: Monte Carlo tree search. Instead of judging each move only by random games played straight after it,
// it grows a tree of the most promising replies and counter-replies, so it reads a few moves ahead.
function treeMove(b0, col, prev0, ms) {
  const mk = (i, player, b, prev) => ({ i, player, b, prev, wins: 0, visits: 0, kids: null });
  const root = mk(-1, 3 - col, b0, prev0);
  const expand = (nd) => {
    const toMove = 3 - nd.player;
    // the prior counts as a few games already played, so a capture or a good point is tried first
    nd.kids = candidates(nd.b, toMove, nd.prev).map((c) => { const k = mk(c.i, toMove, c.r.b, nd.b); k.visits = 4; k.wins = 4 * Math.max(0, Math.min(1, 0.5 + c.bonus)); return k; });
  };
  expand(root);
  if (!root.kids.length) return { pass: true };
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    let nd = root;
    const path = [root];
    while (nd.kids && nd.kids.length) {
      const logN = Math.log(nd.visits + 1);
      let pick = nd.kids[0], pv = -Infinity;
      for (const k of nd.kids) { const v = k.wins / k.visits + 0.7 * Math.sqrt(logN / k.visits); if (v > pv) { pv = v; pick = k; } }
      nd = pick; path.push(nd);
      if (!nd.kids) { if (nd.visits >= 8) expand(nd); break; }   // grow the tree where it's been visited enough
    }
    const won = wonBy(playout(nd.b, 3 - nd.player, nd.prev), 1) ? 1 : 2;
    for (const x of path) { x.visits++; if (x.player === won) x.wins++; }
  }
  const best = root.kids.reduce((a, k) => (k.visits > a.visits ? k : a));
  return { i: best.i, winrate: best.wins / best.visits };
}

// What a beginner sees: a capture, a stone of theirs about to be captured, a stone to threaten, or simply a point
// near the middle of the action. Easy plays about half its moves like this.
function casual(cands, b, col) {
  const any = (l) => l[Math.floor(Math.random() * l.length)];
  const cap = cands.filter((c) => c.r.captured);
  if (cap.length) return cap.reduce((a, c) => (c.r.captured > a.r.captured ? c : a));
  const mine = [], stones = b.filter(Boolean).length;
  b.forEach((v, i) => { if (v === col && group(b, i).libs === 1) mine.push(i); });
  const save = mine.length ? cands.filter((c) => mine.some((i) => group(c.r.b, i).libs > 1)) : [];
  if (save.length) return any(save);
  const ok = cands.filter((c) => group(c.r.b, c.i).libs > 1);
  const threat = ok.filter((c) => NB[c.i].some((j) => b[j] === 3 - col && group(c.r.b, j).libs === 1));
  if (threat.length && Math.random() < 0.6) return any(threat);
  const near = ok.filter((c) => stones > 14 || Math.min(Math.floor(c.i / N), c.i % N, N - 1 - Math.floor(c.i / N), N - 1 - (c.i % N)) >= 2);
  return near.length && stones < 55 ? any(near) : null;
}

// Easy and Medium: flat Monte Carlo, trying each move with random games and keeping the one that wins most
// often (Easy with less time and some randomness, and every other move as a beginner would). Hard, and hints:
// the tree search above, for about 2 seconds (a hint: 1 second).
export function bestMove(b, col, prev, level = 'medium', msOverride = 0) {
  const ms = msOverride || { easy: 80, medium: 900, hard: 2200, hint: 1000 }[level] || 900;
  if (level === 'hard' || level === 'hint') return treeMove(b, col, prev, ms);
  const cands = candidates(b, col, prev);
  if (!cands.length) return { pass: true };
  if (level === 'easy' && Math.random() < 0.5) { const c = casual(cands, b, col); if (c) return { i: c.i, winrate: 0.5 }; }
  const stop = Date.now() + ms;
  let rounds = 0;
  while (Date.now() < stop) {
    for (const c of cands) {
      if (wonBy(playout(c.r.b, 3 - col, b), col)) c.wins++;
      c.n++;
    }
    rounds++;
    if (rounds > 400) break;
  }
  let best = null, bv = -1;
  for (const c of cands) {
    const v = c.wins / c.n + c.bonus + (level === 'easy' ? Math.random() * 0.25 : 0);
    if (v > bv) { bv = v; best = c; }
  }
  // resign-free pass: if every move loses badly late in the game, or the position is settled, pass
  return { i: best.i, winrate: best.wins / best.n };
}
export { isEye, group };
