// Word Grid: find as many words as you can in a 4×4 grid of letters before the clock runs out.
// Words follow neighbouring squares (including diagonals) and can't use a square twice.
import { setStatus, MASCOT, gameInProgress, confirmNewGame } from './game-ui.js';
import { store } from './site.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { soloRecord, fmt, focusByPointer } from './solo.js';
import { words, trie, shuffled } from './word-lib.js';

const $ = (id) => document.getElementById(id);
const N = 4, SECONDS = 180;
// Our own sixteen letter dice.
const DICE = ['aaeeng', 'abbjoo', 'achops', 'affkps', 'aoottw', 'cimotu', 'deilrx', 'delrvy', 'distty', 'eeghnw', 'eeinsu', 'ehrtvw', 'eiosst', 'elrtty', 'himnuq', 'hlnnrz'];
const POINTS = (n) => (n <= 4 ? 1 : n === 5 ? 2 : n === 6 ? 3 : n === 7 ? 5 : 11);
const rec = soloRecord('bgs-grid-stats', { onPaint: paintRecord });
const SAVE = 'bgs-grid-game';   // a game in progress: { grid, found, remain } (ms of clock left)

let grid, all, found, path, left, tick, over, started, remain;
const T = trie(words().filter((w) => w.length >= 3 && w.length <= 9));
const cells = [...document.querySelectorAll('.wgd-cell')];
const face = (ch) => (ch === 'q' ? 'qu' : ch);

const near = (a, b) => a !== b && Math.abs(Math.floor(a / N) - Math.floor(b / N)) <= 1 && Math.abs(a % N - b % N) <= 1;

// Every word in the grid.
function solve() {
  const out = new Set();
  function go(i, node, used) {
    let n = node;
    for (const ch of face(grid[i])) { n = n && n[ch]; }
    if (!n) return;
    if (n.$ && n.$.length >= 3) out.add(n.$);
    used.add(i);
    for (let j = 0; j < N * N; j++) if (!used.has(j) && near(i, j)) go(j, n, used);
    used.delete(i);
  }
  for (let i = 0; i < N * N; i++) go(i, T, new Set());
  return [...out].sort((a, b) => b.length - a.length || a.localeCompare(b));
}

function roll() {
  for (let t = 0; t < 30; t++) {
    grid = shuffled(DICE).map((d) => d[Math.floor(Math.random() * 6)]);
    all = solve();
    if (all.length >= 40) return;
  }
}

const wordOf = (p) => p.map((i) => face(grid[i])).join('');
function render() {
  cells.forEach((c, i) => {
    c.textContent = face(grid[i]);
    c.setAttribute('aria-label', face(grid[i]).toUpperCase() + ', row ' + (Math.floor(i / N) + 1) + ', column ' + (i % N + 1));
    c.setAttribute('aria-pressed', String(path.includes(i)));
    c.classList.toggle('on', path.includes(i));
    c.classList.toggle('last', path[path.length - 1] === i);
    c.disabled = over;
  });
  $('wgd-word').textContent = wordOf(path);
  const s = found.reduce((a, w) => a + POINTS(w.length), 0);
  $('score').textContent = String(s);
  $('count').textContent = found.length + ' / ' + all.length;
  const list = $('wgd-found');
  list.textContent = '';
  found.slice().reverse().forEach((w) => { const li = document.createElement('li'); li.textContent = w; li.dataset.p = '+' + POINTS(w.length); list.appendChild(li); });
}

function tryAdd(i) {
  if (over) return;
  typedU = false;
  if (!started) start();
  const last = path[path.length - 1];
  if (path.includes(i)) {
    // tapping the previous square steps back
    if (path.length > 1 && path[path.length - 2] === i) { path.pop(); play('flip'); render(); }
    return;
  }
  if (path.length && !near(last, i)) return;
  path.push(i);
  play('select');
  render();
}
function submit() {
  const w = wordOf(path);
  path = [];
  if (w.length < 3) { render(); return; }
  if (found.includes(w)) { setStatus('Already found ' + w.toUpperCase(), 'neutral'); play('error'); }
  else if (all.includes(w)) { found.push(w); setStatus(w.toUpperCase() + ' +' + POINTS(w.length)); play(w.length >= 6 ? 'king' : 'found'); save(); }
  else { setStatus(w.toUpperCase() + ' isn’t in our word list', 'neutral'); play('error'); }
  render();
}
// The game in progress is kept, so a reload carries on with the same grid, words and time left.
function save() { store.set(SAVE, over || !started ? null : { grid, found, remain }); }

function start(resumed) {
  started = true;
  if (!resumed) { rec.played(); track('game_start', { game: 'word-grid' }); remain = SECONDS * 1000; }
  // The clock counts the time the page is in view: it stops while the tab is hidden or the phone locked.
  let last = Date.now();
  clearInterval(tick);
  tick = setInterval(() => {
    const now = Date.now();
    if (!document.hidden) remain -= now - last;
    last = now;
    left = Math.max(0, Math.ceil(remain / 1000));
    $('time').textContent = fmt(left * 1000);
    $('time').classList.toggle('low', left <= 15);
    if (left <= 0) finish();
    else if (now % 2000 < 250) save();   // about every 2 seconds
  }, 250);
  save();
}

