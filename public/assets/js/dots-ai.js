// Dots and Boxes computer players, without page code (dots-and-boxes.js uses them; tests run them in Node).
// A board of n×n boxes; lines are 'h:r:c' (above box r,c) and 'v:r:c' (left of box r,c); L is a Set of drawn lines.

export function allLines(n) {
  const out = [];
  for (let r = 0; r <= n; r++) for (let c = 0; c < n; c++) out.push('h:' + r + ':' + c);
  for (let r = 0; r < n; r++) for (let c = 0; c <= n; c++) out.push('v:' + r + ':' + c);
  return out;
}
export const sidesOf = (r, c) => ['h:' + r + ':' + c, 'h:' + (r + 1) + ':' + c, 'v:' + r + ':' + c, 'v:' + r + ':' + (c + 1)];
export function boxesOf(n, id) {
  const [t, r, c] = [id[0], +id.split(':')[1], +id.split(':')[2]];
  const out = [];
  if (t === 'h') { if (r > 0) out.push([r - 1, c]); if (r < n) out.push([r, c]); }
  else { if (c > 0) out.push([r, c - 1]); if (c < n) out.push([r, c]); }
  return out;
}
export const count = (L, r, c) => sidesOf(r, c).filter((s) => L.has(s)).length;

// how many boxes the opponent could take in a row after this line is drawn
export function chainSize(L, n, id) {
  const S = new Set(L); S.add(id);
  let taken = 0, again = true;
  while (again) {
    again = false;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (count(S, r, c) === 3) { for (const s of sidesOf(r, c)) if (!S.has(s)) S.add(s); taken++; again = true; }
    }
  }
  return taken;
}

// The double-cross: when the boxes on offer are the last two of a chain, draw the far line instead of taking
// them. The opponent gets those two boxes but must then open the next chain for us. Returns that line, or null.
function doubleCross(L, n) {
  const ready = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (count(L, r, c) === 3) ready.push([r, c]);
  if (ready.length !== 1) return null;
  const [r1, c1] = ready[0];
  const s = sidesOf(r1, c1).find((x) => !L.has(x));            // the line that takes box 1
  const next = boxesOf(n, s).find(([r, c]) => r !== r1 || c !== c1);
  if (!next || count(L, next[0], next[1]) !== 2) return null;  // box 1 isn't joined to a second box
  const f = sidesOf(next[0], next[1]).find((x) => x !== s && !L.has(x));   // box 2's far line
  // the chain must end at box 2: its far line closes no other box and doesn't open one
  const beyond = boxesOf(n, f).find(([r, c]) => r !== next[0] || c !== next[1]);
  if (beyond && count(L, beyond[0], beyond[1]) >= 2) return null;
  return f;
}

