// Peg Solitaire's board and solver, shared by the page (hints, "one peg isn't possible any more"), its worker and the tests.
// The page's board is 49 squares (7 × 7, row by row); the solver packs the 33 holes into two numbers.
export const ON = (r, c) => r >= 0 && c >= 0 && r < 7 && c < 7 && (r >= 2 && r <= 4 || c >= 2 && c <= 4);
export const CENTRE = 24;
const HOLES = Array.from({ length: 49 }, (_, i) => i).filter((i) => ON(Math.floor(i / 7), i % 7));
const NTH = new Map(HOLES.map((i, k) => [i, k]));
export const JUMPS = [];
for (const i of HOLES) {
  const r = Math.floor(i / 7), c = i % 7;
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (ON(r + 2 * dr, c + 2 * dc)) JUMPS.push({ from: i, over: i + dr * 7 + dc, to: i + 2 * (dr * 7 + dc) });
}
// holes 0–16 in the low number, 17–32 in the high one
const bit = (i) => { const k = NTH.get(i); return k < 17 ? [1 << k, 0] : [0, 1 << (k - 17)]; };
const J = JUMPS.map((j) => {
  const [a, b, c] = [bit(j.from), bit(j.over), bit(j.to)];
  return { ...j, fl: a[0] | b[0], fh: a[1] | b[1], tl: c[0], th: c[1], xl: a[0] | b[0] | c[0], xh: a[1] | b[1] | c[1] };
});
const pack = (pegs) => pegs.reduce((v, p, i) => { if (p) { const b = bit(i); v[0] |= b[0]; v[1] |= b[1]; } return v; }, [0, 0]);
const count = (v) => { let n = 0; while (v) { v &= v - 1; n++; } return n; };

// The eight ways to turn the board, as tables, so positions that are the same puzzle are searched once.
const TURNS = [(r, c) => [r, c], (r, c) => [c, 6 - r], (r, c) => [6 - r, 6 - c], (r, c) => [6 - c, r], (r, c) => [r, 6 - c], (r, c) => [6 - r, c], (r, c) => [c, r], (r, c) => [6 - c, 6 - r]]
  .map((f) => HOLES.map((i) => { const [r, c] = f(Math.floor(i / 7), i % 7); return NTH.get(r * 7 + c); }));
const P = 2 ** 17;
// value of each byte-sized piece under each turn
const TABLE = TURNS.map((t) => [0, 11, 22].map((s) => Float64Array.from({ length: 2048 }, (_, v) => { let x = 0; for (let k = 0; k < 11; k++) if (v >> k & 1 && s + k < 33) x += 2 ** t[s + k]; return x; })));
function same(l, h) {
  // 33 bits cut in three elevens
  const a = l & 2047, b = (l >>> 11) | (h & 31) << 6, c = h >>> 5;
  let best = Infinity;
  for (const t of TABLE) { const v = t[0][a] + t[1][b] + t[2][c]; if (v < best) best = v; }
  return best;
}
// Jumps to one peg from here: [{ from, over, to }, …], null when it's no longer possible, undefined when time runs out.
export function solve(pegs, ms = 1500) {
  const [l0, h0] = pack(pegs), end = Date.now() + ms, dead = new Set(), path = [];
  let ticks = 0, out = false;
  const go = (l, h, n) => {
    if (n === 1) return true;
    const id = same(l, h);
    if (dead.has(id)) return false;
    if (!(++ticks & 1023) && Date.now() > end) { out = true; return false; }
    const tries = [];
    for (const j of J) if ((l & j.xl) === j.fl && (h & j.xh) === j.fh) tries.push(j);
    for (const j of tries) {
      path.push(j);
      if (go(l & ~j.fl | j.tl, h & ~j.fh | j.th, n - 1)) return true;
      path.pop();
      if (out) return false;
    }
    dead.add(id);
    return false;
  };
  const ok = go(l0, h0, count(l0) + count(h0));
  return ok ? path.map(({ from, over, to }) => ({ from, over, to })) : out ? undefined : null;
}
