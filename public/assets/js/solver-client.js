// Ask a solver about a position without stalling the page: a worker if there is one, else right here.
// Hints and deals each have their own worker, so a hint never waits for the search for the next deal.
import { keyFor } from './position-key.js';

let next = 0;
const workers = { hint: null, deal: null };
function ask(kind, msg, here) {
  const id = ++next;
  return new Promise((resolve) => {
    let w = workers[kind];
    try {
      if (!w) {
        w = workers[kind] = { worker: new Worker('/assets/js/solve-worker.js', { type: 'module' }), waiting: new Map() };
        const { worker, waiting } = w;
        worker.onmessage = (e) => { const f = waiting.get(e.data.id); if (f) { waiting.delete(e.data.id); f.resolve(e.data); } };
        // a worker that fails: everything it was asked is worked out on the page instead
        worker.onerror = () => { if (workers[kind] && workers[kind].worker === worker) workers[kind] = null; const all = [...waiting.values()]; waiting.clear(); all.forEach((f) => f.here().then(f.resolve)); };
      }
      w.waiting.set(id, { resolve, here });
      w.worker.postMessage(JSON.parse(JSON.stringify({ ...msg, id })));
    } catch (err) { if (w) w.waiting.delete(id); here().then(resolve); }
  });
}

// The way to win from a position: { win: true | false | null (gave up), steps: [[position key, move]...] }
const askLine = (game, state, opts = {}) => ask('hint', { game, state, opts }, () => import('./' + game + '-solver.js').then((m) => m.line(state, opts)));

// A deal the solver can win, at a level: resolves to its seed
export const askDeal = (game, level, draw) => ask('deal', { game, find: { level, draw } },
  () => import('./' + game + '-solver.js').then((m) => ({ seed: m.findDeal(level, draw) }))).then((d) => d.seed);

// Hints that follow one winning line to its end. Solving afresh at every hint could send a player back and
// forth between two ways to win, and could lose sight of a win it had already found. The line is kept for the
// whole game; a new one is worked out only from a position that isn't on it.
export function winningLine(game) {
  const keyOf = keyFor[game];
  let moves = new Map(), pending = null, turn = 0, shown = null;
  const learn = (r) => { r.steps.forEach(([k, m]) => moves.set(k, m)); return r; };
  return {
    reset() { moves = new Map(); pending = null; shown = null; turn++; },
    // work out the line from the opening deal, ready for the first hint
    open(state, opts) {
      const t = turn;
      pending = askLine(game, state, opts).then((r) => { if (t === turn) learn(r); });
    },
    // the next move from here: { win, move }
    async next(state, opts) {
      const k = keyOf(state), t = turn;
      if (pending) await pending;
      let win = true, move = moves.get(k);
      if (!move) {
        const r = await askLine(game, state, opts);
        if (t === turn) learn(r);
        win = r.win; move = r.steps.length ? r.steps[0][1] : null;
      }
      if (t === turn) shown = move ? { k, move } : null;
      return { win, move };
    },
    // the move Hint has just lit, if the game still stands where it was asked: a tap on the lit card makes this
    // move, rather than going to the place a tap would choose by itself
    hinted: (state) => (shown && shown.k === keyOf(state) ? shown.move : null),
    // how many moves to take back to reach a position on the line (0 if none of them is)
    back(history) {
      for (let i = history.length - 1; i >= 0; i--) if (moves.has(keyOf(history[i]))) return history.length - i;
      return 0;
    }
  };
}
// What Hint says when the solver runs out of time: the way back to a position it can win, else general advice
export const lostSight = (n, advice) => 'The solver couldn’t see a way through from here. ' + (n ? 'Undo ' + n + (n === 1 ? ' move' : ' moves') + ' to get back to a way that wins' : advice);
