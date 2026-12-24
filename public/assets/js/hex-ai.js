// Hex computer players, without page code (hex.js uses them through think-worker.js; tests run them in Node).
// An n×n rhombus: b[i] is 0, 1 (black, joins top to bottom) or 2 (white, joins left to right); i = row * n + col.
//   Easy    sees one move ahead, and slips the way a beginner does: a slower move, or forgetting to look at yours
//   Medium  a short search (a set number of play-outs, so it's as strong on a phone as on a computer)
//   Hard    the same search for longer: about 0.8, 1.2 or 2 seconds on 7×7, 9×9 and 11×11
// Every level takes a win in one move and blocks yours.
const NB = [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0]];
const cache = new Map();
function neighbours(n) {
  if (!cache.has(n)) {
    const out = [];
    for (let i = 0; i < n * n; i++) {
      const r = Math.floor(i / n), c = i % n;
      out.push(NB.map(([dr, dc]) => [r + dr, c + dc]).filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n).map(([a, b]) => a * n + b));
    }
    cache.set(n, out);
  }
  return cache.get(n);
}
const startSide = (n, p, i) => (p === 1 ? Math.floor(i / n) === 0 : i % n === 0);
const endSide = (n, p, i) => (p === 1 ? Math.floor(i / n) === n - 1 : i % n === n - 1);

// fewest empty cells p still needs to connect (own stones cost nothing)
export function distance(b, n, p) {
  const nbs = neighbours(n);
  const dist = new Array(n * n).fill(Infinity);
  const dq = [];
  for (let i = 0; i < n * n; i++) if (startSide(n, p, i) && b[i] !== 3 - p) { dist[i] = b[i] === p ? 0 : 1; dq.push(i); }
  while (dq.length) {
    let k = 0; for (let t = 1; t < dq.length; t++) if (dist[dq[t]] < dist[dq[k]]) k = t;
    const i = dq.splice(k, 1)[0];
    if (endSide(n, p, i)) return dist[i];
    for (const j of nbs[i]) {
      if (b[j] === 3 - p) continue;
      const d = dist[i] + (b[j] === p ? 0 : 1);
      if (d < dist[j]) { dist[j] = d; dq.push(j); }
    }
  }
  return 99;
}

// does black (1) join top to bottom on a full board? (on a full Hex board exactly one side has joined)
function blackJoins(b, n, nbs, seen, stack) {
  seen.fill(0); let top = 0;
  for (let c = 0; c < n; c++) if (b[c] === 1) { seen[c] = 1; stack[top++] = c; }
  while (top) {
    const i = stack[--top];
    if (i >= n * (n - 1)) return true;
    for (const j of nbs[i]) if (!seen[j] && b[j] === 1) { seen[j] = 1; stack[top++] = j; }
  }
  return false;
}

// ---------- One move from the end ----------
// the cells where p would join its two sides at once
function winningCells(b, n, p) {
  if (distance(b, n, p) !== 1) return [];
  const out = [];
  for (let i = 0; i < n * n; i++) if (!b[i]) { b[i] = p; if (distance(b, n, p) === 0) out.push(i); b[i] = 0; }
  return out;
}
// a move that can't wait: win now, or stop the opponent winning next turn. -1 if there's none.
function urgent(b, n, p) {
  const win = winningCells(b, n, p);
  if (win.length) return win[0];
  const stop = winningCells(b, n, 3 - p);
  return stop.length ? stop[0] : -1;
}

// ---------- Easy ----------
// Each empty cell is judged by how much it shortens its own path and lengthens yours, then it plays one of
// the best few. One turn in five it looks only at its own path. So its slips are a beginner's, never a stone
// far from the play.
function oneMove(b, n, p, rnd, slips = true) {
  const selfish = slips && rnd() < 0.2, mid = (n - 1) / 2;
  const list = [];
  for (let i = 0; i < n * n; i++) {
    if (b[i]) continue;
    b[i] = p;
    const mine = distance(b, n, p), theirs = distance(b, n, 3 - p);
    b[i] = 0;
    const r = Math.floor(i / n) - mid, c = i % n - mid;
    const out = (Math.abs(r) + Math.abs(c) + Math.abs(r + c)) / 2;   // steps from the centre
    list.push({ i, v: (selfish ? 0.2 : 1) * theirs - 1.1 * mine - 0.12 * out + rnd() * 0.5 });
  }
  list.sort((x, y) => y.v - x.v);
  if (!slips) return list[0].i;
  // mostly the best, sometimes the second to fifth, and none that is much worse than the best
  const few = list.slice(0, 5).filter((x) => x.v > list[0].v - 1.3);
  return few[Math.floor(rnd() ** 2.2 * few.length)].i;
}

