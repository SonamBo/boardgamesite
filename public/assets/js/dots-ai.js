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

// The computer's line. Easy: takes boxes and plays safe most of the time. Medium: takes every box, plays
// safe lines, and when it must give boxes away gives the fewest. Hard: the same, but in the endgame it keeps
// control with the double-cross (hands over the last 2 boxes of a chain so you must open the next one).
export function pickLine(L, n, lvl = 'medium', rnd = Math.random) {
  const free = allLines(n).filter((l) => !L.has(l));
  const take = free.filter((l) => boxesOf(n, l).some(([r, c]) => count(L, r, c) === 3));
  const safe = free.filter((l) => boxesOf(n, l).every(([r, c]) => count(L, r, c) < 2));
  if (lvl === 'hard' && take.length && !safe.some((l) => !take.includes(l))) {
    // no safe lines left: taking everything would leave us to open the next chain
    const f = doubleCross(L, n);
    if (f) {
      let open = 0;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (count(L, r, c) < 4) open++;
      if (open - 2 >= 3) return f;   // worth it only when more than the 2 handed over is still to play for
    }
  }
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
