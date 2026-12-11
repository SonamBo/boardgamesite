// The computer's turn in the board games: think in a background worker, and pace the reply like a person.
//   const move = await think('checkers', [board, level, side]);   // resolves with the engine's move
//   stopThinking();                                                // new game / undo: drop any reply on its way
//   const tip = await hintMove('chess', [position, 'medium']);      // a hint, worked out in its own worker
// A reply arrives no sooner than `minMs` after the turn starts (default 700 ms), so quick moves don't snap
// back instantly; a forced move (only one choice) comes after `forcedMs` (300 ms). The search itself has
// its own time limit per level. A reply that belongs to a stopped turn never resolves. Hints have a worker of
// their own, so stopping the computer's turn never leaves a hint waiting.
import { choose } from './think-engines.js';

// on the page: wait a frame first so the "thinking…" message gets drawn
const onPage = (game, args) => new Promise((r) => setTimeout(r, 30)).then(() => choose(game, args));

// One background worker and the jobs waiting on it.
function pool() {
  let worker = null, broken = false, nextId = 1;
  const waiting = new Map();
  function start() {
    if (worker || broken || typeof Worker === 'undefined') return worker;
    try {
      worker = new Worker('/assets/js/think-worker.js', { type: 'module' });
    } catch (e) { broken = true; return null; }
    worker.onmessage = (e) => {
      const job = waiting.get(e.data.id);
      if (!job) return;
      waiting.delete(e.data.id);
      if (e.data.error) job.fail(new Error(e.data.error)); else job.done(e.data.move);
    };
    // a browser without module workers (or a worker that fails to load offline): think on the page instead
    worker.onerror = (e) => {
      e.preventDefault?.();
      broken = true; worker.terminate(); worker = null;
      const jobs = [...waiting.values()]; waiting.clear();
      for (const job of jobs) onPage(job.game, job.args).then(job.done, job.fail);
    };
    return worker;
  }
  return {
    run(game, args) {
      const w = start();
      if (!w) return onPage(game, args);
      return new Promise((done, fail) => {
        const id = nextId++;
        waiting.set(id, { game, args, done, fail });
        w.postMessage({ id, game, args });
      });
    },
    // stop a search still running, so the next one doesn't wait behind it
    stop() { if (worker && waiting.size) { worker.terminate(); worker = null; waiting.clear(); } },
  };
}

const moves = pool(), hints = pool();
let generation = 0;

export function think(game, args, { minMs = 700, forcedMs = 300, forced = false } = {}) {
  const mine = generation;
  const pause = new Promise((r) => setTimeout(r, forced ? forcedMs : minMs));
  return Promise.all([moves.run(game, args), pause]).then(([move]) => {
    if (mine !== generation) return new Promise(() => {});   // this turn was stopped: never reply
    return move;
  });
}

// New game, undo, resign: forget any turn in progress.
export function stopThinking() {
  generation++;
  moves.stop();
}

// A hint: the same engines, in their own worker, with no pause. It always answers (the page decides whether
// the answer still fits the board).
export const hintMove = (game, args) => hints.run(game, args);
