// The computer player for Checkers, Russian and Brazilian Checkers. No DOM here.
// makeAI(rules, flying) plays by whatever legalMoves and applyMove say; flying is true when kings fly.
//   LEVELS                 easy and medium look a few moves ahead and sometimes overlook your reply, as people do;
//                          hard searches as deep as its time allows
//   pickComputerMove(board, level, rnd, side, past)   level: easy, medium, hard or hint
//   analysePosition(board, side, timeMs)              every move with its score, for the game review
// past: the positions since the last capture or man move, [{ board, side }]. Going back to one of them is worth
// nothing to the search, so a side that is winning makes progress instead of shuffling its kings.
const YOU = 1, CPU = -1;
const WIN = 100000;
const LONG = new Set([56, 49, 42, 35, 28, 21, 14, 7]);   // a1–h8: a flying king there is very hard to catch
const DOUBLE_CORNER = new Set([1, 8, 55, 62]);           // where a lone king that steps one square holds out longest

// one random number pair per piece and square, always the same ones
const KEYS = (() => {
  let s = 20261225;
  const next = () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff);
  return Array.from({ length: 64 * 5 }, () => [next(), next() & 0xfffff]);
})();
function hash(b, side) {
  let a = side === YOU ? 7919 : 0, c = side === YOU ? 104729 : 0;
  for (let i = 0; i < 64; i++) if (b[i]) { const k = KEYS[i * 5 + b[i] + 2]; a ^= k[0]; c ^= k[1]; }
  return (a >>> 0) * 1048576 + (c & 0xfffff);
}

