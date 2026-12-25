// Sudoku: makes puzzles with exactly one solution, and checks them. No page code.
// A grid is an array of 81 numbers, 0 for empty.

const ROW = (i) => Math.floor(i / 9);
const COL = (i) => i % 9;
const BOX = (i) => Math.floor(ROW(i) / 3) * 3 + Math.floor(COL(i) / 3);

// The 20 cells that share a row, column or box with each cell.
export const PEERS = Array.from({ length: 81 }, (_, i) => {
  const out = [];
  for (let j = 0; j < 81; j++) if (j !== i && (ROW(j) === ROW(i) || COL(j) === COL(i) || BOX(j) === BOX(i))) out.push(j);
  return out;
});
export { ROW, COL, BOX };

const bit = (n) => 1 << n;
const ALL = 0b1111111110; // bits 1..9

function masks(grid) {
  const r = new Array(9).fill(0), c = new Array(9).fill(0), b = new Array(9).fill(0);
  for (let i = 0; i < 81; i++) {
    const v = grid[i];
    if (v) { r[ROW(i)] |= bit(v); c[COL(i)] |= bit(v); b[BOX(i)] |= bit(v); }
  }
  return { r, c, b };
}
const popcount = (x) => { let n = 0; while (x) { x &= x - 1; n++; } return n; };

// Counts solutions up to `limit` (2 is enough to know a puzzle is unique). Fills `out` with the first one.
export function countSolutions(grid, limit = 2, out = null, rand = null) {
  const g = grid.slice();
  const { r, c, b } = masks(g);
  let count = 0;
  function search() {
    // the empty cell with the fewest options
    let best = -1, bestOpts = 0, bestN = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const opts = ALL & ~(r[ROW(i)] | c[COL(i)] | b[BOX(i)]);
      const n = popcount(opts);
      if (n < bestN) { best = i; bestOpts = opts; bestN = n; if (n <= 1) break; }
    }
    if (best < 0) { count++; if (out && count === 1) out.splice(0, 81, ...g); return count >= limit; }
    if (!bestN) return false;
    const digits = [];
    for (let v = 1; v <= 9; v++) if (bestOpts & bit(v)) digits.push(v);
    if (rand) for (let k = digits.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [digits[k], digits[j]] = [digits[j], digits[k]]; }
    const R = ROW(best), C = COL(best), B = BOX(best);
    for (const v of digits) {
      g[best] = v; r[R] |= bit(v); c[C] |= bit(v); b[B] |= bit(v);
      if (search()) return true;
      g[best] = 0; r[R] &= ~bit(v); c[C] &= ~bit(v); b[B] &= ~bit(v);
    }
    return false;
  }
  search();
  return count;
}

// ---------- Solving the way people do ----------
// The 27 units: each row, column and box. UNIT_NAME says which kind a unit is (k % 3) and its number.
const UNITS = [];
for (let k = 0; k < 9; k++) for (const F of [ROW, COL, BOX]) UNITS.push(Array.from({ length: 81 }, (_, i) => i).filter((i) => F(i) === k));
const KIND = ['row', 'column', 'box'];
const digitsOf = (m) => { const out = []; for (let v = 1; v <= 9; v++) if (m & bit(v)) out.push(v); return out; };
const sees = Array.from({ length: 81 }, (_, i) => new Set(PEERS[i]));

// How hard each method is. 1: the only place in a box. 2: the only place in a row or column, or the only number
// for a square. 3: pairs, triples and pointing numbers (all three are in the lessons). 4: the methods experts use.
const GRADE = { box: 1, line: 2, cell: 2, 'naked pair': 3, 'naked triple': 3, 'pointing numbers': 3, 'box-line reduction': 4, 'hidden pair': 4, 'hidden triple': 4, 'X-wing': 4, swordfish: 4, 'XY-wing': 4, colouring: 4 };

