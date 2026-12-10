// The computer's turn in the board games: think in a background worker, and pace the reply like a person.
//   const move = await think('checkers', [board, level, side]);   // resolves with the engine's move
//   stopThinking();                                                // new game / undo: drop any reply on its way
// A reply arrives no sooner than `minMs` after the turn starts (default 700 ms), so quick moves don't snap
// back instantly; a forced move (only one choice) comes after `forcedMs` (300 ms). The search itself has
// its own time limit per level. A reply that belongs to a stopped turn never resolves.
import { choose } from './think-engines.js';

let worker = null, broken = false, nextId = 1, generation = 0;
const waiting = new Map();

function startWorker() {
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

// on the page: wait a frame first so the "thinking…" message gets drawn
const onPage = (game, args) => new Promise((r) => setTimeout(r, 30)).then(() => choose(game, args));

function inBackground(game, args) {
  const w = startWorker();
  if (!w) return onPage(game, args);
  return new Promise((done, fail) => {
    const id = nextId++;
    waiting.set(id, { game, args, done, fail });
    w.postMessage({ id, game, args });
  });
}

export function think(game, args, { minMs = 700, forcedMs = 300, forced = false } = {}) {
  const mine = generation;
  const pause = new Promise((r) => setTimeout(r, forced ? forcedMs : minMs));
  return Promise.all([inBackground(game, args), pause]).then(([move]) => {
    if (mine !== generation) return new Promise(() => {});   // this turn was stopped: never reply
    return move;
  });
}

// New game, undo, resign: forget any turn in progress. A search still running is stopped so the next turn
// doesn't wait behind it.
export function stopThinking() {
  generation++;
  if (worker && waiting.size) { worker.terminate(); worker = null; waiting.clear(); }
}
