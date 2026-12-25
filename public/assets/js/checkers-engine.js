// Checkers (American / English draughts) rules and computer player. No DOM here.
// Board: 64 cells, index r*8+c, only dark squares ((r+c) odd) are used.
// Pieces: 1 = your man, 2 = your king, -1 = computer man, -2 = computer king.
// You start at the bottom (rows 5–7) and move up; the computer starts at the top.
import { makeAI } from './checkers-ai.js';

export const YOU = 1;
export const CPU = -1;

export const isDark = (i) => ((i >> 3) + (i & 7)) % 2 === 1;

export function startBoard() {
  const b = new Array(64).fill(0);
  for (let i = 0; i < 64; i++) {
    if (!isDark(i)) continue;
    const r = i >> 3;
    if (r <= 2) b[i] = CPU;
    if (r >= 5) b[i] = YOU;
  }
  return b;
}

const sideOf = (p) => (p > 0 ? YOU : p < 0 ? CPU : 0);
const isKing = (p) => p === 2 || p === -2;
function dirsFor(p) {
  if (isKing(p)) return [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  return p > 0 ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]];
}
const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const promotes = (p, r) => (p === YOU && r === 0) || (p === CPU && r === 7);

// Every jump sequence for one piece. Captured pieces stay on the board until the move ends
// (they can't be jumped twice); a man that reaches the far row is crowned and stops.
function jumpsFrom(b, from, piece) {
  const out = [];
  (function dfs(pos, path, caps) {
    let extended = false;
    const r = pos >> 3, c = pos & 7;
    for (const [dr, dc] of dirsFor(piece)) {
      const mr = r + dr, mc = c + dc, lr = r + 2 * dr, lc = c + 2 * dc;
      if (!inside(lr, lc)) continue;
      const mid = mr * 8 + mc, land = lr * 8 + lc;
      if (sideOf(b[mid]) !== -sideOf(piece) || caps.includes(mid)) continue;
      if (b[land] !== 0 && land !== from) continue;
      extended = true;
      const p2 = path.concat(land), c2 = caps.concat(mid);
      if (!isKing(piece) && promotes(piece, lr)) out.push({ path: p2, caps: c2 });
      else dfs(land, p2, c2);
    }
    if (!extended && caps.length) out.push({ path, caps });
  })(from, [from], []);
  return out;
}

// All legal moves for a side. Captures are compulsory.
export function legalMoves(b, side) {
  const jumps = [];
  const steps = [];
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (sideOf(p) !== side) continue;
    jumps.push(...jumpsFrom(b, i, p));
    if (jumps.length) continue;
    const r = i >> 3, c = i & 7;
    for (const [dr, dc] of dirsFor(p)) {
      const nr = r + dr, nc = c + dc;
      if (inside(nr, nc) && b[nr * 8 + nc] === 0) steps.push({ path: [i, nr * 8 + nc], caps: [] });
    }
  }
  return jumps.length ? jumps : steps;
}

export function applyMove(b, m) {
  const nb = b.slice();
  const from = m.path[0], to = m.path[m.path.length - 1];
  let p = nb[from];
  nb[from] = 0;
  for (const x of m.caps) nb[x] = 0;
  if (!isKing(p) && promotes(p, to >> 3)) p *= 2;
  nb[to] = p;
  return nb;
}

// True if this move crowns a man.
export const crowns = (b, m) => !isKing(b[m.path[0]]) && promotes(b[m.path[0]], m.path[m.path.length - 1] >> 3);

export function countPieces(b) {
  let you = 0, cpu = 0;
  for (const p of b) { if (p > 0) you++; else if (p < 0) cpu++; }
  return { you, cpu };
}

// The computer player and the review's analysis (checkers-ai.js).
export const { LEVELS, pickComputerMove, analysePosition } = makeAI({ legalMoves, applyMove }, false);