// Walks through a puzzle one method at a time, always the easiest that works.
// Each step is { i, v, how, unit } (a number placed; unit is an index into UNITS or -1) or { tech, unit } (options ruled out).
class Solver {
  constructor(grid) {
    this.g = grid.slice();
    this.c = grid.map((v, i) => (v ? 0 : PEERS[i].reduce((m, j) => m & ~bit(grid[j]), ALL)));
    this.why = new Map();   // option (square * 10 + number) → the method that ruled it out
  }
  put(i, v) { this.g[i] = v; this.c[i] = 0; for (const j of PEERS[i]) this.c[j] &= ~bit(v); }
  cut(cells, m, tech, unit) {
    let hit = false;
    for (const j of cells) if (this.c[j] & m) {
      for (const v of digitsOf(this.c[j] & m)) this.why.set(j * 10 + v, { tech, unit });
      this.c[j] &= ~m; hit = true;
    }
    return hit ? { tech, unit } : null;
  }
  spots(u, v) { return UNITS[u].filter((i) => this.c[i] & bit(v)); }
  // a number that can be placed now; `only` limits it to one square
  single(only = -1) {
    for (const kind of [2, 0, 1]) for (let k = 0; k < 9; k++) for (let v = 1; v <= 9; v++) {
      const w = this.spots(k * 3 + kind, v);
      if (w.length === 1 && (only < 0 || w[0] === only)) return { i: w[0], v, how: kind === 2 ? 'box' : 'line', unit: k * 3 + kind };
    }
    for (let i = 0; i < 81; i++) if (this.c[i] && popcount(this.c[i]) === 1 && (only < 0 || i === only)) return { i, v: digitsOf(this.c[i])[0], how: 'cell', unit: -1 };
    return null;
  }
  naked(n, tech) {
    for (let u = 0; u < 27; u++) {
      const e = UNITS[u].filter((i) => this.c[i] && popcount(this.c[i]) <= n);
      const rec = (s, m, a) => {
        if (a.length === n) return popcount(m) === n ? this.cut(UNITS[u].filter((i) => !a.includes(i)), m, tech, u) : null;
        for (let k = s; k < e.length; k++) { const mm = m | this.c[e[k]]; if (popcount(mm) <= n) { const r = rec(k + 1, mm, [...a, e[k]]); if (r) return r; } }
        return null;
      };
      const r = rec(0, 0, []);
      if (r) return r;
    }
    return null;
  }
  hidden(n, tech) {
    for (let u = 0; u < 27; u++) {
      const vs = [];
      for (let v = 1; v <= 9; v++) { const w = this.spots(u, v); if (w.length && w.length <= n) vs.push([v, w]); }
      const rec = (s, m, cells, k) => {
        if (k === n) return cells.size === n ? this.cut([...cells], ALL & ~m, tech, u) : null;
        for (let j = s; j < vs.length; j++) { const c2 = new Set([...cells, ...vs[j][1]]); if (c2.size <= n) { const r = rec(j + 1, m | bit(vs[j][0]), c2, k + 1); if (r) return r; } }
        return null;
      };
      const r = rec(0, 0, new Set(), 0);
      if (r) return r;
    }
    return null;
  }
  pointing() {
    for (let b = 0; b < 9; b++) for (let v = 1; v <= 9; v++) {
      const w = this.spots(b * 3 + 2, v);
      if (w.length < 2) continue;
      for (const kind of [0, 1]) {
        const F = kind ? COL : ROW;
        if (!w.every((i) => F(i) === F(w[0]))) continue;
        const r = this.cut(UNITS[F(w[0]) * 3 + kind].filter((i) => BOX(i) !== b), bit(v), 'pointing numbers', b * 3 + 2);
        if (r) return r;
      }
    }
    return null;
  }
  boxLine() {
    for (let k = 0; k < 9; k++) for (const kind of [0, 1]) for (let v = 1; v <= 9; v++) {
      const u = k * 3 + kind, w = this.spots(u, v);
      if (w.length < 2 || !w.every((i) => BOX(i) === BOX(w[0]))) continue;
      const r = this.cut(UNITS[BOX(w[0]) * 3 + 2].filter((i) => !UNITS[u].includes(i)), bit(v), 'box-line reduction', u);
      if (r) return r;
    }
    return null;
  }
  // X-wing (n = 2) and swordfish (n = 3): one number held to the same n columns in n rows, or the other way round
  fish(n, tech) {
    for (let v = 1; v <= 9; v++) for (const kind of [0, 1]) {
      const G = kind ? ROW : COL, lines = [];
      for (let k = 0; k < 9; k++) { const w = this.spots(k * 3 + kind, v); if (w.length >= 2 && w.length <= n) lines.push([k, new Set(w.map(G))]); }
      const rec = (s, ks, across) => {
        if (ks.length === n) {
          if (across.size !== n) return null;
          const F = kind ? COL : ROW;
          return this.cut([...across].flatMap((x) => UNITS[x * 3 + 1 - kind]).filter((i) => !ks.includes(F(i))), bit(v), tech, -1);
        }
        for (let j = s; j < lines.length; j++) { const a = new Set([...across, ...lines[j][1]]); if (a.size <= n) { const r = rec(j + 1, [...ks, lines[j][0]], a); if (r) return r; } }
        return null;
      };
      const r = rec(0, [], new Set());
      if (r) return r;
    }
    return null;
  }
  xyWing() {
    const two = []; for (let i = 0; i < 81; i++) if (popcount(this.c[i]) === 2) two.push(i);
    for (const p of two) for (const a of two) {
      if (!sees[p].has(a)) continue;
      const x = this.c[p] & this.c[a];
      if (popcount(x) !== 1) continue;
      const z = this.c[a] & ~x, y = this.c[p] & ~x;
      for (const b of two) if (b !== a && sees[p].has(b) && this.c[b] === (y | z)) {
        const r = this.cut(PEERS[a].filter((i) => i !== p && sees[b].has(i)), z, 'XY-wing', -1);
        if (r) return r;
      }
    }
    return null;
  }
  // Colouring: where a number has only two places in a unit, one is right and the other wrong, along a whole chain.
  colour() {
    for (let v = 1; v <= 9; v++) {
      const links = new Map();
      for (let u = 0; u < 27; u++) { const w = this.spots(u, v); if (w.length === 2) { const [a, b] = w; for (const [x, y] of [[a, b], [b, a]]) { if (!links.has(x)) links.set(x, []); links.get(x).push(y); } } }
      const seen = new Set();
      for (const s of links.keys()) {
        if (seen.has(s)) continue;
        const side = new Map([[s, 0]]), q = [s];
        while (q.length) { const i = q.pop(); seen.add(i); for (const j of links.get(i)) if (!side.has(j)) { side.set(j, 1 - side.get(i)); q.push(j); } }
        const A = [...side.keys()].filter((i) => !side.get(i)), B = [...side.keys()].filter((i) => side.get(i));
        for (const S of [A, B]) if (S.some((i) => S.some((j) => sees[i].has(j)))) { const r = this.cut(S, bit(v), 'colouring', -1); if (r) return r; }
        const both = [];
        for (let i = 0; i < 81; i++) if (this.c[i] & bit(v) && !side.has(i) && A.some((j) => sees[i].has(j)) && B.some((j) => sees[i].has(j))) both.push(i);
        const r = this.cut(both, bit(v), 'colouring', -1);
        if (r) return r;
      }
    }
    return null;
  }
  cutStep(max = 4) {
    return this.naked(2, 'naked pair') || this.pointing() || this.naked(3, 'naked triple')
      || (max < 4 ? null : this.boxLine() || this.hidden(2, 'hidden pair') || this.fish(2, 'X-wing') || this.xyWing()
        || this.hidden(3, 'hidden triple') || this.colour() || this.fish(3, 'swordfish'));
  }
}

