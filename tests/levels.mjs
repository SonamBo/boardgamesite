// Computer-player checks: each level must beat the one below it, and Chess must not give pieces away.
// Runs the site's own engine files in Node (no browser). Usage, from tests/:
//   node levels.mjs            all checks (about 2 minutes)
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
    for (const [lvl, maxPieceLoss] of [['easy', 0.1], ['medium', 0.04]]) {
      let lostPiece = 0;
      for (const s of positions) {
        const truth = C.judge(s, 3), key = (m) => m.from + '-' + m.to + (m.promo || '');
        const val = new Map(truth.map((x) => [key(x.m), x.v]));
        if (truth[0].v - val.get(key(C.bestMove(s, lvl))) >= 300) lostPiece++;
      }
      const share = lostPiece / positions.length;
      out.push([`Chess ${lvl}: moves giving away a piece ${(share * 100).toFixed(0)}% (max ${Math.round(maxPieceLoss * 100)}%)`, share <= maxPieceLoss]);
    }
    return out;
  },

  async c4() {
    const E = await load('c4-engine.js');
    const flip = (b) => b.map((v) => (v === E.YOU ? E.CPU : v === E.CPU ? E.YOU : v));
    const play = (la, lb) => (aFirst) => {
      let b = E.emptyBoard(), p = E.YOU;
      const lvl = { [E.YOU]: aFirst ? la : lb, [E.CPU]: aFirst ? lb : la };
      const who = { [E.YOU]: aFirst ? 'a' : 'b', [E.CPU]: aFirst ? 'b' : 'a' };
      for (;;) {
        if (E.isFull(b)) return 'd';
        b = E.place(b, p === E.CPU ? E.pickComputerMove(b, lvl[p]) : E.pickComputerMove(flip(b), lvl[p]), p);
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
        if (E.legalMoves(b, side).length) b = E.play(b, E.pickComputerMove(b, lvl[side], Math.random, side), side).board;
        side = -side;
      }
      const c = E.count(b);
      return c.you === c.cpu ? 'd' : c.you > c.cpu ? who[E.YOU] : who[E.CPU];
    };
    return [await spacing('Reversi', 'easy', 'medium', 16, play), await spacing('Reversi', 'medium', 'hard', 8, play)];
  },

  async checkers() {
    const E = await load('checkers-engine.js');
    const play = (la, lb) => (aFirst) => {
      let b = E.startBoard(), side = E.YOU, quiet = 0, last = 24;
      const lvl = { [E.YOU]: aFirst ? la : lb, [E.CPU]: aFirst ? lb : la };
      const who = { [E.YOU]: aFirst ? 'a' : 'b', [E.CPU]: aFirst ? 'b' : 'a' };
      for (let ply = 0; ply < 200; ply++) {
        if (!E.legalMoves(b, side).length) return who[-side];
        b = E.applyMove(b, E.pickComputerMove(b, lvl[side], Math.random, side));
        const c = E.countPieces(b), n = c.you + c.cpu;
        quiet = n === last ? quiet + 1 : 0; last = n;
        if (quiet >= 80) return 'd';
        side = -side;
      }
      return 'd';
    };
    return [await spacing('Checkers', 'easy', 'medium', 16, play)];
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
    return [await spacing('Backgammon', 'easy', 'medium', 200, play, 0.6), await spacing('Backgammon', 'medium', 'hard', 200, play, 0.55)];
  },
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
