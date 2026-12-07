// Solvers for TriPeaks and Pyramid, used to deal only games that can be won, to grade them, and for hints.
// Cards are 0-51, rank = c % 13 + 1. Both work on the game's own state:
//   TriPeaks { peaks: [28 ids or null], stock: [ids, drawn from the end], waste: [ids] }
//   Pyramid  { pyr: [28 ids or null], stock: [ids, drawn from the end], waste: [ids], pass }
// A solve returns { win: true | false | null (gave up), move } where move is the first step of a winning line.
const rank = (c) => (c % 13) + 1;

// ---------- TriPeaks: 28 cards in three peaks; play one higher or lower than the waste (K and A join) ----------
const TPOS = [];
[[1.5, 4.5, 7.5], [1, 2, 4, 5, 7, 8], [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]].forEach((xs, row) => xs.forEach((x) => TPOS.push({ x, row })));
const TCOVER = TPOS.map((p) => TPOS.reduce((m, q, j) => (q.row === p.row + 1 && Math.abs(q.x - p.x) === 0.5 ? m | (1 << j) : m), 0));
const near = (a, b) => { const x = Math.abs(a - b); return x === 1 || x === 12; };
const ALL28 = (1 << 28) - 1;

export function triSolve(S, cap = 150000) {
  const R = S.peaks.map((c) => (c == null ? 0 : rank(c)));
  const stock = S.stock.map(rank);
  let start = 0;
  S.peaks.forEach((c, i) => { if (c == null) start |= 1 << i; });
  const seen = new Set();
  let nodes = 0, first = null;
  const go = (mask, si, top, depth) => {
    if (++nodes > cap) return null;
    if (mask === ALL28) return true;
    const key = mask * 512 + si * 16 + top;
    if (seen.has(key)) return false;
    seen.add(key);
    for (let i = 27; i >= 0; i--) {
      if (mask & (1 << i) || (TCOVER[i] & mask) !== TCOVER[i] || !near(R[i], top)) continue;
      const r = go(mask | (1 << i), si, R[i], depth + 1);
      if (r && !depth) first = { peak: i };
      if (r || r === null) return r;
    }
    if (si < stock.length) {
      const r = go(mask, si + 1, stock[stock.length - 1 - si], depth + 1);
      if (r && !depth) first = { draw: true };
      return r;
    }
    return false;
  };
  const win = go(start, 0, rank(S.waste[S.waste.length - 1]), 0);
  return { win, move: first };
}
// How often a player choosing at random among the cards that can be played wins this deal (0 to 1).
// Easy deals forgive most choices; Hard ones have few winning lines.
export function triEase(S, tries = 100) {
  const R = S.peaks.map(rank), stock = S.stock.map(rank);
  let wins = 0;
  for (let t = 0; t < tries; t++) {
    let mask = 0, si = 0, top = rank(S.waste[S.waste.length - 1]);
    for (;;) {
      const opts = [];
      for (let i = 0; i < 28; i++) if (!(mask & (1 << i)) && (TCOVER[i] & mask) === TCOVER[i] && near(R[i], top)) opts.push(i);
      if (opts.length) { const i = opts[Math.floor(Math.random() * opts.length)]; mask |= 1 << i; top = R[i]; if (mask === ALL28) { wins++; break; } continue; }
      if (si >= stock.length) break;
      top = stock[stock.length - 1 - si]; si++;
    }
  }
  return wins / tries;
}

// ---------- Pyramid: remove pairs making 13 (Kings alone) from the free cards and the top two waste cards ----------
const PPOS = [];
for (let r = 0; r < 7; r++) for (let i = 0; i <= r; i++) PPOS.push({ r, i });
const pidx = (r, i) => (r * (r + 1)) / 2 + i;
const BELOW = PPOS.map(({ r, i }) => (r === 6 ? 0 : (1 << pidx(r + 1, i)) | (1 << pidx(r + 1, i + 1))));
const SUB = PPOS.map(() => 0);   // every card covering this one (its whole triangle below)
for (let k = 27; k >= 0; k--) { const { r, i } = PPOS[k]; if (r < 6) { const a = pidx(r + 1, i), b = pidx(r + 1, i + 1); SUB[k] = BELOW[k] | SUB[a] | SUB[b]; } }