// ---------- Hard: exact near the end, and chain counting before that ----------
// The value, for the player who has to open one, of a board that is only chains and loops (their sizes, sorted):
// opening one gives its boxes away, and the other side takes them all or hands back the last two (four of a loop)
// to keep control.
const VALUES = new Map();
function chainValue(chains, loops) {
  if (!chains.length && !loops.length) return 0;
  const key = chains.join() + '|' + loops.join(), known = VALUES.get(key);
  if (known !== undefined) return known;
  const without = (a, i) => a.slice(0, i).concat(a.slice(i + 1));
  let best = -Infinity;
  const open = (size, rest, back, least) => { best = Math.max(best, -Math.max(size + rest, size >= least ? size - 2 * back - rest : -Infinity)); };
  chains.forEach((s, i) => { if (!i || s !== chains[i - 1]) open(s, chainValue(without(chains, i), loops), 2, 3); });
  loops.forEach((s, i) => { if (!i || s !== loops[i - 1]) open(s, chainValue(chains, without(loops, i)), 4, 4); });
  if (VALUES.size < 300000) VALUES.set(key, best);
  return best;
}
const SHAPES = {};
function shape(n) {
  if (SHAPES[n]) return SHAPES[n];
  const names = allLines(n), id = new Map(names.map((l, i) => [l, i]));
  return (SHAPES[n] = { n, names, id, boxes: names.map((l) => boxesOf(n, l).map(([r, c]) => r * n + c)), sides: Array.from({ length: n * n }, (_, b) => sidesOf(Math.floor(b / n), b % n).map((l) => id.get(l))) });
}
// the chains and loops of undrawn boxes
function chainsOf(S, on, cnt) {
  const seen = new Uint8Array(S.n * S.n), chains = [], loops = [];
  for (let b = 0; b < seen.length; b++) {
    if (seen[b] || cnt[b] === 4) continue;
    const todo = [b];
    let size = 0, ends = 0;
    seen[b] = 1;
    while (todo.length) {
      const x = todo.pop();
      size++;
      for (const l of S.sides[x]) {
        if (on[l]) continue;
        const next = S.boxes[l].find((y) => y !== x);
        if (next === undefined) ends++;
        else if (!seen[next]) { seen[next] = 1; todo.push(next); }
      }
    }
    (ends ? chains : loops).push(size);
  }
  const up = (x, y) => x - y;
  return [chains.sort(up), loops.sort(up)];
}
function hardLine(L, n, rnd, ms) {
  const S = shape(n), N = S.names.length, on = new Uint8Array(N), cnt = new Uint8Array(n * n), t0 = performance.now();
  for (const l of L) { const i = S.id.get(l); on[i] = 1; for (const b of S.boxes[i]) cnt[b]++; }
  const free = [];
  for (let i = 0; i < N; i++) if (!on[i]) free.push(i);
  if (free.length <= 16) {
    // few enough lines left to work out every way the game can go
    const bit = new Map(free.map((l, i) => [l, i])), full = (1 << free.length) - 1, memo = new Map();
    const need = S.sides.map((ls) => ls.reduce((m, l) => (on[l] ? m : m | (1 << bit.get(l))), 0));
    const gain = (i, t) => S.boxes[free[i]].filter((b) => (t & need[b]) === need[b]).length;
    const value = (s) => {
      if (s === full) return 0;
      const known = memo.get(s);
      if (known !== undefined) return known;
      let best = -99;
      for (let i = 0; i < free.length; i++) {
        if (s >> i & 1) continue;
        const t = s | (1 << i), g = gain(i, t);
        best = Math.max(best, g ? g + value(t) : -value(t));
      }
      memo.set(s, best);
      return best;
    };
    let best = free[0], top = -Infinity;
    for (let i = 0; i < free.length; i++) {
      const t = 1 << i, g = gain(i, t), v = (g ? g + value(t) : -value(t)) + rnd() * 0.01;
      if (v > top) { top = v; best = free[i]; }
    }
    return S.names[best];
  }
  const isSafe = (cnt, l) => S.boxes[l].every((b) => cnt[b] < 2);
  const take = free.filter((l) => S.boxes[l].some((b) => cnt[b] === 3)), safe = free.filter((l) => isSafe(cnt, l));
  // play the safe lines out at random, then value the chains left: the score from the side to move
  const playOut = (on, cnt) => {
    let sign = 1, sum = 0;
    const rest = free.filter((l) => !on[l]);
    for (;;) {
      const t = rest.find((l) => !on[l] && S.boxes[l].some((b) => cnt[b] === 3));
      if (t !== undefined) { on[t] = 1; for (const b of S.boxes[t]) if (++cnt[b] === 4) sum += sign; continue; }
      let line = -1;
      for (let k = rest.length; k > 0 && line < 0; k--) {
        const j = Math.floor(rnd() * k), l = rest[j];
        rest[j] = rest[k - 1]; rest[k - 1] = l;
        if (!on[l] && isSafe(cnt, l)) line = l;
      }
      if (line < 0) return sum + sign * chainValue(...chainsOf(S, on, cnt));
      on[line] = 1;
      for (const b of S.boxes[line]) cnt[b]++;
      sign = -sign;
    }
  };
  let tries = safe.length ? (take.length ? [take[0]] : safe) : free;
  if (!safe.length && take.length) tries = [...new Set([take[0], S.id.get(doubleCross(L, n) || S.names[take[0]])])];
  if (tries.length === 1) return S.names[tries[0]];
  const sums = tries.map((l) => ({ l, v: 0, k: 0 }));
  do {
    for (const x of sums) {
      const o = on.slice(), c = cnt.slice();
      o[x.l] = 1;
      let got = 0;
      for (const b of S.boxes[x.l]) if (++c[b] === 4) got++;
      x.v += got ? got + playOut(o, c) : -playOut(o, c);
      x.k++;
    }
  } while (performance.now() - t0 < ms);
  return S.names[sums.reduce((a, x) => (x.v / x.k > a.v / a.k ? x : a)).l];
}

// The computer's line. Easy: takes boxes and plays safe most of the time. Medium: takes every box, plays safe
// lines, and when it must give boxes away gives the fewest, but about one line in three is played as Easy would.
// Hard, and hints: looks ahead (above), so it counts the chains and uses the double-cross.
export function pickLine(L, n, lvl = 'medium', rnd = Math.random, ms = 450) {
  if (lvl === 'hard' || lvl === 'hint') return hardLine(L, n, rnd, ms);
  if (lvl === 'medium' && rnd() < 0.3) lvl = 'easy';
  const free = allLines(n).filter((l) => !L.has(l));
  const take = free.filter((l) => boxesOf(n, l).some(([r, c]) => count(L, r, c) === 3));
  const safe = free.filter((l) => boxesOf(n, l).every(([r, c]) => count(L, r, c) < 2));
  // 1. take any box that's ready
  if (take.length && (lvl !== 'easy' || rnd() < 0.8)) return take[0];
  // 2. a safe line that doesn't give a box away
  if (safe.length && (lvl !== 'easy' || rnd() < 0.7)) return safe[Math.floor(rnd() * safe.length)];
  // 3. give away as little as possible
  if (lvl === 'easy') return free[Math.floor(rnd() * free.length)];
  let best = free[0], bv = Infinity;
  for (const l of free) { const v = chainSize(L, n, l); if (v < bv) { bv = v; best = l; } }
  return best;
}
