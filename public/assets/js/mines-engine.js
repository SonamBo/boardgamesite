// Mines: what the numbers prove, and fields that can be cleared without a guess. No page code.
// A field is w × h squares numbered along the rows. The player's view is an array: -1 covered, 0 to 8 uncovered.

export function neighboursOf(w, h) {
  return Array.from({ length: w * h }, (_, i) => {
    const x = i % w, y = Math.floor(i / w), out = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if ((dx || dy) && nx >= 0 && ny >= 0 && nx < w && ny < h) out.push(ny * w + nx);
    }
    return out;
  });
}

// One step of reasoning from the uncovered numbers. `known` marks squares already proved: 1 a mine, 2 safe.
// Returns { safe, mines, how, at } or null: `how` is 'count' (one number settles it), 'pair' (comparing two numbers),
// 'cases' (true in every possible arrangement) or 'left' (the mines left settle it); `at` lists the numbers used.
export function step(view, NB, mines, known, { deep = true } = {}) {
  const n = view.length;
  const groups = [];
  for (let i = 0; i < n; i++) {
    if (view[i] <= 0) continue;
    const un = []; let need = view[i];
    for (const j of NB[i]) if (view[j] === -1) { if (known[j] === 1) need--; else if (!known[j]) un.push(j); }
    if (!un.length) continue;
    if (need === 0) return { safe: un, mines: [], how: 'count', at: [i] };
    if (need === un.length) return { safe: [], mines: un, how: 'count', at: [i] };
    groups.push({ i, un, need });
  }
  // two numbers that share squares: what one has that the other hasn't
  const byCell = new Map();
  groups.forEach((g) => g.un.forEach((c) => { if (!byCell.has(c)) byCell.set(c, []); byCell.get(c).push(g); }));
  for (const a of groups) {
    const others = new Set(a.un.flatMap((c) => byCell.get(c)));
    for (const b of others) {
      if (a === b) continue;
      const onlyB = b.un.filter((c) => !a.un.includes(c));
      if (!onlyB.length) continue;
      const onlyA = a.un.length - (b.un.length - onlyB.length);
      // b's own squares hold at least need(b) − (what the shared ones can hold)
      if (b.need - a.need === onlyB.length) return { safe: a.un.filter((c) => !b.un.includes(c)), mines: onlyB, how: 'pair', at: [a.i, b.i] };
      if (onlyA === 0 && b.need === a.need) return { safe: onlyB, mines: [], how: 'pair', at: [a.i, b.i] };
    }
  }
  if (!deep) return null;
  // every arrangement of each connected group of covered squares next to numbers
  const seen = new Set();
  let found = 0, fewest = 0, most = 0;
  for (let i = 0; i < n; i++) if (known[i] === 1) found++;
  for (const g0 of groups) {
    if (seen.has(g0)) continue;
    const gs = [], cells = [], q = [g0];
    seen.add(g0);
    while (q.length) {
      const g = q.shift(); gs.push(g);
      for (const c of g.un) { if (!cells.includes(c)) cells.push(c); for (const o of byCell.get(c)) if (!seen.has(o)) { seen.add(o); q.push(o); } }
    }
    if (cells.length > 40) { most += cells.length; continue; }
    const of = cells.map((c) => byCell.get(c));
    const left = new Map(gs.map((g) => [g, { need: g.need, open: g.un.length }]));
    const can = cells.map(() => 0), val = [];
    let lo = Infinity, hi = 0, work = 0;
    const rec = (k, m) => {
      if (++work > 60000) return;
      if (k === cells.length) { lo = Math.min(lo, m); hi = Math.max(hi, m); val.forEach((v, j) => { can[j] |= v ? 2 : 1; }); return; }
      for (const v of [0, 1]) {
        let ok = found + m + v <= mines;
        for (const g of of[k]) { const L = left.get(g); L.need -= v; L.open--; if (L.need < 0 || L.need > L.open) ok = false; }
        if (ok) { val[k] = v; rec(k + 1, m + v); }
        for (const g of of[k]) { const L = left.get(g); L.need += v; L.open++; }
      }
    };
    rec(0, 0);
    if (work > 60000) { most += cells.length; continue; }
    const safe = cells.filter((_, j) => can[j] === 1), mine = cells.filter((_, j) => can[j] === 2);
    if (safe.length || mine.length) {
      const got = new Set([...safe, ...mine]);
      return { safe, mines: mine, how: 'cases', at: gs.filter((g) => g.un.some((c) => got.has(c))).map((g) => g.i) };
    }
    fewest += lo; most += hi;
  }
  const inland = [];
  for (let i = 0; i < n; i++) if (view[i] === -1 && !known[i] && !byCell.has(i)) inland.push(i);
  if (inland.length) {
    if (found + fewest === mines) return { safe: inland, mines: [], how: 'left', at: [] };
    if (found + most + inland.length === mines) return { safe: [], mines: inland, how: 'left', at: [] };
  }
  return null;
}

