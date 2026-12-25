// Computer-player checks: each level must beat the one below it, and Chess must not give pieces away.
// Runs the site's own engine files in Node (no browser). Usage, from tests/:
//   node levels.mjs            all checks (about 5 minutes)
//   node levels.mjs chess c4   only the named checks
// Random numbers are seeded, so a run gives the same games every time. Exits with 1 if a check fails.
import { fileURLToPath } from 'node:url';

const JS = new URL('../public/assets/js/', import.meta.url);
const load = (f) => import(fileURLToPath(new URL(f, JS)));

// a seeded Math.random, so the engines' own randomness repeats run to run
let seed = 12345;
Math.random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const reseed = (n) => { seed = n; };

// play n games between two levels, alternating who starts; returns { a, b, d } (wins for each, draws)
async function match(n, playOne) {
  const r = { a: 0, b: 0, d: 0 };
  for (let g = 0; g < n; g++) r[await playOne(g % 2 === 0)]++;
  return r;
}

const checks = {
  // Chess: how much each level's move loses against the best move (exact 3-ply search) in varied positions
  async chess() {
    const C = await load('chess-engine.js');
    reseed(7);
    const positions = [];
    while (positions.length < 20) {
      let s = C.fromFen(C.START);
      const plies = 10 + Math.floor(Math.random() * 40);
      for (let p = 0; p < plies && C.legal(s).length; p++) s = C.make(s, C.bestMove(s, 'easy'));
      if (C.legal(s).length > 1) positions.push(s);
    }
    const out = [];
    for (const [lvl, maxPieceLoss] of [['easy', 0.5], ['medium', 0.04]]) {
      let lostPiece = 0;
      for (const s of positions) {
        const truth = C.judge(s, 3), key = (m) => m.from + '-' + m.to + (m.promo || '');
        const val = new Map(truth.map((x) => [key(x.m), x.v]));
        if (truth[0].v - val.get(key(C.bestMove(s, lvl))) >= 300) lostPiece++;
      }
      const share = lostPiece / positions.length;
      out.push([`Chess ${lvl}: moves giving away a piece ${(share * 100).toFixed(0)}% (max ${Math.round(maxPieceLoss * 100)}%)`, share <= maxPieceLoss]);
    }
    // every level finishes a won ending: the bare king plays the engine's best defence
    for (const lvl of ['easy', 'medium', 'hard']) {
      let won = 0;
      const fens = ['8/8/8/3k4/8/8/4Q3/4K3 w - - 0 1', '8/8/4k3/8/8/2K5/8/7R w - - 0 1'];
      for (const fen of fens) {
        let s = C.fromFen(fen), st;
        const keys = [C.key(s)];
        while (!(st = C.status(s, keys)).over) { s = C.make(s, s.turn === 'w' ? C.bestMove(s, lvl, Math.random, keys) : C.judge(s, 2)[0].m); keys.push(C.key(s)); }
        if (st.result === 'w') won++;
      }
      out.push([`Chess ${lvl}: won endings finished ${won}/${fens.length}`, won === fens.length]);
    }
    // a careful beginner (looks at the reply, but one move in five is a slip) isn't crushed on Easy
    let lost = 0;
    for (let g = 0; g < 8; g++) {
      let s = C.fromFen(C.START), st;
      const keys = [C.key(s)], me = g % 2 ? 'b' : 'w';
      for (let k = 0; k < 300 && !(st = C.status(s, keys)).over; k++) {
        const L = C.legal(s);
        let m;
        if (s.turn !== me) m = C.bestMove(s, 'easy', Math.random, keys);
        else if (Math.random() < 0.2) m = L[Math.floor(Math.random() * L.length)];
        else { const j = C.judge(s, 1), t = j.filter((x) => x.v >= j[0].v - 40); m = t[Math.floor(Math.random() * t.length)].m; }
        s = C.make(s, m); keys.push(C.key(s));
      }
      if (st.over && st.result !== 'draw' && st.result !== me) lost++;
    }
    out.push([`Chess: a careful beginner loses ${lost}/8 on Easy (max 3)`, lost <= 3]);
    return out;
  },

  async c4() {
    const E = await load('c4-engine.js');
    const play = (la, lb) => (aFirst) => {
      let b = E.emptyBoard(), p = E.YOU;
      const lvl = { [E.YOU]: aFirst ? la : lb, [E.CPU]: aFirst ? lb : la };
      const who = { [E.YOU]: aFirst ? 'a' : 'b', [E.CPU]: aFirst ? 'b' : 'a' };
      for (;;) {
        if (E.isFull(b)) return 'd';
        b = E.place(b, E.pickComputerMove(b, lvl[p], Math.random, p, 60), p);   // Hard gets 0.06 s a move here, 0.5 s on the site
        if (E.findLine(b, p)) return who[p];
        p = p === E.YOU ? E.CPU : E.YOU;
      }
    };
    return [await spacing('Four in a Row', 'easy', 'medium', 40, play), await spacing('Four in a Row', 'medium', 'hard', 30, play)];
  },

  async mancala() {
    const M = await load('mancala-rules.js');
    const play = (la, lb) => (aFirst) => {
      let b = M.start(), p = 0;
      const lvl = [aFirst ? la : lb, aFirst ? lb : la], who = [aFirst ? 'a' : 'b', aFirst ? 'b' : 'a'];
      while (!M.ended(b)) { const r = M.sow(b, p, M.pick(b, p, lvl[p])); b = r.b; if (!r.again) p = 1 - p; }
      return b[6] === b[13] ? 'd' : b[6] > b[13] ? who[0] : who[1];
    };
    return [await spacing('Mancala', 'easy', 'medium', 40, play), await spacing('Mancala', 'medium', 'hard', 40, play)];
  },

  async reversi() {
    const E = await load('reversi-engine.js');
    const play = (la, lb) => (aFirst) => {
      let b = E.startBoard(), side = E.YOU;
      const lvl = { [E.YOU]: aFirst ? la : lb, [E.CPU]: aFirst ? lb : la };
      const who = { [E.YOU]: aFirst ? 'a' : 'b', [E.CPU]: aFirst ? 'b' : 'a' };
      while (!E.isOver(b)) {
        if (E.legalMoves(b, side).length) b = E.play(b, E.pickComputerMove(b, lvl[side], Math.random, side, 100), side).board;
        side = -side;
      }
      const c = E.count(b);
      return c.you === c.cpu ? 'd' : c.you > c.cpu ? who[E.YOU] : who[E.CPU];
    };
    // Hard plays the ending perfectly: from 7 empty squares it never does worse than a full search says it can
    const solve = (b, s, passed = false) => {
      const m = E.legalMoves(b, s);
      if (!m.length) { const c = E.count(b); return passed ? (c.you - c.cpu) * s : -solve(b, -s, true); }
      return Math.max(...m.map((i) => -solve(E.play(b, i, s).board, -s)));
    };
    reseed(41);
    let slips = 0, tested = 0, stuck = 0;
    for (let g = 0; g < 10; g++) {
      let b = E.startBoard(), side = E.YOU;
      while (!E.isOver(b)) {
        const m = E.legalMoves(b, side);
        if (m.length > 1 && E.count(b).empty === 7) {
          tested++;
          const pick = E.pickComputerMove(b, 'hard', Math.random, side, 2000);
          if (-solve(E.play(b, pick, side).board, -side) < solve(b, side)) slips++;
        }
        if (m.length) { const i = E.pickComputerMove(b, g % 2 ? 'easy' : 'medium', Math.random, side); if (!m.includes(i)) { stuck++; break; } b = E.play(b, i, side).board; }
        side = -side;
      }
    }
    return [[`Reversi: Hard plays the ending perfectly (${tested} endings, ${slips} slips)`, tested > 3 && !slips], ['Reversi: every move is legal', !stuck],
      await spacing('Reversi', 'easy', 'medium', 16, play), await spacing('Reversi', 'medium', 'hard', 8, play)];
  },

  // Checkers, Russian and Brazilian: each level beats the one below, a beginner has a chance on Easy, and won
  // endings get finished
  async checkers() {
    const out = [];
    for (const [name, file, first, quietMax] of [['Checkers', 'checkers-engine.js', -1, 80], ['Russian Checkers', 'russian-checkers-engine.js', 1, 30], ['Brazilian Checkers', 'brazilian-checkers-engine.js', 1, 40]]) {
      const E = await load(file);
      const level = (l) => (b, side, past) => E.pickComputerMove(b, l, Math.random, side, past);
      // a careful beginner: looks at the reply, but one move in five is a slip
      const worth = (b, side) => b.reduce((t, p) => t + Math.sign(p) * side * (Math.abs(p) === 2 ? 2.5 : p ? 1 : 0), 0);
      const beginner = (b, side) => {
        const moves = E.legalMoves(b, side), any = (l) => l[Math.floor(Math.random() * l.length)];
        if (Math.random() < 0.2) return any(moves);
        const v = moves.map((m) => { const n = E.applyMove(b, m), r = E.legalMoves(n, -side); return r.length ? Math.min(...r.map((x) => worth(E.applyMove(n, x), side))) : 99; });
        return any(moves.filter((_, k) => v[k] === Math.max(...v)));
      };
      const game = (gold, black, b = E.startBoard(), side = first) => {
        let quiet = 0, past = [], seen = {};
        for (;;) {
          if (!E.legalMoves(b, side).length) return -side;
          const m = (side === 1 ? gold : black)(b, side, past);
          quiet = m.caps.length || Math.abs(b[m.path[0]]) !== 2 ? 0 : quiet + 1;
          if (quiet) past.push({ board: b, side }); else { past = []; seen = {}; }
          b = E.applyMove(b, m); side = -side;
          const k = b.join() + side; seen[k] = (seen[k] || 0) + 1;
          if ((seen[k] > 2 || quiet >= quietMax) && E.legalMoves(b, side).length) return 0;
        }
      };
      const play = (x, y) => (aFirst) => { const w = aFirst ? game(x, y) : -game(y, x); return w > 0 ? 'a' : w < 0 ? 'b' : 'd'; };
      reseed(11);
      out.push(await spacing(name, 'easy', 'medium', 16, (x, y) => play(level(x), level(y))));
      const r = await match(16, play(beginner, level('easy')));
      out.push([`${name} easy: a careful beginner wins ${r.a}/16 (at least 3)`, r.a >= 3]);
      if (name === 'Checkers') {
        for (const l of ['medium', 'hard']) {
          let won = 0;
          for (const [a, z, d] of [[56, 58, 7], [62, 40, 1], [35, 49, 17]]) { const b = Array(64).fill(0); b[a] = 2; b[z] = 2; b[d] = -2; if (game(level(l), level('hard'), b, 1) === 1) won++; }
          out.push([`Checkers ${l}: two kings against one won ${won}/3`, won === 3]);
        }
      }
    }
    return out;
  },

  async backgammon() {
    const B = await load('backgammon-engine.js');
    const die = () => 1 + Math.floor(Math.random() * 6);
    const play = (la, lb) => (aFirst) => {
      let s = B.start(), side = 0;
      const lvl = [aFirst ? la : lb, aFirst ? lb : la], who = [aFirst ? 'a' : 'b', aFirst ? 'b' : 'a'];
      for (let t = 0; t < 2000 && B.winner(s) < 0; t++) {
        for (const m of B.choose(s, side, [die(), die()], lvl[side])) s = B.apply(s, side, m);
        side = 1 - side;
      }
      const w = B.winner(s);
      return w < 0 ? 'd' : who[w];
    };
    // dice luck is large, so the bar is lower and the sample bigger
    return [await spacing('Backgammon', 'easy', 'medium', 200, play, 0.6), await spacing('Backgammon', 'medium', 'hard', 100, play, 0.65)];
  },
};

