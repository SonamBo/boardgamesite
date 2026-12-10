// Hex computer players, without page code (hex.js uses them; think-worker.js runs Hard; tests run them in Node).
// An n×n rhombus: b[i] is 0, 1 (gold, joins top to bottom) or 2 (ivory, joins left to right); i = row * n + col.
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

// does gold (1) join top to bottom on a full board? (on a full Hex board exactly one side has joined)
function goldJoins(b, n, nbs, seen, stack) {
  seen.fill(0); let top = 0;
  for (let c = 0; c < n; c++) if (b[c] === 1) { seen[c] = 1; stack[top++] = c; }
  while (top) {
    const i = stack[--top];
    if (i >= n * (n - 1)) return true;
    for (const j of nbs[i]) if (!seen[j] && b[j] === 1) { seen[j] = 1; stack[top++] = j; }
  }
  return false;
}

// Easy and Medium: each empty cell judged by how much it shortens its own path and lengthens yours.
function quickPick(b, n, p, lvl, rnd) {
  const empties = b.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
  const noise = lvl === 'easy' ? 3 : 0.8;
  let best = empties[0], bv = -Infinity;
  for (const i of empties) {
    b[i] = p;
    const mine = distance(b, n, p), theirs = distance(b, n, 3 - p);
    b[i] = 3 - p; const block = distance(b, n, 3 - p); b[i] = 0;
    const v = theirs - mine * 1.1 - block * 0.2 + rnd() * noise;
    if (v > bv) { bv = v; best = i; }
  }
  return best;
}

// Hard: Monte Carlo tree search. It plays the rest of the game out at random thousands of times, growing a
// tree towards the moves that win most often, for about `timeMs`, and plays the move it explored most.
function treePick(b0, n, p, timeMs, rnd) {
  const nbs = neighbours(n), size = n * n;
  const seen = new Uint8Array(size), stack = new Int32Array(size), b = new Int8Array(size);
  const empties0 = [];
  for (let i = 0; i < size; i++) if (!b0[i]) empties0.push(i);
  const node = (move, player, free) => ({ move, player, wins: 0, visits: 0, kids: [], untried: free });
  const shuffled = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const root = node(-1, 3 - p, shuffled(empties0.slice()));
  const stop = Date.now() + timeMs;
  for (let it = 0; ; it++) {
    if ((it & 63) === 0 && Date.now() > stop) break;
    for (let i = 0; i < size; i++) b[i] = b0[i];
    let at = root, toMove = p;
    const path = [root];
    // walk down the tree, choosing the most promising child (UCT)
    while (!at.untried.length && at.kids.length) {
      const logN = Math.log(at.visits);
      let pick = at.kids[0], pv = -Infinity;
      for (const k of at.kids) { const v = k.wins / k.visits + 0.6 * Math.sqrt(logN / k.visits); if (v > pv) { pv = v; pick = k; } }
      at = pick; b[at.move] = toMove; toMove = 3 - toMove; path.push(at);
    }
    // add one new move to the tree
    if (at.untried.length) {
      const m = at.untried.pop();
      b[m] = toMove;
      const free = []; for (let i = 0; i < size; i++) if (!b[i]) free.push(i);
      const kid = node(m, toMove, shuffled(free));
      at.kids.push(kid); at = kid; toMove = 3 - toMove; path.push(at);
    }
    // fill the rest of the board at random and see who joined
    const rest = []; for (let i = 0; i < size; i++) if (!b[i]) rest.push(i);
    shuffled(rest);
    for (let k = 0; k < rest.length; k++) b[rest[k]] = k % 2 === 0 ? toMove : 3 - toMove;
    const winner = goldJoins(b, n, nbs, seen, stack) ? 1 : 2;
    for (const x of path) { x.visits++; if (x.player === winner) x.wins++; }
  }
  if (!root.kids.length) return empties0[0];
  return root.kids.reduce((a, k) => (k.visits > a.visits ? k : a)).move;
}

export function pickCell(b, n, p, lvl = 'medium', rnd = Math.random, timeMs = 1200) {
  const empties = b.filter((x) => !x).length;
  if (empties === n * n) return Math.floor(n / 2) * n + Math.floor(n / 2);   // open in the centre
  if (lvl === 'hard') return treePick(b, n, p, timeMs, rnd);
  return quickPick(b, n, p, lvl, rnd);
}
