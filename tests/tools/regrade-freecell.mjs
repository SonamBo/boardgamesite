// Second pass for the FreeCell deals grade-freecell.mjs gave up on (undecided.txt: one deal number a line),
// with bigger searches: M if solved with 3 free cells, H with 4.
import { solve, dealCards } from '../../public/assets/js/freecell-solver.js';
import { readFileSync, appendFileSync } from 'fs';
for (const n of readFileSync('undecided.txt', 'utf8').trim().split('\n').map(Number)) {
  const d = dealCards(n);
  let g = '?';
  if (solve(d, { cells: 3, cap: 100000 }).win) g = 'M';
  else if (solve(d, { cells: 4, cap: 400000 }).win) g = 'H';
  appendFileSync('regrade.txt', n + ' ' + g + '\n');
}