// ---------- Medium and Hard: Monte Carlo tree search ----------
// The computer plays the rest of the game out thousands of times, growing a tree towards the moves that win
// most often. Three things make it good at Hex:
// - in the play-outs, a player whose bridge (or link to an edge) is cut answers in its other cell, as people do;
// - on a full board every cell belongs to someone, so each play-out also says something about all the other
//   moves its winner made (RAVE), which is worth many extra play-outs early on;
// - the part of the tree that still applies is kept for the computer's next turn.
const RING = [[-1, 0], [-1, 1], [0, 1], [1, 0], [1, -1], [0, -1]];   // the six neighbours in order round a cell
const links = new Map();
// For each cell m: [stone, stone, other] triples. If both stones are p's and p's opponent plays m, p's bridge
// is saved at `other`. Edges count as stones: cell numbers n*n (top/bottom, black) and n*n + 1 (left/right, white).
function bridgeLinks(n) {
  if (links.has(n)) return links.get(n);
  const T = n * n, L = n * n + 1, out = [];
  for (let m = 0; m < n * n; m++) {
    const r = Math.floor(m / n), c = m % n, list = [];
    const at = (k) => {
      const y = r + RING[k % 6][0], x = c + RING[k % 6][1];
      const inR = y >= 0 && y < n, inC = x >= 0 && x < n;
      return inR && inC ? y * n + x : !inR && inC ? T : inR && !inC ? L : -1;
    };
    for (let k = 0; k < 6; k++) {
      const u = at(k), w = at(k + 1), v = at(k + 2);
      if (w < 0 || w >= n * n || u < 0 || v < 0 || (u >= n * n && v >= n * n)) continue;
      list.push(u, v, w);
    }
    out.push(Int16Array.from(list));
  }
  links.set(n, out);
  return out;
}

const kept = new Map();   // the last search's tree, by board size and colour
const MAX_NODES = 250000;   // keeps the memory small on phones

