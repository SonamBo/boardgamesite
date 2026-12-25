// Which engine function picks the computer's move in each game. Shared by think-worker.js (in the
// background) and think.js (on the page, when a worker can't start). Engines load only when first needed.
const engines = {
  chess: () => import('./chess-engine.js'),
  checkers: () => import('./checkers-engine.js'),
  'russian-checkers': () => import('./russian-checkers-engine.js'),
  'brazilian-checkers': () => import('./brazilian-checkers-engine.js'),
  reversi: () => import('./reversi-engine.js'),
  go: () => import('./go-engine.js'),
  morris: () => import('./morris-engine.js'),
  gomoku: () => import('./gomoku-ai.js'),
  hex: () => import('./hex-ai.js'),
  c4: () => import('./c4-engine.js'),
  dots: () => import('./dots-ai.js'),
};

export async function choose(game, args) {
  const E = await engines[game]();
  switch (game) {
    case 'chess': { const [position, level, past] = args; return E.bestMove(position, level, Math.random, past); }
    case 'hex': { const [board, size, player, level, swap] = args; return E.pickCell(board, size, player, level, Math.random, 0, swap); }
    case 'gomoku': { const [board, player, level] = args; return E.pickSpot(board, player, level); }
    case 'morris': { const [state, player, level, seen] = args; return E.pickMove(state, player, level === 'hint' ? 'hard' : level, Math.random, level === 'hint' ? 500 : 1000, seen); }
    case 'dots': { const [lines, n, level] = args; return E.pickLine(new Set(lines), n, level); }
    case 'go': { const [board, colour, prev, level] = args; if (level === 'dead') return E.deadStones(board); return E.bestMove(board, colour, prev, level); }
    default: { const [board, level, side, past] = args; return E.pickComputerMove(board, level, Math.random, side, past); }
  }
}
