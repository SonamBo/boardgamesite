// Chess's Expert level: Stockfish 10 (GPL-3.0, /assets/engine/, unmodified, in its own Web Worker) chooses the
// computer's move. Separate from the game review's Stockfish (analysis.js), so their settings never mix.
//   const uci = await stockfishMove(fen);   // e.g. 'e2e4', 'e7e8q'
//   stopStockfish();                         // new game / resign: drop a reply on its way
// Skill Level 15 (of 20) with about a second a move: far stronger than Hard, still beatable by a strong player.
const SKILL = 15, MOVE_MS = 1000;
let w = null, waiting = null, generation = 0;

function engine() {
  if (w) return w;
  const wasm = typeof WebAssembly === 'object' && WebAssembly.validate(Uint8Array.of(0x0, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00));
  w = new Worker(wasm ? '/assets/engine/stockfish.wasm.js' : '/assets/engine/stockfish.js');
  w.onmessage = (e) => {
    const line = String(e.data);
    if (line.startsWith('bestmove') && waiting) { const done = waiting; waiting = null; done(line.split(' ')[1]); }
  };
  w.postMessage('uci');
  w.postMessage('setoption name Hash value 16');
  w.postMessage('setoption name Skill Level value ' + SKILL);
  w.postMessage('isready');
  return w;
}

export function stockfishMove(fen) {
  const mine = generation;
  return new Promise((resolve) => {
    waiting = (uci) => { if (mine === generation) resolve(uci); };
    engine().postMessage('position fen ' + fen);
    engine().postMessage('go movetime ' + MOVE_MS);
  });
}

export function stopStockfish() {
  generation++;
  if (w && waiting) { w.postMessage('stop'); waiting = null; }
}