// Searches until `timeMs` has passed or `playouts` are done. Returns the root of the tree: its kids hold, for
// each move, how often it was tried (visits) and won (wins).
function search(b0, n, p, { timeMs = Infinity, playouts = Infinity, rnd = Math.random, keep = false }) {
  const nbs = neighbours(n), size = n * n, link = bridgeLinks(n);
  const seen = new Uint8Array(size), stack = new Int32Array(size), b = new Int8Array(size + 2), rest = new Int16Array(size);
  let nodes = 0;
  const node = (move, player) => ({ move, player, wins: 0, visits: 0, rw: 0, rv: 0, kids: null });
  let root = null;
  const key = n + ':' + p;
  if (keep && kept.has(key)) {
    // the position two moves on from the last search: carry on from that branch
    const k = kept.get(key), diff = [];
    let same = true;
    for (let i = 0; i < size && same; i++) if (k.b[i] !== b0[i]) { if (k.b[i]) same = false; else diff.push(i); }
    if (same && diff.length === 2) {
      const mine = diff.find((i) => b0[i] === p), theirs = diff.find((i) => b0[i] === 3 - p);
      const a = mine != null && theirs != null && k.root.kids?.find((x) => x.move === mine);
      root = (a && a.kids && a.kids.find((x) => x.move === theirs)) || null;
    }
    kept.delete(key);
  }
  if (!root) root = node(-1, 3 - p);
  const expand = (x, toMove) => {
    x.kids = [];
    for (let i = 0; i < size; i++) if (!b[i]) x.kids.push(node(i, toMove));
    for (let i = x.kids.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x.kids[i], x.kids[j]] = [x.kids[j], x.kids[i]]; }
    nodes += x.kids.length;
  };
  const stop = Date.now() + timeMs;
  const path = [];
  for (let it = 0; it < playouts; it++) {
    if ((it & 31) === 0 && timeMs !== Infinity && Date.now() > stop) break;
    for (let i = 0; i < size; i++) b[i] = b0[i];
    b[size] = 1; b[size + 1] = 2;
    let at = root, toMove = p;
    path.length = 0; path.push(root);
    let last = -1;
    // walk down the tree, to the most promising move each time
    for (;;) {
      if (!at.kids) {
        if (at !== root && (at.visits < 3 || nodes > MAX_NODES)) break;
        expand(at, toMove);
      }
      if (!at.kids.length) break;
      const logN = Math.log(at.visits + 1);
      let pick = null, pv = -Infinity;
      for (const k of at.kids) {
        // what the play-outs say about the move itself, blended with what they say about it in general
        const w = k.rv ? k.rv / (k.rv + k.visits + 0.0015 * k.rv * k.visits) : 0;
        const own = k.visits ? k.wins / k.visits : 0.5, amaf = k.rv ? k.rw / k.rv : 0.5;
        const v = (1 - w) * own + w * amaf + (k.visits ? 0.12 * Math.sqrt(logN / k.visits) : 0.35);
        if (v > pv) { pv = v; pick = k; }
      }
      at = pick; b[at.move] = toMove; last = at.move; toMove = 3 - toMove; path.push(at);
      if (at.visits === 0) break;
    }
    // play the game out
    let left = 0;
    for (let i = 0; i < size; i++) if (!b[i]) rest[left++] = i;
    while (left > 0) {
      let m = -1;
      if (last >= 0) {
        const t = link[last];
        for (let k = 0; k < t.length; k += 3) if (b[t[k]] === toMove && b[t[k + 1]] === toMove && !b[t[k + 2]]) { m = t[k + 2]; break; }
      }
      if (m < 0) {
        // the next empty cell at random (cells already filled by an answer are dropped on the way)
        while (left > 0) { const j = Math.floor(rnd() * left); const x = rest[j]; rest[j] = rest[--left]; if (!b[x]) { m = x; break; } }
        if (m < 0) break;
      }
      b[m] = toMove; last = m; toMove = 3 - toMove;
    }
    const winner = blackJoins(b, n, nbs, seen, stack) ? 1 : 2;
    for (const x of path) {
      x.visits++;
      if (x.player === winner) x.wins++;
      if (x.kids) for (const k of x.kids) if (b[k.move] === k.player) { k.rv++; if (k.player === winner) k.rw++; }
    }
  }
  if (keep) kept.set(key, { b: b0.slice(), root });
  return root;
}

// The move to play from a finished search: the one it tried most. When a game is as good as won, several moves
// win; then the one that finishes soonest, so it doesn't dawdle.
function choice(root, b, n, p) {
  const best = root.kids.reduce((a, k) => (k.visits > a.visits ? k : a));
  const rate = best.wins / best.visits;
  if (rate < 0.9) return best.move;
  let move = best.move, bd = Infinity;
  for (const k of root.kids) {
    if (k.visits < best.visits * 0.1 || k.wins / k.visits < rate - 0.02) continue;
    b[k.move] = p; const d = distance(b, n, p) - (k === best ? 0.5 : 0); b[k.move] = 0;
    if (d < bd) { bd = d; move = k.move; }
  }
  return move;
}

const HARD_MS = { 7: 800, 9: 1200, 11: 2000 };
const MEDIUM_QUICK = 0.75;   // Medium's share of turns played on a quick look (one move ahead), which can miss a trick
const MEDIUM_PLAYOUTS = { 7: 500, 9: 800, 11: 1200 };

