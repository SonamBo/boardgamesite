// Grades the 32,000 numbered FreeCell deals: node grade-freecell.mjs <from> <to> <out.txt> (lines: deal grade nodes).
// E: solved with 2 free cells, M: with 3, H: only with 4, X: no solution, ?: gave up. Two halves run in parallel.
import { solve, dealCards } from '../../public/assets/js/freecell-solver.js';
import { appendFileSync } from 'fs';
const [a, b, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
let buf = '';
for (let n = a; n <= b; n++) {
  const d = dealCards(n);
  let r = solve(d, { cells: 2, cap: 20000 });
  let g = 'E', nodes = r.nodes;
  if (!r.win) { r = solve(d, { cells: 3, cap: 30000 }); g = 'M'; nodes = r.nodes; }
  if (!r.win) { r = solve(d, { cells: 4, cap: 150000 }); g = 'H'; nodes = r.nodes; }
  if (!r.win) g = r.win === false ? 'X' : '?';
  buf += n + ' ' + g + ' ' + nodes + '\n';
  if (n % 200 === 0) { appendFileSync(out, buf); buf = ''; }
}
appendFileSync(out, buf);