// Hearts: one Hard player against three Medium players must take clearly fewer points per round
checks.hearts = async () => {
  const H = await load('hearts-ai.js');
  const { trickWinner } = await load('tricks.js');
  const suit = (c) => Math.floor(c / 13);
  reseed(99);
  const N = 100, tot = [0, 0, 0, 0];
  for (let g = 0; g < N; g++) {
    const d = [...Array(52).keys()];
    for (let i = 51; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    const hands = [0, 1, 2, 3].map((k) => d.slice(k * 13, k * 13 + 13));
    const voids = [0, 1, 2, 3].map(() => new Set()), seen = new Set(), got = [0, 0, 0, 0];
    let trick = [], broken = false, first = true, turn = hands.findIndex((h) => h.includes(H.TWO_C));
    for (let n = 0; n < 52; n++) {
      const c = turn === 0
        ? H.hardPlay({ seat: 0, hand: hands[0], trick, counts: hands.map((h) => h.length), seen, voids, broken, firstTrick: first, rollouts: 120 })
        : H.rulePlay(H.legalCards(hands[turn], trick, broken, first), trick, !seen.has(H.QS) && !hands[turn].includes(H.QS));
      if (trick.length && suit(c) !== suit(trick[0].card)) voids[turn].add(suit(trick[0].card));
      hands[turn] = hands[turn].filter((x) => x !== c); trick.push({ seat: turn, card: c }); seen.add(c);
      if (suit(c) === 1) broken = true;
      if (trick.length === 4) { const w = trickWinner(trick); got[w] += trick.reduce((a, p) => a + H.pts(p.card), 0); trick = []; first = false; turn = w; }
      else turn = (turn + 1) % 4;
    }
    const moon = got.findIndex((x) => x === 26);
    if (moon >= 0) for (let k = 0; k < 4; k++) got[k] = k === moon ? 0 : 26;
    got.forEach((x, k) => (tot[k] += x));
  }
  const hard = tot[0] / N, medium = (tot[1] + tot[2] + tot[3]) / 3 / N;
  return [[`Hearts hard vs medium: ${hard.toFixed(1)} vs ${medium.toFixed(1)} points per round (need at least 1 fewer)`, hard <= medium - 1]];
};

// Dots and Boxes (4×4 boxes)
checks.dots = async () => {
  const D = await load('dots-ai.js');
  const n = 4, total = D.allLines(n).length;
  const play = (la, lb) => (aFirst) => {
    const L = new Set(), sc = { a: 0, b: 0 };
    let p = aFirst ? 'a' : 'b';
    while (L.size < total) {
      const id = D.pickLine(L, n, p === 'a' ? la : lb, Math.random, 20);   // Hard gets 0.02 s a line here, 0.45 s on the site
      const closed = D.boxesOf(n, id).filter(([r, c]) => D.count(L, r, c) === 3).length;
      L.add(id);
      if (closed) sc[p] += closed; else p = p === 'a' ? 'b' : 'a';
    }
    return sc.a === sc.b ? 'd' : sc.a > sc.b ? 'a' : 'b';
  };
  return [await spacing('Dots and Boxes', 'easy', 'medium', 60, play), await spacing('Dots and Boxes', 'medium', 'hard', 100, play)];
};

// Go: the count at the end is the same every time, and right for a finished board with dead stones on it
checks.go = async () => {
  const G = await load('go-engine.js');
  const rows = ['..xo.o...', 'x.xo...o.', '..xxoo...', '.x..xoooo', '....xxxxo', '.o...x.xx', '....x....', '..x...x..', '.........'];
  const b = rows.join('').split('').map((c) => (c === 'x' ? 1 : c === 'o' ? 2 : 0));
  const a = G.deadStones(b), again = G.deadStones(b), lone = 5 * 9 + 1;
  return [['Go: the count is the same twice', a.join() === again.join()], ['Go: a stone alone in the other side’s area is dead, and only that one', a.length === 1 && a[0] === lone]];
};

// Nine Men's Morris (Hard gets 0.2 s a move here, 1 s on the site)
checks.morris = async () => {
  const M = await load('morris-engine.js');
  const play = (la, lb) => (aFirst) => {
    let st = { b: new Array(24).fill(0), hand: [0, 9, 9] }, p = 1, quiet = 0;
    const lvl = { 1: aFirst ? la : lb, 2: aFirst ? lb : la }, who = { 1: aFirst ? 'a' : 'b', 2: aFirst ? 'b' : 'a' };
    for (let ply = 0; ply < 300; ply++) {
      if (M.lost(st, p)) return who[3 - p];
      const before = M.onBoard(st, 3 - p);
      st = M.apply(st, p, M.pickMove(st, p, lvl[p], Math.random, 200));
      quiet = M.onBoard(st, 3 - p) < before ? 0 : quiet + 1;
      if (!st.hand[1] && !st.hand[2] && quiet >= 100) return 'd';
      p = 3 - p;
    }
    return 'd';
  };
  return [await spacing("Nine Men's Morris", 'easy', 'medium', 30, play), await spacing("Nine Men's Morris", 'medium', 'hard', 24, play)];
};

// Five in a Row
checks.gomoku = async () => {
  const G = await load('gomoku-ai.js');
  const play = (la, lb) => (aFirst) => {
    const b = new Array(225).fill(0);
    const lvl = { 1: aFirst ? la : lb, 2: aFirst ? lb : la }, who = { 1: aFirst ? 'a' : 'b', 2: aFirst ? 'b' : 'a' };
    for (let n = 0, p = 1; n < 225; n++, p = 3 - p) {
      const i = G.pickSpot(b, p, lvl[p], Math.random, 150);   // Hard gets 0.15 s a move here, 1 s on the site
      if (b[i]) return 'illegal move';
      b[i] = p;
      if (G.lineAt(b, i, p)) return who[p];
    }
    return 'd';
  };
  // every level completes a five and stops one, in every direction, with or without a gap; and copes with a
  // board that is nearly full
  let missed = 0;
  for (const lvl of ['easy', 'medium', 'hard']) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) for (let gap = 0; gap < 5; gap++) for (const mover of [1, 2]) {
    const b = new Array(225).fill(0), at = (k) => (5 + dr * k) * 15 + (dc < 0 ? 9 : 5) + dc * k;
    for (let k = 0; k < 5; k++) if (k !== gap) b[at(k)] = 1;
    // the points just beyond the line are taken, so only the gap makes five
    b[at(-1)] = 2; b[at(5)] = 2;
    if (G.pickSpot(b, mover, lvl, Math.random, 100) !== at(gap)) missed++;
  }
  let illegal = 0;
  for (const lvl of ['easy', 'medium', 'hard']) {
    // columns of two and two, shifted each row pair: no five anywhere
    const b = Array.from({ length: 225 }, (_, i) => ((Math.floor(i / 15) + 2 * (Math.floor((i % 15) / 1) % 2)) % 4 < 2 ? 1 : 2));
    for (const free of [[0], [224, 112], [7, 8, 9]]) { const c = b.slice(); free.forEach((i) => { c[i] = 0; }); if (!free.includes(G.pickSpot(c, 1, lvl, Math.random, 100))) illegal++; }
  }
  return [[`Five in a Row: wins and blocks in one move (${missed} missed)`, !missed], [`Five in a Row: a nearly full board (${illegal} wrong)`, !illegal],
    await spacing('Five in a Row', 'easy', 'medium', 30, play), await spacing('Five in a Row', 'medium', 'hard', 12, play)];
};