// Plays a field from its first square using only what is proved. Returns how many safe squares that uncovers and,
// if it stops early, the covered squares next to uncovered ones.
export function clear(w, h, mineAt, start, { deep = true } = {}, NB = neighboursOf(w, h)) {
  const n = w * h, view = new Array(n).fill(-1), known = new Array(n).fill(0);
  let total = 0, open = 0;
  for (let i = 0; i < n; i++) if (mineAt[i]) total++;
  const num = (i) => { let k = 0; for (const j of NB[i]) if (mineAt[j]) k++; return k; };
  const dig = (s) => { const q = [s]; while (q.length) { const i = q.pop(); if (view[i] !== -1) continue; view[i] = num(i); open++; if (!view[i]) for (const j of NB[i]) if (view[j] === -1) q.push(j); } };
  dig(start);
  while (open < n - total) {
    const s = step(view, NB, total, known, { deep });
    if (!s) return { open, done: false, edge: Array.from({ length: n }, (_, i) => i).filter((i) => view[i] === -1 && NB[i].some((j) => view[j] !== -1)) };
    s.mines.forEach((i) => { known[i] = 1; });
    s.safe.forEach(dig);
  }
  return { open, done: true, edge: [] };
}

// Lays the mines at random, clear of the first square and its neighbours. With `fair`, mines are then moved, one at a
// time and only where the numbers run out, until the whole field can be cleared by reasoning.
// Everything comes from `rand`, so the same seed, first square and choice give the same field.
export function lay(w, h, mines, start, rand, fair) {
  const NB = neighboursOf(w, h), n = w * h, keep = new Set([start, ...NB[start]]);
  const spots = []; for (let i = 0; i < n; i++) if (!keep.has(i)) spots.push(i);
  const random = () => {
    const s = spots.slice(), at = new Array(n).fill(false);
    for (let k = 0; k < mines; k++) { const j = k + Math.floor(rand() * (s.length - k)); [s[k], s[j]] = [s[j], s[k]]; at[s[k]] = true; }
    return at;
  };
  let at = random();
  if (!fair) return at;
  for (let round = 0; round < 40; round++) {
    let best = clear(w, h, at, start, { deep: false }, NB);
    for (let k = 0; k < 60 && !best.done; k++) {
      // move one mine from where the numbers ran out to somewhere else that is covered
      const from = best.edge.filter((i) => at[i]);
      const edge = new Set(best.edge);
      const to = spots.filter((i) => !at[i] && !edge.has(i));
      if (!from.length || !to.length) break;
      const a = from[Math.floor(rand() * from.length)], b = to[Math.floor(rand() * to.length)];
      at[a] = false; at[b] = true;
      const got = clear(w, h, at, start, { deep: false }, NB);
      if (got.done || got.open >= best.open) best = got; else { at[a] = true; at[b] = false; }
    }
    if (best.done) return at;
    at = random();
  }
  return at;
}