// passes: how many times through the deck in all (Infinity for no limit)
export function pyrSolve(S, passes, cap = 150000) {
  const P = S.pyr.map((c) => (c == null ? 0 : rank(c)));
  // the deck in the order it is turned: the waste (bottom first), then the stock from its top
  const ids = S.waste.concat(S.stock.slice().reverse());
  const D = ids.map(rank), n = D.length;
  let start = 0;
  S.pyr.forEach((c, k) => { if (c == null) start |= 1 << k; });
  const seen = new Set();
  let nodes = 0, first = null;
  // a pyramid card (not a King) whose every partner is gone, or covers it, can never be removed
  const dead = (pm, dm) => {
    const deck = new Array(14).fill(0);
    for (let j = 0; j < n; j++) if (!(dm & (1 << j))) deck[D[j]]++;
    for (let k = 0; k < 28; k++) {
      if (pm & (1 << k) || P[k] === 13) continue;
      const want = 13 - P[k];
      if (deck[want]) continue;
      let ok = false;
      for (let m = 0; m < 28 && !ok; m++) if (m !== k && !(pm & (1 << m)) && P[m] === want && !(SUB[k] & (1 << m)) && !(SUB[m] & (1 << k))) ok = true;
      if (!ok) return true;
    }
    return false;
  };
  const go = (pm, dm, p, pass, depth) => {
    if (++nodes > cap) return null;
    if (pm === ALL28) return true;
    const key = pm + ',' + dm + ',' + p + (passes === Infinity ? '' : ',' + pass);
    if (seen.has(key)) return false;
    seen.add(key);
    if (dead(pm, dm)) return false;
    const open = [];   // [kind (0 pyramid, 1 waste), index, rank]
    for (let k = 27; k >= 0; k--) if (!(pm & (1 << k)) && (pm & BELOW[k]) === BELOW[k]) open.push([0, k, P[k]]);
    for (let j = p - 1, w = 0; j >= 0 && w < 2; j--) if (!(dm & (1 << j))) { open.push([1, j, D[j]]); w++; }
    const rm = (cards) => {
      let pm2 = pm, dm2 = dm;
      for (const x of cards) { if (x[0] === 0) pm2 |= 1 << x[1]; else dm2 |= 1 << x[1]; }
      const r = go(pm2, dm2, p, pass, depth + 1);
      if (r && !depth) first = { remove: cards.map((x) => (x[0] === 0 ? S.pyr[x[1]] : ids[x[1]])) };
      return r;
    };
    // removing a King never hurts, so it isn't a choice
    for (const a of open) if (a[2] === 13) return rm([a]);
    for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) {
      if (open[i][2] + open[j][2] !== 13) continue;
      const r = rm([open[i], open[j]]);
      if (r || r === null) return r;
    }
    let q = p;
    while (q < n && dm & (1 << q)) q++;
    let r = false;
    if (q < n) r = go(pm, dm, q + 1, pass, depth + 1);
    else {
      let wasteLeft = false;
      for (let j = 0; j < p; j++) if (!(dm & (1 << j))) wasteLeft = true;
      if (wasteLeft && pass < passes) r = go(pm, dm, 0, pass + 1, depth + 1);
    }
    if (r && !depth) first = { draw: true };
    return r;
  };
  const win = go(start, 0, S.waste.length, S.pass || 1, 0);
  return { win, move: first };
}

// With no limit on passes, a Pyramid game is stuck only when no two cards that could ever meet make 13:
// free pyramid cards with each other or with any deck card, deck cards that will lie next to each other, or a King.
export function pyrStuckForever(S, free) {
  const open = S.pyr.filter((c, k) => c != null && free(S, k)).map(rank);
  const deck = S.waste.concat(S.stock.slice().reverse()).map(rank);
  if (open.includes(13) || deck.includes(13)) return false;
  for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) if (open[i] + open[j] === 13) return false;
  if (open.some((a) => deck.includes(13 - a))) return false;
  for (let j = 0; j + 1 < deck.length; j++) if (deck[j] + deck[j + 1] === 13) return false;
  return true;
}
