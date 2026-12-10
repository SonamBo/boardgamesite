// The computer's thinking for the board games, run in the background so the page never freezes.
// Message in: { id, game, args }. Message out: { id, move } or { id, error }.
// think.js sends the messages; the same `choose` runs on the page itself if workers aren't available.
import { choose } from './think-engines.js';

self.onmessage = async (e) => {
  const { id, game, args } = e.data;
  try {
    self.postMessage({ id, move: await choose(game, args) });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
