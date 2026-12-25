// Four in a Row rules, computer player and daily puzzle generator. No DOM here.
export const ROWS = 6;
export const COLS = 7;
export const YOU = 1;
export const CPU = 2;

export const emptyBoard = () => new Array(ROWS * COLS).fill(0);

export function lowestRow(b, c) {
  for (let r = ROWS - 1; r >= 0; r--) if (!b[r * COLS + c]) return r;
  return -1;
}

export function place(b, c, p) {
  const r = lowestRow(b, c);
  const nb = b.slice();
  nb[r * COLS + c] = p;
  return nb;
}

export const validCols = (b) => [0, 1, 2, 3, 4, 5, 6].filter((c) => lowestRow(b, c) >= 0);
export const isFull = (b) => b.every(Boolean);

// Returns the 4 winning cell indexes for player p, or null.
export function findLine(b, p) {
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      for (const [dr, dc] of dirs) {
        const cells = [];
        for (let k = 0; k < 4; k++) {
          const rr = r + dr * k, cc = c + dc * k;
          if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS || b[rr * COLS + cc] !== p) break;
          cells.push(rr * COLS + cc);
        }
        if (cells.length === 4) return cells;
      }
    }
  }
  return null;
}

export const winningCols = (b, p) => validCols(b).filter((c) => findLine(place(b, c, p), p));

// ---- Computer players ----
// easy:   takes a win when it sees one, blocks only half the time, otherwise plays loosely
// medium: looks 4 moves ahead (sees simple traps) and picks among moves close to its best; about one move in three
//         is played as Easy would, so a careful beginner can win
// hard:   looks as far ahead as it can in half a second (to the end of the game once the board is about half full)
// side: the player to move for (the computer is CPU; a hint asks for YOU). ms: a different time for hard and hint.
export function pickComputerMove(board, level = 'medium', rnd = Math.random, side = CPU, ms = 0) {
  const b = side === CPU ? board : board.map((v) => (v ? 3 - v : 0));
  if (level === 'easy') return easyMove(b, rnd);
  if (level === 'hard' || level === 'hint') return hardMove(b, ms || (level === 'hint' ? 300 : 500));
  return rnd() < 0.35 ? easyMove(b, rnd) : mediumMove(b, rnd);
}

function easyMove(b, rnd) {
  const win = winningCols(b, CPU);
  if (win.length) return win[0];
  const block = winningCols(b, YOU);
  if (block.length && rnd() < 0.5) return block[0];
  const v = validCols(b);
  const weights = v.map((c) => 4 - Math.abs(3 - c));
  let r = rnd() * weights.reduce((a, w) => a + w, 0);
  for (let i = 0; i < v.length; i++) { r -= weights[i]; if (r <= 0) return v[i]; }
  return v[v.length - 1];
}

function mediumMove(board, rnd) {
  const win = winningCols(board, CPU);
  if (win.length) return win[0];
  // exact score for each column, 4 moves ahead
  const b = board.slice();
  const scored = [];
  for (const c of ORDER) {
    const r = lowestRow(b, c);
    if (r < 0) continue;
    b[r * COLS + c] = CPU;
    scored.push({ c, v: -negamax(b, YOU, MEDIUM_DEPTH - 1, -Infinity, Infinity) });
    b[r * COLS + c] = 0;
  }
  const top = Math.max(...scored.map((x) => x.v));
  if (top <= -WIN_SCORE / 2) return scored.find((x) => x.v === top).c;   // lost anyway: hold out longest
  // never a move that loses by force; among the rest, the better ones more often
  const pool = scored.filter((x) => x.v > -WIN_SCORE / 2 && x.v >= top - MEDIUM_CAP);
  const w = pool.map((x) => Math.exp((x.v - top) / MEDIUM_TEMP));
  let r = rnd() * w.reduce((a, x) => a + x, 0);
  for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) return pool[i].c; }
  return pool[0].c;
}
const MEDIUM_DEPTH = 4, MEDIUM_CAP = 6, MEDIUM_TEMP = 3;