// Hex (9×9; Hard gets 0.3 s a move here, 0.8 to 2 s on the site)
checks.hex = async () => {
  const H = await load('hex-ai.js');
  const n = 9;
  const play = (la, lb) => (aFirst) => {
    const b = new Array(n * n).fill(0);
    const lvl = { 1: aFirst ? la : lb, 2: aFirst ? lb : la }, who = { 1: aFirst ? 'a' : 'b', 2: aFirst ? 'b' : 'a' };
    for (let k = 0, p = 1; k < n * n; k++, p = 3 - p) {
      b[H.pickCell(b, n, p, lvl[p], Math.random, 300)] = p;
      if (H.distance(b, n, p) === 0) return who[p];
    }
    return 'd';
  };
  // every level takes a win in one move, and stops yours: fill a line across the board but for one cell
  reseed(77);
  let missed = 0;
  for (const lvl of ['easy', 'medium', 'hard']) for (const size of [7, 9, 11]) for (const p of [1, 2]) for (const mover of [1, 2]) {
    const b = new Array(size * size).fill(0), gap = Math.floor(Math.random() * size), line = Math.floor(Math.random() * size);
    for (let k = 0; k < size; k++) if (k !== gap) b[p === 1 ? k * size + line : line * size + k] = p;
    // the cells either side of the gap are taken, so only the gap itself joins the line
    const want = p === 1 ? gap * size + line : line * size + gap;
    for (let i = 0; i < size * size; i++) if (!b[i] && i !== want) { b[i] = p; if (H.distance(b, size, p) === 0) b[i] = 3 - p; else b[i] = 0; }
    if (H.distance(b, size, 3 - p) === 0) continue;
    if (H.pickCell(b, size, mover, lvl, Math.random, 100) !== want) missed++;
  }
  // with the swap rule on, the computer opens on a fair cell, not the centre, and takes over a centre stone
  let unfair = 0;
  for (const size of [7, 9, 11]) for (let k = 0; k < 40; k++) {
    if (H.wantsSwap(size, H.openingCell(size, true, 'easy'), 'easy')) unfair++;
    if (!H.wantsSwap(size, (size * size - 1) / 2, 'easy')) unfair++;
  }
  return [[`Hex: wins and blocks in one move (${missed} missed)`, !missed], ['Hex: fair first stones with the swap rule', !unfair],
    await spacing('Hex', 'easy', 'medium', 20, play), await spacing('Hex', 'medium', 'hard', 8, play)];
};

// the stronger level (b) must win at least `need` of the decided games
async function spacing(name, la, lb, n, play, need = 0.6) {
  reseed(n * 31 + la.length);
  const r = await match(n, play(la, lb));
  const share = r.b / Math.max(1, r.a + r.b);
  return [`${name} ${lb} vs ${la}: ${r.b}–${r.a}${r.d ? ` (${r.d} drawn)` : ''}, ${(share * 100).toFixed(0)}% (need ${Math.round(need * 100)}%)`, share >= need];
}

const only = process.argv.slice(2);
let failed = 0;
for (const [name, run] of Object.entries(checks)) {
  if (only.length && !only.includes(name)) continue;
  const t = Date.now();
  for (const [text, ok] of await run()) {
    console.log((ok ? 'ok    ' : 'FAIL  ') + text);
    if (!ok) failed++;
  }
  console.log(`      (${name}: ${((Date.now() - t) / 1000).toFixed(0)} s)`);
}
if (failed) { console.log(failed + ' check(s) failed'); process.exit(1); }
