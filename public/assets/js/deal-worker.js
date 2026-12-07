// A worker that deals winnable TriPeaks and Pyramid games. In: { game, level, id }. Out: { id, deck }.
import { findDeal } from './deal-worker-core.js';
self.onmessage = (e) => { const { game, level, id } = e.data; self.postMessage({ id, deck: findDeal(game, level) }); };