function finish() {
  clearInterval(tick);
  over = true; path = [];
  store.set(SAVE, null);
  const s = found.reduce((a, w) => a + POINTS(w.length), 0);
  const record = rec.score(s, 'grid');
  render();
  setStatus('Time’s up! ' + s + ' points');
  // show what was missed
  const missed = all.filter((w) => !found.includes(w));
  $('wgd-missed').hidden = false;
  $('wgd-missed-list').textContent = missed.slice(0, 40).join(', ') + (missed.length > 40 ? ' and ' + (missed.length - 40) + ' more' : '');
  $('result-img').src = MASCOT[found.length >= all.length * 0.25 ? 'win' : 'draw'];
  $('result-text').textContent = s + ' points, ' + found.length + (found.length === 1 ? ' word' : ' words');
  $('result-sub').textContent = 'You found ' + found.length + ' of ' + all.length + ' possible words.' + (record ? ' A new best score!' : '') + ' The longest was ' + all[0].toUpperCase() + '.';
  $('result').hidden = false;
  play('win', 0.1);
  track('game_end', { game: 'word-grid', score: s, words: found.length });
}

function paintRecord(stats, best) {
  $('record').textContent = (stats.played || 0) + ((stats.played || 0) === 1 ? ' game' : ' games') + ' played' + (best.grid ? ' · best score ' + best.grid : '');
}

function newGame(fresh) {
  clearInterval(tick);
  const g = fresh ? null : store.get(SAVE, null);
  found = []; path = []; over = false; started = false; left = SECONDS; typedU = false;
  if (g && Array.isArray(g.grid) && g.grid.length === N * N && g.remain > 0) {
    grid = g.grid; all = solve(); found = (g.found || []).filter((w) => all.includes(w)); remain = g.remain;
    left = Math.ceil(remain / 1000);
  } else { store.set(SAVE, null); roll(); }
  $('time').textContent = fmt(left * 1000);
  $('time').classList.toggle('low', left <= 15);
  $('result').hidden = true;
  $('wgd-missed').hidden = true;
  setStatus(g && grid === g.grid ? 'Welcome back: the clock is running' : 'Find words of 3 or more letters', 'neutral');
  render();
  if (g && grid === g.grid) start(true);
}

// Typed letters: find squares that spell the whole word so far (any route), not just the first match for
// each key, so a word isn't lost because an early letter took the wrong square. QU is one square.
function pathFor(text) {
  let best = null;
  const go = (i, pos, p) => {
    const f = face(grid[i]);
    if (text.startsWith(f, pos)) pos += f.length;
    else if (f === 'qu' && pos === text.length - 1 && text[pos] === 'q') pos += 1;   // just "q" typed so far
    else return false;
    p.push(i);
    if (pos === text.length) { best = p.slice(); return true; }
    for (let j = 0; j < N * N; j++) if (!p.includes(j) && near(i, j) && go(j, pos, p)) return true;
    p.pop();
    return false;
  };
  // keep the squares already chosen where possible
  if (path.length && go(path[0], 0, [])) return best;
  for (let i = 0; i < N * N; i++) if (go(i, 0, [])) return best;
  return null;
}
let typedU = false;   // a "u" typed after "q" is already on the QU square

// ---------- Input: drag through letters, or tap them ----------
let dragging = false, moved = false;
const grid4 = $('wgd-grid');
grid4.addEventListener('pointerdown', (e) => {
  const c = e.target.closest('.wgd-cell');
  if (!c || over) return;
  e.preventDefault();
  dragging = true; moved = false;
  const i = cells.indexOf(c);
  // a square that doesn't touch the word is ignored (Clear or Escape start again), so one slip doesn't wipe it
  if (!path.length || near(path[path.length - 1], i) || path.includes(i)) tryAdd(i);
  try { grid4.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});
grid4.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const c = el && el.closest && el.closest('.wgd-cell');
  if (!c) return;
  // only count it when the finger is near the middle of a square, so diagonals are easy
  const r = c.getBoundingClientRect();
  if (Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) > r.width * 0.36) return;
  const i = cells.indexOf(c);
  if (path[path.length - 1] !== i) { moved = true; tryAdd(i); }
});
const up = () => { if (!dragging) return; dragging = false; if (moved && path.length >= 3) submit(); };
document.addEventListener('pointerup', up);
document.addEventListener('pointercancel', up);
// Space or Enter on a square reached with Tab chooses it (a keyboard click has detail 0)
cells.forEach((c, i) => c.addEventListener('click', (e) => { if (e.detail === 0) tryAdd(i); }));
$('wgd-enter').addEventListener('click', submit);
$('wgd-clear').addEventListener('click', () => { path = []; play('flip'); render(); });
document.addEventListener('keydown', (e) => {
  if (over || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea')) return;
  // Enter on a link, button or square reached with Tab does its own thing
  if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('a, button') && !focusByPointer()) return;
  if (e.key === 'Enter') { e.preventDefault(); submit(); return; }
  if (e.key === 'Backspace') { e.preventDefault(); path.pop(); render(); return; }
  if (e.key === 'Escape') { path = []; render(); return; }
  const k = e.key.toLowerCase();
  if (!/^[a-z]$/.test(k)) return;
  e.preventDefault();
  if (k === 'u' && typedU) { typedU = false; return; }
  const text = wordOf(path) + k;
  const p = pathFor(text);
  if (!p) { play('error'); setStatus('No path spells ' + text.toUpperCase(), 'neutral'); return; }
  if (!started) start();
  typedU = k === 'q';
  path = p;
  play('select');
  render();
});
// Quitting a game part-way counts its score so far, so New game asks first while the clock runs.
gameInProgress(() => started && !over, { note: 'Your score so far will be kept.', onAbandon: () => { rec.score(found.reduce((a, w) => a + POINTS(w.length), 0), 'grid'); store.set(SAVE, null); } });
$('new-game').addEventListener('click', async () => { if (!(await confirmNewGame())) return; play('shuffle'); newGame(true); });
$('again').addEventListener('click', () => { play('shuffle'); newGame(true); });
newGame();
