// Ask a solver about a position without stalling the page: a worker if there is one, else right here.
let worker = null, next = 0;
const waiting = new Map();
export function askSolver(game, state, opts) {
  const id = ++next;
  return new Promise((resolve) => {
    const here = () => import('./' + game + '-solver.js').then((m) => { const r = m.solve(state, opts || {}); resolve({ win: r.win, move: (r.path || []).find((x) => !x.auto) || null }); });
    try {
      if (!worker) {
        worker = new Worker('/assets/js/solve-worker.js', { type: 'module' });
        worker.onmessage = (e) => { const f = waiting.get(e.data.id); if (f) { waiting.delete(e.data.id); f(e.data); } };
      }
      waiting.set(id, resolve);
      worker.onerror = () => { waiting.delete(id); worker = null; here(); };
      worker.postMessage({ id, game, state: JSON.parse(JSON.stringify(state)), opts });
    } catch (err) { here(); }
  });
}

// A deal the solver can win, at a level: resolves to its seed
export function askDeal(game, level, draw) {
  const id = ++next;
  return new Promise((resolve) => {
    const here = () => import('./' + game + '-solver.js').then((m) => resolve(m.findDeal(level, draw)));
    try {
      if (!worker) {
        worker = new Worker('/assets/js/solve-worker.js', { type: 'module' });
        worker.onmessage = (e) => { const f = waiting.get(e.data.id); if (f) { waiting.delete(e.data.id); f(e.data); } };
      }
      waiting.set(id, (d) => resolve(d.seed));
      worker.onerror = () => { waiting.delete(id); worker = null; here(); };
      worker.postMessage({ id, game, find: { level, draw } });
    } catch (err) { here(); }
  });
}