// Computer move. lvl: 'easy', 'medium', 'hard', or 'hint' (a good move for the person, in about half a second).
// swap: the swap rule is on, which matters only for the first stone.
export function pickCell(b0, n, p, lvl = 'medium', rnd = Math.random, timeMs = 0, swap = false) {
  const b = b0.slice();
  if (b.every((x) => !x)) return openingCell(n, swap, lvl, rnd);
  const now = urgent(b, n, p);
  if (now >= 0) return now;
  if (lvl === 'easy') return oneMove(b, n, p, rnd);
  if (lvl === 'medium' && rnd() < MEDIUM_QUICK) return oneMove(b, n, p, rnd, false);
  const opt = lvl === 'medium' ? { playouts: MEDIUM_PLAYOUTS[n] || n * n * 10, rnd } : { timeMs: timeMs || (lvl === 'hint' ? 500 : HARD_MS[n] || 1200), rnd, keep: lvl === 'hard' };
  return choice(search(b, n, p, opt), b, n, p);
}
// For the game review: the best move and the move played, each with p's winning chances after it (-1 to 1),
// best first. Both are searched from the position after the move, for the same time, so they can be compared.
export function analyseMove(b, n, p, played, timeMs = 900, rnd = Math.random) {
  const now = urgent(b, n, p);
  const chances = (i, ms) => {
    b[i] = p;
    let v;
    if (distance(b, n, p) === 0) v = 1;
    else if (distance(b, n, 3 - p) === 1) v = -1;
    else { const root = search(b, n, 3 - p, { timeMs: ms, rnd }); const k = root.kids.reduce((x, y) => (y.visits > x.visits ? y : x)); v = 1 - 2 * (k.wins / k.visits); }
    b[i] = 0;
    return v;
  };
  const best = now >= 0 ? now : choice(search(b, n, p, { timeMs: timeMs * 0.5, rnd }), b, n, p);
  const own = { i: played, score: chances(played, timeMs * 0.25) };
  if (best === played) return [own];
  const other = { i: best, score: chances(best, timeMs * 0.25) };
  return other.score > own.score ? [other, own] : [own, other];
}

// ---------- The first stone, and the swap rule ----------
// How often the first player won, in percent, after opening on each cell: from 30 to 54 games a cell that this
// search played against itself. Only the first half of the board, in reading order: the other half is the same
// turned round. It decides for the two outer rows and columns; stones further in are all strong to open with
// (clear on 7×7; on 11×11 the search isn't sharp enough to show it, so the rule is applied there too).
const FIRST_STONE = {
  7: [35, 35, 40, 40, 25, 20, 75, 57, 75, 72, 62, 67, 82, 65, 70, 75, 77, 90, 97, 42, 27, 62, 70, 77, 92],
  9: [53, 40, 43, 43, 43, 53, 46, 26, 60, 63, 40, 66, 56, 40, 40, 43, 63, 63, 43, 53, 60, 60, 50, 56, 63, 46, 46, 56, 56, 70, 60, 70, 70, 83, 66, 50, 63, 60, 46, 53, 80],
  11: [37, 46, 42, 50, 59, 48, 48, 27, 38, 55, 66, 33, 49, 52, 50, 42, 55, 44, 49, 47, 68, 62, 66, 53, 66, 53, 38, 46, 48, 44, 72, 53, 53, 51, 64, 55, 61, 54, 42, 42, 64, 68, 57, 61, 57, 61, 70, 61, 50, 52, 72, 62, 55, 57, 51, 59, 70, 57, 52, 61, 54]
};
const strength = (n, i) => FIRST_STONE[n]?.[Math.min(i, n * n - 1 - i)] ?? 50;
const stepsOut = (n, i) => { const r = Math.floor(i / n) - (n - 1) / 2, c = i % n - (n - 1) / 2; return (Math.abs(r) + Math.abs(c) + Math.abs(r + c)) / 2; };

const inner = (n, i) => { const r = Math.floor(i / n), c = i % n; return Math.min(r, c, n - 1 - r, n - 1 - c) >= 2; };

// Should the second player take over a first stone on cell i? Easy only takes the ones round the centre.
export const wantsSwap = (n, i, lvl = 'hard') => (lvl === 'easy' ? stepsOut(n, i) <= (n > 7 ? 2 : 1) : inner(n, i) || strength(n, i) > 54);

// The computer's first stone. The centre is strongest; but with the swap rule on a strong stone is simply taken,
// so it opens on a fair one near an edge, a different one each game (Easy is less careful about how fair).
// Without the swap rule Easy starts anywhere round the centre.
export function openingCell(n, swap = false, lvl = 'medium', rnd = Math.random) {
  const all = Array.from({ length: n * n }, (_, i) => i);
  const from = swap ? all.filter((i) => !inner(n, i) && strength(n, i) >= 40 && strength(n, i) <= (lvl === 'easy' ? 75 : 60))
    : lvl === 'easy' ? all.filter((i) => stepsOut(n, i) <= (n > 7 ? 2 : 1)) : [];
  return from.length ? from[Math.floor(rnd() * from.length)] : Math.floor(n / 2) * n + Math.floor(n / 2);
}
