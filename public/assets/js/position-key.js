// A short text for a solitaire position, so a move on a winning line can be looked up by where the game stands.
// The solvers (which write the line) and the game pages (which follow it) share these.
const pile = (col, id) => col.map((x) => (x.up ? '' : '-') + id(x)).join('.');
export const keyFor = {
  klondike: (s) => [s.stock.join('.'), s.waste.join('.'), s.found.map((f) => f.length).join('.')].concat(s.tab.map((c) => pile(c, (x) => x.c))).join('|'),
  freecell: (s) => [s.cells.map((c) => (c == null ? '' : c)).join('.'), s.found.join('.')].concat(s.cols.map((c) => c.join('.'))).join('|'),
  spider: (s) => [s.stock.length, s.done | 0].concat(s.cols.map((c) => pile(c, (x) => x.id))).join('|')
};