// ---- Daily puzzle: same position for everyone on a given date ----
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A position where gold (you) has exactly one winning move, and blue is also threatening,
// so the obvious "block" is the wrong answer.
export function dailyPuzzle(key) {
  let fallback = null;
  for (let attempt = 0; attempt < 2000; attempt++) {
    const rnd = mulberry32(hashStr(key + ':' + attempt));
    let b = emptyBoard();
    let p = YOU;
    const moves = 12 + 2 * Math.floor(rnd() * 5); // 12–20, even → gold to move
    let ok = true;
    for (let i = 0; i < moves; i++) {
      const opts = validCols(b).filter((c) => !findLine(place(b, c, p), p));
      if (!opts.length) { ok = false; break; }
      b = place(b, opts[Math.floor(rnd() * opts.length)], p);
      p = p === YOU ? CPU : YOU;
    }
    if (!ok) continue;
    const wins = winningCols(b, YOU);
    if (wins.length !== 1) continue;
    const threats = winningCols(b, CPU).filter((c) => c !== wins[0]);
    if (threats.length >= 1) return { board: b, answer: wins[0] };
    if (!fallback) fallback = { board: b, answer: wins[0] };
  }
  return fallback;
}

// ---- Hard: negamax search with alpha-beta pruning ----
const ORDER = [3, 2, 4, 1, 5, 0, 6];
const WIN_SCORE = 1000000;
const WINDOWS = (() => {
  const out = [];
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      for (const [dr, dc] of dirs) {
        const er = r + dr * 3, ec = c + dc * 3;
        if (er < 0 || er >= ROWS || ec < 0 || ec >= COLS) continue;
        out.push([0, 1, 2, 3].map((k) => (r + dr * k) * COLS + (c + dc * k)));
      }
    }
  }
  return out;
})();

function winsAt(b, idx, p) {
  const r0 = Math.floor(idx / COLS), c0 = idx % COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let n = 1;
    for (const s of [1, -1]) {
      let r = r0 + dr * s, c = c0 + dc * s;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && b[r * COLS + c] === p) { n++; r += dr * s; c += dc * s; }
    }
    if (n >= 4) return true;
  }
  return false;
}

// Position score for player p: open threes and twos, plus the centre column.
function evaluate(b, p) {
  const o = p === YOU ? CPU : YOU;
  let s = 0;
  for (let r = 0; r < ROWS; r++) {
    const v = b[r * COLS + 3];
    if (v === p) s += 3; else if (v === o) s -= 3;
  }
  for (const w of WINDOWS) {
    let mine = 0, theirs = 0;
    for (const i of w) { if (b[i] === p) mine++; else if (b[i] === o) theirs++; }
    if (theirs === 0) { if (mine === 3) s += 5; else if (mine === 2) s += 2; }
    else if (mine === 0) { if (theirs === 3) s -= 4; else if (theirs === 2) s -= 1; }
  }
  return s;
}

