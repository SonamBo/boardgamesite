// Finds TriPeaks and Pyramid deals that can be won, at the level asked for. Runs in deal-worker.js, away from
// the page so it never stalls (or on the page if workers aren't available).
import { triSolve, triEase, pyrSolve } from './peaks-solver.js';

const PASSES = { easy: Infinity, medium: 3, hard: 1 };
function shuffled() {
  const a = [...Array(52).keys()];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// TriPeaks levels by how forgiving the deal is: the share of random players that would clear it
const TRI_BAND = { easy: [0.5, 1.01], medium: [0.15, 0.5], hard: [0, 0.15] };
export function findDeal(game, level) {
  let other = null;   // a TriPeaks deal of another level that can be won, in case none of this one turns up
  for (let tries = 0; tries < 400 || !other; tries++) {
    const d = shuffled();
    if (game === 'tripeaks') {
      const S = { peaks: d.slice(0, 28), waste: [d[28]], stock: d.slice(29) };
      if (!triSolve(S).win) continue;
      const e = triEase(S);
      const [lo, hi] = TRI_BAND[level] || TRI_BAND.medium;
      if (e >= lo && e < hi) return d;
      other = d;
    } else {
      const S = { pyr: d.slice(0, 28), waste: [], stock: d.slice(28), pass: 1 };
      if (pyrSolve(S, PASSES[level] ?? 3).win) return d;
    }
  }
  return other;
}