export function makeAI({ legalMoves, applyMove }, flying) {
  // blind: how often a move is chosen without looking at the reply; noise: how loosely moves are told apart;
  // end: with this many pieces left or fewer, play the ending properly, so a won game gets finished
  const LEVELS = {
    easy: { depth: 2, noise: 60, blind: 0.38 },
    medium: { depth: 3, noise: 40, blind: flying ? 0.16 : 0.24, end: 5, ms: 150 },
    hard: { ms: 450 },
    hint: { ms: 250 }
  };
  const KING = flying ? 300 : 150;

  // Score from gold's side.
  function evaluate(b) {
    let s = 0, n = 0;
    const kings = { [YOU]: [], [CPU]: [] };
    for (let i = 0; i < 64; i++) {
      const p = b[i];
      if (!p) continue;
      n++;
      const r = i >> 3, c = i & 7, side = p > 0 ? YOU : CPU;
      const centre = c >= 2 && c <= 5 && r >= 2 && r <= 5 ? 6 : 0;
      let v;
      if (p === 2 || p === -2) {
        v = KING + (flying ? (LONG.has(i) ? 25 : 0) : centre);
        kings[side].push(i);
      } else {
        const adv = side === YOU ? 7 - r : r;   // rows advanced
        v = 100 + centre + adv * (flying ? 5 : 4) + (flying && adv >= 5 ? 15 : 0);
        // men at home keep the other side from crowning; without flying kings the pair with a gap between them does most
        if (adv === 0) v += flying ? 8 : (c === (side === YOU ? 2 : 5) || c === (side === YOU ? 6 : 1)) ? 14 : 5;
      }
      s += side * v;
    }
    if (Math.abs(s) < 60) return s;
    // The side ahead likes even swaps, which make its lead bigger...
    const up = s > 0 ? YOU : CPU;
    let t = (24 - n) * 6;
    // ...and in the ending brings its kings up to the enemy, drives a lone king to the edge, and out of its shelter.
    if (n <= 10) {
      for (const d of kings[-up]) {
        const r = d >> 3, c = d & 7;
        for (const a of kings[up]) t -= (Math.abs((a >> 3) - r) + Math.abs((a & 7) - c)) * (flying ? 1 : 3);
        if (flying) t -= LONG.has(d) ? 60 : 0;
        else t += (Math.abs(r - 3.5) + Math.abs(c - 3.5)) * 2 - (DOUBLE_CORNER.has(d) ? 22 : 0);
      }
      if (!flying) {
        for (let i = 0; i < 64; i++) {
          if (b[i] !== -up) continue;
          for (const a of kings[up]) t -= Math.max(Math.abs((a >> 3) - (i >> 3)), Math.abs((a & 7) - (i & 7))) * 1.5;
        }
      }
    }
    return s + up * t;
  }

  // One search: goes one move deeper at a time until the time is up.
  function searcher(b0, ms, past) {
    const t0 = performance.now();
    const table = new Map(), line = new Set(), good = new Float64Array(8192);
    const before = new Set((past || []).map((p) => hash(p.board, p.side)));
    let nodes = 0, stop = false;
    const slot = (side, m) => (side === YOU ? 0 : 4096) + m.path[0] * 64 + m.path[m.path.length - 1];
    // captures are played out before a position is scored
    function settle(b, side, al, be, ply) {
      const moves = legalMoves(b, side);
      if (!moves.length) return ply - WIN;
      if (!moves[0].caps.length || ply > 60) return side * evaluate(b);
      let best = -Infinity;
      for (const m of moves) {
        const v = -settle(applyMove(b, m), -side, -be, -al, ply + 1);
        if (v > best) best = v;
        if (v > al) al = v;
        if (al >= be) break;
      }
      return best;
    }
    function search(b, side, d, al, be, ply) {
      if ((++nodes & 127) === 0 && performance.now() - t0 > ms) stop = true;
      if (stop) return 0;
      const h = hash(b, side);
      if (ply && (line.has(h) || before.has(h))) return 0;
      const known = table.get(h);
      if (known && ply && known.d >= d) {
        const v = known.v > 9e4 ? known.v - ply : known.v < -9e4 ? known.v + ply : known.v;
        if (known.f === 0 || (known.f === 1 && v >= be) || (known.f === 2 && v <= al)) return v;
      }
      const moves = legalMoves(b, side);
      if (!moves.length) return ply - WIN;
      if (d <= 0) return moves[0].caps.length ? settle(b, side, al, be, ply) : side * evaluate(b);
      if (moves.length === 1 && ply && ply < 50) d++;
      const order = moves.map((m, i) => [known && i === known.m ? 1e9 : m.caps.length * 1000 + good[slot(side, m)], i]).sort((x, y) => y[0] - x[0]);
      line.add(h);
      let best = -Infinity, bi = 0;
      const al0 = al;
      for (let k = 0; k < order.length; k++) {
        const m = moves[order[k][1]], nb = applyMove(b, m);
        let v;
        if (!k) v = -search(nb, -side, d - 1, -be, -al, ply + 1);
        else {
          const less = k >= 4 && d >= 4 && !m.caps.length ? 1 : 0;
          v = -search(nb, -side, d - 1 - less, -al - 1, -al, ply + 1);
          if (v > al && !stop) v = -search(nb, -side, d - 1, -be, -al, ply + 1);
        }
        if (stop) { line.delete(h); return 0; }
        if (v > best) { best = v; bi = order[k][1]; }
        if (v > al) al = v;
        if (al >= be) { if (!m.caps.length) good[slot(side, m)] += d; break; }
      }
      line.delete(h);
      if (table.size < 400000) table.set(h, { d, m: bi, f: best >= be ? 1 : best <= al0 ? 2 : 0, v: best > 9e4 ? best + ply : best < -9e4 ? best - ply : best });
      return best;
    }
    return { search, stopped: () => stop, best: (side) => table.get(hash(b0, side)) };
  }

  function strongest(b, side, ms, past) {
    const moves = legalMoves(b, side), S = searcher(b, ms, past);
    let best = moves[0];
    for (let d = 1; d <= 40; d++) {
      const v = S.search(b, side, d, -Infinity, Infinity, 0);
      if (S.stopped()) break;
      best = moves[S.best(side)?.m ?? 0];
      if (Math.abs(v) > 9e4) break;   // the game is decided within the search
    }
    return best;
  }

  // a few moves ahead, playing captures out
  function look(b, side, d, al, be) {
    const moves = legalMoves(b, side);
    if (!moves.length) return -WIN - d;
    if ((d <= 0 && !moves[0].caps.length) || d <= -6) return side * evaluate(b);
    let best = -Infinity;
    for (const m of moves) {
      const v = -look(applyMove(b, m), -side, d - 1, -be, -al);
      if (v > best) best = v;
      if (v > al) al = v;
      if (al >= be) break;
    }
    return best;
  }

  function pickComputerMove(b, level = 'medium', rnd = Math.random, side = CPU, past = []) {
    const L = LEVELS[level] || LEVELS.medium, moves = legalMoves(b, side);
    if (moves.length <= 1) return moves[0] || null;
    if (!L.depth || (L.end && b.filter(Boolean).length <= L.end)) return strongest(b, side, L.ms, past);
    const blind = rnd() < L.blind;
    let best = null, top = -Infinity;
    for (const m of moves) {
      const nb = applyMove(b, m);
      const v = (blind ? side * evaluate(nb) : -look(nb, -side, L.depth - 1, -Infinity, Infinity)) + (rnd() - 0.5) * 2 * L.noise;
      if (v > top) { top = v; best = m; }
    }
    return best;
  }

  // Post-game review: score every legal move for `side` (from that side's point of view), one move deeper at a
  // time until the time is up. Returns { scores: [{ move, score }] best first, depth }.
  function analysePosition(b, side, timeMs = 600) {
    const moves = legalMoves(b, side);
    if (!moves.length) return { scores: [], depth: 0 };
    const S = searcher(b, timeMs);
    let scores = moves.map((move) => ({ move, score: -look(applyMove(b, move), -side, 1, -Infinity, Infinity) })), depth = 2;
    for (let d = 3; d <= 20; d++) {
      const next = [];
      for (const { move } of scores) {
        next.push({ move, score: -S.search(applyMove(b, move), -side, d - 1, -Infinity, Infinity, 1) });
        if (S.stopped()) break;
      }
      if (S.stopped()) break;
      scores = next; depth = d;
      scores.sort((x, y) => y.score - x.score);
      if (scores.length === 1 || Math.abs(scores[0].score) > 9e4 && Math.abs(scores[scores.length - 1].score) > 9e4) break;
    }
    return { scores: scores.sort((x, y) => y.score - x.score), depth };
  }

  return { LEVELS, pickComputerMove, analysePosition };
}