function negamax(b, p, depth, alpha, beta) {
  const o = p === YOU ? CPU : YOU;
  const cols = ORDER.filter((c) => lowestRow(b, c) >= 0);
  if (!cols.length) return 0;
  for (const c of cols) {
    const idx = lowestRow(b, c) * COLS + c;
    b[idx] = p;
    const w = winsAt(b, idx, p);
    b[idx] = 0;
    if (w) return WIN_SCORE + depth;          // quicker wins score higher
  }
  if (depth === 0) return evaluate(b, p);
  let best = -Infinity;
  for (const c of cols) {
    const idx = lowestRow(b, c) * COLS + c;
    b[idx] = p;
    const v = -negamax(b, o, depth - 1, -beta, -alpha);
    b[idx] = 0;
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

// Hard: the same scoring, one move deeper at a time until the time is up, remembering positions it has met.
const KEYS = (() => {
  let s = 19741988;
  const next = () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff);
  return Array.from({ length: ROWS * COLS * 2 }, () => [next() & 0x3fffffff, next() & 0x3fffff]);
})();
function hardMove(board, ms) {
  const b = board.slice(), end = performance.now() + ms, table = new Map();
  let nodes = 0;
  const OUT = {};   // thrown when the time is up
  const drop = (c) => lowestRow(b, c) * COLS + c;
  const wins = (i, p) => { b[i] = p; const w = winsAt(b, i, p); b[i] = 0; return w; };
  function search(p, d, al, be, h1, h2) {
    if ((++nodes & 511) === 0 && performance.now() > end) throw OUT;
    const o = 3 - p;
    let cols = ORDER.filter((c) => b[c] === 0);
    if (!cols.length) return 0;
    for (const c of cols) if (wins(drop(c), p)) return WIN_SCORE + d;   // quicker wins score higher
    const forced = cols.filter((c) => wins(drop(c), o));
    if (forced.length) cols = [forced[0]];
    if (d <= 0) return evaluate(b, p);
    const key = h1 * 4194304 + h2, known = table.get(key);
    if (known) {
      if (known.d >= d && (known.f === 0 || (known.f === 1 && known.v >= be) || (known.f === 2 && known.v <= al))) return known.v;
      if (cols.includes(known.c)) cols = [known.c, ...cols.filter((c) => c !== known.c)];
    }
    let best = -Infinity, bc = cols[0];
    const al0 = al;
    for (const c of cols) {
      const i = drop(c), k = KEYS[i * 2 + p - 1];
      b[i] = p;
      let v;
      try { v = -search(o, d - 1, -be, -al, h1 ^ k[0], h2 ^ k[1]); } finally { b[i] = 0; }
      if (v > best) { best = v; bc = c; }
      if (v > al) al = v;
      if (al >= be) break;
    }
    if (table.size < 500000) table.set(key, { d, v: best, c: bc, f: best >= be ? 1 : best <= al0 ? 2 : 0 });
    return best;
  }
  const open = ORDER.filter((c) => b[c] === 0);
  for (const c of open) if (wins(drop(c), CPU)) return c;
  let h1 = 0, h2 = 0, best = open[0];
  b.forEach((v, i) => { if (v) { h1 ^= KEYS[i * 2 + v - 1][0]; h2 ^= KEYS[i * 2 + v - 1][1]; } });
  const left = b.filter((v) => !v).length;
  try {
    for (let d = 2; d <= left + 1; d++) {
      const v = search(CPU, d, -Infinity, Infinity, h1, h2), got = table.get(h1 * 4194304 + h2);
      if (got) best = got.c;
      if (Math.abs(v) > WIN_SCORE / 2) break;   // decided within the search
    }
  } catch (e) { if (e !== OUT) throw e; }
  return best;
}

// Post-game review: score every column for player p (from p's point of view; a forced win scores near 1,000,000),
// searching deeper until the time budget runs out. Returns [{ col, score }] best first, and the depth reached.
export function analysePosition(board, p = YOU, timeMs = 600) {
  const o = p === YOU ? CPU : YOU;
  const cols = ORDER.filter((c) => lowestRow(board, c) >= 0);
  if (!cols.length) return { scores: [], depth: 0 };
  const b = board.slice(), t0 = Date.now();
  let scores = [], depth = 0;
  for (let d = 2; d <= 12; d++) {
    scores = cols.map((c) => {
      const idx = lowestRow(b, c) * COLS + c;
      b[idx] = p;
      const v = winsAt(b, idx, p) ? WIN_SCORE + d : -negamax(b, o, d - 1, -Infinity, Infinity);
      b[idx] = 0;
      return { col: c, score: v };
    }).sort((x, y) => y.score - x.score);
    depth = d;
    if (Date.now() - t0 > timeMs / 4) break;
  }
  return { scores, depth };
}
