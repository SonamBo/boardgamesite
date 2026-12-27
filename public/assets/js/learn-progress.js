// Learning progress, kept in this browser (and synced to the player's account by accounts.js).
//   bgs-learn-<game>   { done: { <lesson slug>: <time finished> }, xp, chests: { <unit id>: time }, jump: <unit index> }
//                      (jump: the furthest unit unlocked by passing a "Jump here?" test)
//   bgs-activity       { 'YYYY-MM-DD': { <game>: steps done that day } } (last 60 days)
import { store } from './store.js';

const LEARN = (game) => 'bgs-learn-' + game;
export const ACTIVITY = 'bgs-activity';

export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

export function progress(game) {
  const v = store.get(LEARN(game), null);
  return { ...(v || {}), done: (v && v.done) || {}, xp: (v && v.xp) || 0, chests: (v && v.chests) || {}, jump: (v && v.jump) || 0 };
}

export const isDone = (game, slug) => !!progress(game).done[slug];

export function complete(game, slug, xp = 20) {
  const p = progress(game);
  const first = !p.done[slug];
  if (first) { p.done[slug] = Date.now(); p.xp += xp; }
  store.set(LEARN(game), p);
  logActivity(game, 3);
  return first;
}

// A unit's gift chest: bonus XP, once.
export function openChest(game, unitId, xp = 30) {
  const p = progress(game);
  if (p.chests[unitId]) return false;
  p.chests[unitId] = Date.now();
  p.xp += xp;
  store.set(LEARN(game), p);
  return true;
}
// Passing a "Jump here?" test unlocks everything up to that unit.
export function jumpTo(game, unitIndex) {
  const p = progress(game);
  if (unitIndex <= p.jump) return;
  p.jump = unitIndex;
  store.set(LEARN(game), p);
  logActivity(game, 3);
}

// Count something the player did today (lessons, puzzles, rated games), for streaks and the dashboard chart.
export function logActivity(game, n = 1) {
  const a = store.get(ACTIVITY, {}) || {};
  const k = dayKey();
  a[k] = a[k] || {};
  a[k][game] = (a[k][game] || 0) + n;
  // keep two months
  const keys = Object.keys(a).sort();
  while (keys.length > 60) delete a[keys.shift()];
  store.set(ACTIVITY, a);
}

// Days in a row (ending today or yesterday) with any activity: a lesson, puzzle, rated game or daily challenge.
function activeDays() {
  const a = store.get(ACTIVITY, {}) || {};
  const daily = store.get('bgs-daily-log', {}) || {};
  return (k) => !!(a[k] && Object.keys(a[k]).length) || !!(daily[k] && daily[k].hub);
}
export function streak() {
  const on = activeDays();
  const d = new Date();
  if (!on(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (on(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export const activeToday = () => activeDays()(dayKey());

// XP across every learning path (lessons and gift chests).
export const LEARN_GAMES = ['chess', 'checkers', 'russian-checkers', 'brazilian-checkers', 'mancala', 'go', 'reversi', 'four-in-a-row', 'five-in-a-row', 'hex', 'nine-mens-morris', 'dots-and-boxes', 'spades', 'hearts', 'gin-rummy', 'freecell', 'mines', 'picture-logic', 'slide-merge', 'sliding-tiles', 'tile-match', 'liars-dice', 'spider', 'tripeaks', 'pyramid', 'golf', 'crazy-eights', 'hot-dice', 'dice-poker', 'five-dice', 'cryptogram', 'letter-tiles', 'sudoku', 'backgammon', 'solitaire'];
export const LEARN_NAME = { chess: 'Chess', checkers: 'Checkers', 'russian-checkers': 'Russian Checkers', 'brazilian-checkers': 'Brazilian Checkers', mancala: 'Mancala', go: 'Go', reversi: 'Reversi', 'four-in-a-row': 'Four in a Row', 'five-in-a-row': 'Five in a Row', hex: 'Hex', 'nine-mens-morris': 'Nine Men’s Morris', 'dots-and-boxes': 'Dots and Boxes', spades: 'Spades', hearts: 'Hearts', 'gin-rummy': 'Gin Rummy', freecell: 'FreeCell', mines: 'Mines', 'picture-logic': 'Picture Logic', 'slide-merge': 'Slide & Merge', 'sliding-tiles': 'Sliding Tiles', 'tile-match': 'Tile Match', 'liars-dice': 'Liar’s Dice', spider: 'Spider Solitaire', tripeaks: 'TriPeaks', pyramid: 'Pyramid Solitaire', golf: 'Golf Solitaire', 'crazy-eights': 'Crazy Eights', 'hot-dice': 'Hot Dice', 'dice-poker': 'Dice Poker', 'five-dice': 'Five Dice', cryptogram: 'Cryptogram', 'letter-tiles': 'Letter Tiles', sudoku: 'Sudoku', backgammon: 'Backgammon', solitaire: 'Solitaire' };
export const totalXp = () => LEARN_GAMES.reduce((n, g) => n + progress(g).xp, 0);