// The hardest method a puzzle needs: 1 to 4, or 5 if none of these methods finish it.
export function grade(puzzle) {
  const s = new Solver(puzzle);
  let top = 0, left = puzzle.filter((v) => !v).length;
  while (left) {
    const p = s.single();
    if (p) { s.put(p.i, p.v); left--; top = Math.max(top, GRADE[p.how]); continue; }
    const e = s.cutStep();
    if (!e) return 5;
    top = Math.max(top, GRADE[e.tech]);
  }
  return top;
}

// The next number that logic can place, and why: { i, v, how: 'box' | 'line' | 'cell', unit, key }.
// unit is { kind, n } or null; key is the method that cleared the way ({ tech, unit }) or null.
// With `only` it looks at that square alone. null if logic can't place anything (yet).
const unitName = (u) => (u >= 0 ? { kind: KIND[u % 3], n: Math.floor(u / 3) + 1 } : null);
export function nextStep(grid, only = -1) {
  const s = new Solver(grid);
  for (;;) {
    const p = s.single(only);
    if (p) {
      // which method ruled out the options that made this the only one?
      const cuts = p.how === 'cell'
        ? digitsOf(ALL).map((v) => s.why.get(p.i * 10 + v))
        : UNITS[p.unit].map((i) => s.why.get(i * 10 + p.v));
      const w = cuts.find(Boolean);
      return { ...p, unit: unitName(p.unit), key: w ? { tech: w.tech, unit: unitName(w.unit) } : null };
    }
    if (!s.cutStep()) return null;
  }
}

