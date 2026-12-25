// Asks a solver a question, in a background worker where the browser has one:
//   await ask('box', { map, boxes, player })   → pushes to the end, null (can't be solved any more) or undefined (not known)
//   await ask('peg', { pegs })                 → jumps to one peg, null or undefined, the same way
//   await ask('peg-back', { past: [pegs, …] }) → how many jumps to undo to have one peg possible again (null: not known)
import * as Box from './box-engine.js';
import * as Peg from './peg-engine.js';

export function answer(kind, a) {
  if (kind === 'box') { const L = Box.parse(a.map); return Box.solve(L, a.boxes, a.player); }
  if (kind === 'peg') return Peg.solve(a.pegs, 5000);
  if (kind === 'peg-back') {
    const end = Date.now() + 6000;
    for (let k = a.past.length - 1; k >= 0 && Date.now() < end; k--) if (Peg.solve(a.past[k], 3000)) return a.past.length - k;
    return null;
  }
  return undefined;
}

let worker = null, broken = false, nextId = 1;
const waiting = new Map();
const onPage = (kind, args) => new Promise((r) => setTimeout(() => r(answer(kind, args)), 30));
export function ask(kind, args) {
  if (!worker && !broken && typeof Worker !== 'undefined') {
    try {
      worker = new Worker('/assets/js/puzzle-worker.js', { type: 'module' });
      worker.onmessage = (e) => { const job = waiting.get(e.data.id); waiting.delete(e.data.id); if (job) job.done(e.data.result); };
      // no module workers here (or offline): work it out on the page instead
      worker.onerror = (e) => {
        e.preventDefault?.();
        broken = true; worker.terminate(); worker = null;
        const jobs = [...waiting.values()]; waiting.clear();
        for (const j of jobs) onPage(j.kind, j.args).then(j.done);
      };
    } catch (e) { broken = true; worker = null; }
  }
  if (!worker) return onPage(kind, args);
  return new Promise((done) => { const id = nextId++; waiting.set(id, { kind, args, done }); worker.postMessage({ id, kind, args }); });
}
// Drop questions about a position that has changed, so the next answer doesn't wait behind them.
export function dropQuestions() {
  if (!worker || !waiting.size) return;
  worker.terminate(); worker = null; waiting.clear();
}
