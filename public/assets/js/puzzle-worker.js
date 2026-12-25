// Solves Box Pusher and Peg Solitaire positions in the background, so the page never freezes (see puzzle-solver.js).
import { answer } from './puzzle-solver.js';

self.onmessage = (e) => self.postMessage({ id: e.data.id, result: answer(e.data.kind, e.data.args) });
