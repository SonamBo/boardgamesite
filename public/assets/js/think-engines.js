// Which engine function picks the computer's move in each game. Shared by think-worker.js (in the
// background) and think.js (on the page, when a worker can't start). Engines load only when first needed.
const engines = {
  chess: () => import('./chess-engine.js'),
  checkers: () => import('./checkers-engine.js'),
  'russian-checkers': () => import('./russian-checkers-engine.js'),
  reversi: () => import('./reversi-engine.js'),
  go: () => import('./go-engine.js'),
};

export async function choose(game, args) {
  const E = await engines[game]();
  switch (game) {
    case 'chess': { const [position, level] = args; return E.bestMove(position, level); }
    case 'go': { const [board, colour, prev, level] = args; return E.bestMove(board, colour, prev, level); }
    default: { const [board, level, side] = args; return E.pickComputerMove(board, level, Math.random, side); }
  }
}
