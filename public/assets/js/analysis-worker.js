// Background analysis for Checkers, Russian and Brazilian Checkers, Mancala, Reversi, Four in a Row, Five in a Row and Hex game reviews, so the page
// stays responsive.
// Message in: { id, game, position, side, timeMs, move } (move: the one played, which Hex and Five in a Row need). Message out: { id, scores: [{ name, score }], depth }.
import * as K from './checkers-engine.js';
import * as RK from './russian-checkers-engine.js';
import * as BK from './brazilian-checkers-engine.js';
import * as M from './mancala-rules.js';
import * as R from './reversi-engine.js';
import * as F from './c4-engine.js';
import * as H from './hex-ai.js';
import * as G from './gomoku-ai.js';

const FILES = 'abcdefgh';
const sqName = (i) => FILES[i % 8] + (8 - Math.floor(i / 8));
const pitName = (i) => (i <= 5 ? String(i + 1) : 't' + (13 - i));
// Reversi and Four in a Row positions: rows of '.', 'g' (the first player) and 'b' (the second), top row first
const cellsOf = (text, gold, black) => text.split(' ')[0].replace(/\//g, '').split('').map((ch) => (ch === 'g' ? gold : ch === 'b' ? black : 0));
const rvName = (i) => FILES[i & 7] + ((i >> 3) + 1);

self.onmessage = (e) => {
  const { id, game, position, side, timeMs, move } = e.data;
  let out;
  if (game === 'checkers' || game === 'russian-checkers' || game === 'brazilian-checkers') {
    const r = (game === 'checkers' ? K : game === 'brazilian-checkers' ? BK : RK).analysePosition(position, side, timeMs);
    out = { scores: r.scores.map((x) => ({ name: x.move.path.map(sqName).join('-'), score: x.score })), depth: r.depth };
  } else if (game === 'reversi') {
    const r = R.analysePosition(cellsOf(position, R.YOU, R.CPU), side, timeMs);
    out = { scores: r.scores.map((x) => ({ name: rvName(x.move), score: x.score })), depth: r.depth };
  } else if (game === 'c4') {
    const r = F.analysePosition(cellsOf(position, F.YOU, F.CPU), F.YOU, timeMs);
    out = { scores: r.scores.map((x) => ({ name: String(x.col + 1), score: x.score })), depth: r.depth };
  } else if (game === 'gomoku') {
    const files = 'abcdefghijklmno', name = (i) => files[i % 15] + (15 - Math.floor(i / 15));
    const played = (15 - Number(move.slice(1))) * 15 + files.indexOf(move[0]);
    out = { scores: G.analyseMove(cellsOf(position, 1, 2), side, played, timeMs).map((x) => ({ name: name(x.i), score: x.score })), depth: 0 };
  } else if (game === 'hex') {
    const n = position.split(' ')[0].split('/').length, name = (i) => 'abcdefghijk'[i % n] + (Math.floor(i / n) + 1);
    const played = (Number(move.slice(1)) - 1) * n + 'abcdefghijk'.indexOf(move[0]);
    out = { scores: H.analyseMove(cellsOf(position, 1, 2), n, side, played, timeMs).map((x) => ({ name: name(x.i), score: x.score })), depth: 0 };
  } else {
    const r = M.analysePosition(position, side, timeMs);
    out = { scores: r.scores.map((x) => ({ name: pitName(x.pit), score: x.score })), depth: r.depth };
  }
  self.postMessage({ id, ...out });
};
