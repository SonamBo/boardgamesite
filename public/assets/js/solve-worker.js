// Runs a solitaire solver away from the page, for hints, "can this still be won?" and finding deals.
// In: { id, game: 'freecell' | 'klondike' | 'spider', state, opts } or { id, game, find: { level, draw } }.
// Out: { id, win, steps } (steps: the winning line, see line() in each solver), or { id, seed } for a deal.
self.onmessage = async (e) => {
  const { id, game, state, opts, find } = e.data;
  const m = await import('./' + game + '-solver.js');
  if (find) { self.postMessage({ id, seed: m.findDeal(find.level, find.draw) }); return; }
  self.postMessage({ id, ...m.line(state, opts || {}) });
};
