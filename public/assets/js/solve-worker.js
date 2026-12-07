// Runs a solitaire solver away from the page, for hints, "can this still be won?" and finding deals.
// In: { id, game: 'freecell' | 'klondike' | 'spider', state, opts } or { id, game, find: { level, draw } }.
// Out: { id, win, move } (move: the next step), or { id, seed } for a deal.
self.onmessage = async (e) => {
  const { id, game, state, opts, find } = e.data;
  const m = await import('./' + game + '-solver.js');
  if (find) { self.postMessage({ id, seed: m.findDeal(find.level, find.draw) }); return; }
  const r = m.solve(state, opts || {});
  self.postMessage({ id, win: r.win, move: (r.path || []).find((x) => !x.auto) || null });
};