// ---------- Making puzzles ----------
// Numbers left on the board and the methods a puzzle must need, for each level.
export const LEVELS = { easy: 40, medium: 32, hard: 27, expert: 25 };
const WANT = { easy: 1, medium: 2, hard: 3, expert: 4 };

function dig(rand, target) {
  const solution = new Array(81).fill(0);
  countSolutions(new Array(81).fill(0), 1, solution, rand);
  const puzzle = solution.slice();
  // Remove cells in symmetric pairs while the puzzle keeps exactly one solution.
  const order = Array.from({ length: 41 }, (_, i) => i);
  for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
  let givens = 81;
  for (const i of order) {
    if (givens <= target) break;
    const j = 80 - i;
    const a = puzzle[i], bb = puzzle[j];
    puzzle[i] = 0; puzzle[j] = 0;
    if (countSolutions(puzzle, 2) !== 1) { puzzle[i] = a; puzzle[j] = bb; continue; }
    givens -= i === j ? 1 : 2;
  }
  // Then single cells, if the pairs ran out before the target.
  for (let i = 0; i < 81 && givens > target; i++) {
    const k = Math.floor(rand() * 81);
    if (!puzzle[k]) continue;
    const a = puzzle[k];
    puzzle[k] = 0;
    if (countSolutions(puzzle, 2) !== 1) puzzle[k] = a; else givens--;
  }
  return { puzzle, solution };
}

// `graded: false` makes a puzzle by its number of givens alone, as every puzzle was before levels were graded
// (kept so that daily puzzles from before the change stay the same).
export function generate(rand, level = 'medium', { graded = true } = {}) {
  const target = LEVELS[level] || LEVELS.medium, want = WANT[level] || 2;
  if (!graded) return dig(rand, target);
  let close = null;
  for (let tries = 0; tries < 400; tries++) {
    const made = dig(rand, target);
    const g = grade(made.puzzle);
    if (g === want) return made;
    if (g < want && (!close || g > close.g)) close = { g, made };   // easier than asked is better than unfair
  }
  return close ? close.made : dig(rand, LEVELS.easy);
}

// Cells whose value clashes with a peer.
export function conflicts(grid) {
  const bad = new Set();
  for (let i = 0; i < 81; i++) {
    if (!grid[i]) continue;
    for (const j of PEERS[i]) if (grid[j] === grid[i]) { bad.add(i); bad.add(j); }
  }
  return bad;
}

export const isSolved = (grid, solution) => grid.every((v, i) => v === solution[i]);
