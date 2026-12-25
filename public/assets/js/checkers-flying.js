// Rules and computer player for checkers with flying kings and backward captures, in two variants:
//   makeRules('russian')    shashki (russian-checkers-engine.js)
//   makeRules('brazilian')  damas brasileiras (brazilian-checkers-engine.js)
// No DOM here.
// Same board as checkers-engine.js: 64 cells, index r*8+c, only dark squares ((r+c) odd) are used.
// Pieces: 1 = your man, 2 = your king, -1 = computer man, -2 = computer king.
// You start at the bottom (rows 5–7) and move up, and move first (White's role); the computer starts at the top.
//
// How it differs from American checkers:
//   - men capture backwards as well as forwards (they still only step forwards)
//   - kings fly: they move and capture any distance along a diagonal, landing on any empty square beyond
//   - a man that reaches the far row in the middle of a capture is crowned at once and keeps capturing as a king
//   - captures are compulsory, but you may choose any capture (not necessarily the longest); once started,
//     a capture must be taken as far as it goes, and a king must land where it can keep capturing if it can
//   - "Turkish strike": captured pieces are only removed when the move ends, so they can't be jumped twice
//     and they block the way until then
//
// Brazilian rules (Confederação Brasileira de Damas) are the same except:
//   - law of the majority: you must take the capture that takes the most pieces (men and kings count the same)
//   - a man that only passes through the far row during a capture is not crowned; it is crowned only if
//     the move ends there
import { makeAI } from './checkers-ai.js';

export function makeRules(variant = 'russian') {
const MAJORITY = variant === 'brazilian';
const CROWN_MID = variant !== 'brazilian';
const YOU = 1;
const CPU = -1;

const isDark = (i) => ((i >> 3) + (i & 7)) % 2 === 1;

function startBoard() {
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
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const crownRow = (side) => (side === YOU ? 0 : 7);

// Every capture sequence for one piece, following the rules above.
function capturesFrom(b, from, piece) {
  const side = sideOf(piece);
  const empty = (i) => b[i] === 0 || i === from;   // the moving piece has left its square
  function seqs(pos, king, path, caps) {
    // landing squares for each piece that can be captured from here: Map(captured square → [landings])
    const groups = new Map();
    const r = pos >> 3, c = pos & 7;
    for (const [dr, dc] of DIAG) {
      if (king) {
        let k = 1;
        while (inside(r + k * dr, c + k * dc) && empty((r + k * dr) * 8 + c + k * dc)) k++;
        if (!inside(r + k * dr, c + k * dc)) continue;
        const mid = (r + k * dr) * 8 + c + k * dc;
        if (sideOf(b[mid]) !== -side || caps.includes(mid)) continue;
        const lands = [];
        for (let j = k + 1; inside(r + j * dr, c + j * dc) && empty((r + j * dr) * 8 + c + j * dc); j++) lands.push((r + j * dr) * 8 + c + j * dc);
        if (lands.length) groups.set(mid, lands);
      } else {
        const mr = r + dr, mc = c + dc, lr = r + 2 * dr, lc = c + 2 * dc;
        if (!inside(lr, lc)) continue;
        const mid = mr * 8 + mc, land = lr * 8 + lc;
        if (sideOf(b[mid]) !== -side || caps.includes(mid) || !empty(land)) continue;
        groups.set(mid, [land]);
      }
    }
    if (!groups.size) return caps.length ? [{ path, caps }] : [];
    const out = [];
    for (const [mid, lands] of groups) {
      // Russian: a man crowned mid-capture goes on as a king. Brazilian: it stays a man unless it ends there.
      const subs = lands.map((land) => seqs(land, king || (CROWN_MID && (land >> 3) === crownRow(side)), path.concat(land), caps.concat(mid)));
      // a landing square that lets the capture go on must be chosen over one that doesn't
      const goesOn = subs.map((list) => list.some((m) => m.caps.length > caps.length + 1));
      const must = goesOn.some(Boolean);
      subs.forEach((list, k) => { if (!must || goesOn[k]) out.push(...list); });
    }
    return out;
  }
  return seqs(from, isKing(piece), [from], []);
}

// All legal moves for a side: { path: [from, ...landings], caps: [captured squares] }. Captures are compulsory.
function legalMoves(b, side) {
  const jumps = [];
  const steps = [];
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (sideOf(p) !== side) continue;
    jumps.push(...capturesFrom(b, i, p));
    if (jumps.length) continue;
    const r = i >> 3, c = i & 7;
    if (isKing(p)) {
      for (const [dr, dc] of DIAG) {
        for (let k = 1; inside(r + k * dr, c + k * dc) && b[(r + k * dr) * 8 + c + k * dc] === 0; k++) steps.push({ path: [i, (r + k * dr) * 8 + c + k * dc], caps: [] });
      }
    } else {
      const dr = side === YOU ? -1 : 1;
      for (const dc of [-1, 1]) {
        const nr = r + dr, nc = c + dc;
        if (inside(nr, nc) && b[nr * 8 + nc] === 0) steps.push({ path: [i, nr * 8 + nc], caps: [] });
      }
    }
  }
  if (jumps.length && MAJORITY) {
    // Brazilian law of the majority: only the captures that take the most pieces (men and kings count the same)
    const most = Math.max(...jumps.map((m) => m.caps.length));
    return jumps.filter((m) => m.caps.length === most);
  }
  return jumps.length ? jumps : steps;
}

// True if this move crowns a man (Russian: it touches the far row anywhere along its path).
function crowns(b, m) {
  const p = b[m.path[0]];
  if (isKing(p)) return false;
  if (!CROWN_MID) return (m.path[m.path.length - 1] >> 3) === crownRow(sideOf(p));   // Brazilian: only where the move ends
  return m.path.slice(1).some((i) => (i >> 3) === crownRow(sideOf(p)));
}

function applyMove(b, m) {
  const nb = b.slice();
  const from = m.path[0], to = m.path[m.path.length - 1];
  let p = nb[from];
  if (crowns(b, m)) p *= 2;
  nb[from] = 0;
  for (const x of m.caps) nb[x] = 0;
  nb[to] = p;
  return nb;
}

function countPieces(b) {
  let you = 0, cpu = 0;
  for (const p of b) { if (p > 0) you++; else if (p < 0) cpu++; }
  return { you, cpu };
}

// the computer player and the review's analysis
const { LEVELS, pickComputerMove, analysePosition } = makeAI({ legalMoves, applyMove }, true);

return { YOU, CPU, isDark, startBoard, legalMoves, crowns, applyMove, countPieces, LEVELS, pickComputerMove, analysePosition };
}
