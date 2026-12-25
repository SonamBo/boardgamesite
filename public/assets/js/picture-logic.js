// Picture Logic (nonograms): use the number clues to fill in the hidden picture.
import * as E from './picture-logic-engine.js';
import { PICTURES } from './picture-logic-pictures.js';
import { store } from './site.js';
import { setStatus, levelSwitch, gameInProgress, confirmNewGame } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { clock, fmt, soloRecord, miniStats, oneTabStop } from './solo.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-pic-game';
const LEVEL_NAME = { easy: '5×5', medium: '10×10', hard: '15×15' };
const gridEl = $('pic-grid');
const timer = clock($('time'));
const rec = soloRecord('bgs-pic-stats', { onPaint: paintRecord });

// 'pictures': our own drawings; 'random': an endless supply of patterns
const KIND = 'bgs-pic-kind', FOUND = 'bgs-pic-found';
let kind = store.get(KIND, 'pictures') === 'random' ? 'random' : 'pictures';
let P, state, history, started, done, level, hints = 0, focusAt = 0, tool = 'fill';
let cellEls = [], rowClueEls = [], colClueEls = [];

function build() {
  const n = P.n;
  gridEl.textContent = '';
  gridEl.style.setProperty('--n', n);
  gridEl.classList.toggle('big', n >= 15);
  const corner = document.createElement('div');
  corner.className = 'pic-corner';
  gridEl.appendChild(corner);
  colClueEls = P.colClues.map((cl, c) => {
    const d = document.createElement('div');
    d.className = 'pic-clue col' + (c % 5 === 4 && c < n - 1 ? ' edge' : '');
    d.innerHTML = cl.map((v) => '<span>' + v + '</span>').join('');
    d.setAttribute('aria-label', 'Column ' + (c + 1) + ': ' + cl.join(', '));
    gridEl.appendChild(d);
    return d;
  });
  cellEls = []; rowClueEls = [];
  for (let r = 0; r < n; r++) {
    const d = document.createElement('div');
    d.className = 'pic-clue row' + (r % 5 === 4 && r < n - 1 ? ' edge' : '');
    d.innerHTML = P.rowClues[r].map((v) => '<span>' + v + '</span>').join('');
    d.setAttribute('aria-label', 'Row ' + (r + 1) + ': ' + P.rowClues[r].join(', '));
    gridEl.appendChild(d);
    rowClueEls.push(d);
    for (let c = 0; c < n; c++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pic-cell' + (c % 5 === 4 && c < n - 1 ? ' er' : '') + (r % 5 === 4 && r < n - 1 ? ' eb' : '');
      b.dataset.r = String(r); b.dataset.c = String(c);
      gridEl.appendChild(b);
      cellEls.push(b);
    }
  }
}

const at = (r, c) => state[r * P.n + c];
function render() {
  const n = P.n;
  cellEls.forEach((b, i) => {
    const v = state[i];
    b.classList.toggle('on', v === 1);
    b.classList.toggle('x', v === 2);
    b.setAttribute('aria-label', 'Row ' + (Math.floor(i / n) + 1) + ', column ' + (i % n + 1) + ': ' + (v === 1 ? 'filled' : v === 2 ? 'crossed out' : 'blank'));
    b.disabled = done;
  });
  for (let r = 0; r < n; r++) {
    const line = Array.from({ length: n }, (_, c) => (at(r, c) === 1 ? 1 : 0));
    rowClueEls[r].classList.toggle('ok', E.clues(line).join() === P.rowClues[r].join());
  }
  for (let c = 0; c < n; c++) {
    const line = Array.from({ length: n }, (_, r) => (at(r, c) === 1 ? 1 : 0));
    colClueEls[c].classList.toggle('ok', E.clues(line).join() === P.colClues[c].join());
  }
  $('undo').disabled = !history.length || done;
  $('hint').disabled = done; $('check').disabled = done;
  oneTabStop(cellEls, focusAt);
  gridEl.classList.toggle('done', done);
}

function isSolved() {
  return rowClueEls.every((el) => el.classList.contains('ok')) && colClueEls.every((el) => el.classList.contains('ok'));
}

// ---------- Painting: press on a square, drag across a line to paint the same way ----------
let stroke = null;
// the clues of the row and column you're on stand out
function lineUp(i) {
  const n = P.n;
  rowClueEls.forEach((el, r) => el.classList.toggle('at', i >= 0 && r === Math.floor(i / n)));
  colClueEls.forEach((el, c) => el.classList.toggle('at', i >= 0 && c === i % n));
}
gridEl.addEventListener('pointerover', (e) => { const b = e.target.closest('.pic-cell'); if (b && !stroke) lineUp(cellEls.indexOf(b)); });
gridEl.addEventListener('pointerleave', () => { if (!stroke) lineUp(-1); });
gridEl.addEventListener('focusin', (e) => { const b = e.target.closest('.pic-cell'); if (b) { focusAt = cellEls.indexOf(b); lineUp(focusAt); } });
const unmark = () => cellEls.forEach((b) => b.classList.remove('wrong', 'hinted'));
gridEl.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('.pic-cell');
  if (!b || done || e.button > 0 && e.button !== 2) return;
  e.preventDefault();
  unmark();
  const i = cellEls.indexOf(b);
  focusAt = i; lineUp(i);
  const want = e.button === 2 || tool === 'cross' ? 2 : 1;
  const value = state[i] === want ? 0 : want; // tapping the same mark again clears it
  stroke = { value, start: i, axis: null, changed: [], before: state.slice() };
  paint(i);
  try { gridEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});
gridEl.addEventListener('pointermove', (e) => {
  if (!stroke) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const b = el && el.closest && el.closest('.pic-cell');
  if (!b) return;
  let i = cellEls.indexOf(b);
  const n = P.n, r0 = Math.floor(stroke.start / n), c0 = stroke.start % n;
  let r = Math.floor(i / n), c = i % n;
  if (!stroke.axis && (r !== r0 || c !== c0)) stroke.axis = r === r0 ? 'row' : c === c0 ? 'col' : Math.abs(r - r0) < Math.abs(c - c0) ? 'row' : 'col';
  if (stroke.axis === 'row') r = r0; else if (stroke.axis === 'col') c = c0;
  // fill every square between the start and here
  const a = stroke.axis === 'row' ? Math.min(c, c0) : Math.min(r, r0), z = stroke.axis === 'row' ? Math.max(c, c0) : Math.max(r, r0);
  for (let k = a; k <= z; k++) paint(stroke.axis === 'row' ? r0 * n + k : k * n + c0);
});
function startClock() {
  if (started) return;
  started = true;
  timer.start(0);
  rec.played();
  track('game_start', { game: 'picture-logic', level, kind });
}
function endStroke() {
  if (!stroke) return;
  const s = stroke;
  stroke = null;
  if (!s.changed.length) return;
  history.push(s.before);
  startClock();
  render();
  if (isSolved()) win(); else save();
}
gridEl.addEventListener('pointerup', endStroke);
gridEl.addEventListener('pointercancel', endStroke);
gridEl.addEventListener('contextmenu', (e) => e.preventDefault());
function paint(i) {
  if (state[i] === stroke.value) return;
  // a drag that's filling doesn't wipe out crosses, and the reverse
  if (stroke.changed.length && state[i] !== 0 && stroke.value !== 0) return;
  state[i] = stroke.value;
  stroke.changed.push(i);
  play(stroke.value === 1 ? 'select' : 'flip');
  lineUp(i);
  cellEls[i].classList.toggle('on', state[i] === 1);
  cellEls[i].classList.toggle('x', state[i] === 2);
}
// Keyboard: arrow keys between squares, Enter or Space fills, X crosses out.
gridEl.addEventListener('keydown', (e) => {
  const b = e.target.closest('.pic-cell');
  if (!b || done) return;
  const i = cellEls.indexOf(b), n = P.n;
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'x' || e.key === 'X') {
    e.preventDefault();
    const want = e.key === 'x' || e.key === 'X' || tool === 'cross' ? 2 : 1;
    unmark();
    history.push(state.slice());
    state[i] = state[i] === want ? 0 : want;
    startClock();
    play('select');
    render();
    if (isSolved()) win(); else save();
    return;
  }
  const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -n, ArrowDown: n }[e.key];
  if (d) { e.preventDefault(); const j = i + d; if (j >= 0 && j < n * n && !(Math.abs(d) === 1 && Math.floor(j / n) !== Math.floor(i / n))) { focusAt = j; oneTabStop(cellEls, j); cellEls[j].focus(); } }
});

// ---------- Check and Hint ----------
const wrongOnes = () => state.flatMap((v, i) => (v && (v === 1) !== !!P.pic[Math.floor(i / P.n)][i % P.n] ? [i] : []));
function check() {
  if (done) return;
  unmark();
  if (!state.some(Boolean)) { setStatus('Nothing to check yet', 'neutral'); return; }
  hints++;
  const bad = wrongOnes();
  bad.forEach((i) => cellEls[i].classList.add('wrong'));
  setStatus(bad.length ? (bad.length === 1 ? '1 square is wrong: it’s marked in red' : bad.length + ' squares are wrong: they’re marked in red') : 'No mistakes so far', bad.length ? 'cpu' : 'neutral');
  save();
}
function hint() {
  if (done) return;
  unmark();
  const bad = wrongOnes();
  let i, v, say;
  if (bad.length) {
    i = bad[0]; v = 0;
    say = 'Hint: the marked square was wrong, so it’s blank again.';
  } else {
    const s = E.certain(P, state);
    if (!s) return;
    i = s.i; v = s.v ? 1 : 2;
    say = 'Hint: the clue for ' + s.line + ' ' + s.n + ' proves the marked square is ' + (s.v ? 'filled' : 'empty') + '.';
  }
  startClock();
  hints++;
  history.push(state.slice());
  state[i] = v;
  focusAt = i;
  play('king');
  render();
  cellEls[i].classList.add('hinted'); lineUp(i);
  setStatus(say, 'neutral');
  if (isSolved()) win(); else save();
}

// "It's an owl!" / "They're musical notes!"
const an = (name) => (/^(musical notes)$/.test(name) ? 'They’re ' + name : 'It’s ' + (/^([aeiou]|hour)/.test(name) ? 'an ' : 'a ') + name) + '!';

function win() {
  done = true;
  timer.stop();
  const t = timer.elapsed();
  const record = rec.won(level, hints ? null : t);   // a best time is one without help
  // clear the crosses to show the finished picture
  state = state.map((v) => (v === 1 ? 1 : 0));
  render();
  store.set(SAVE, null);
  lineUp(-1);
  let count = '';
  if (P.name) {
    const found = store.get(FOUND, {}), mine = new Set(found[level] || []);
    mine.add(P.name);
    found[level] = [...mine]; store.set(FOUND, found);
    count = ' Pictures found at this size: ' + mine.size + ' of ' + PICTURES[level].length + '.';
  }
  const title = P.name ? an(P.name) : 'Pattern complete!';
  setStatus(title);
  $('result-text').textContent = title;
  $('result-sub').textContent = LEVEL_NAME[level] + ' in ' + fmt(t) + '.' + (record ? ' A new best time!' : '') + count + (hints ? ' Best times are for puzzles solved without help.' : '');
  $('result').hidden = false;
  play('win', 0.1);
  track('game_end', { game: 'picture-logic', result: 'win', level, seconds: Math.round(t / 1000) });
}

function paintRecord(stats, best) {
  const parts = [(stats.won || 0) + ((stats.won || 0) === 1 ? ' picture' : ' pictures') + ' solved'];
  ['easy', 'medium', 'hard'].forEach((l) => { if (best[l]) parts.push(LEVEL_NAME[l] + ' best ' + fmt(best[l])); });
  $('record').textContent = parts.join(' · ');
}

function newGame() {
  if (kind === 'random') P = E.generate(Math.random, level);
  else {
    // a drawing you haven't finished yet; once you've found them all, any of them (but not the same one twice running)
    const all = PICTURES[level], found = (store.get(FOUND, {})[level]) || [], last = P && P.name;
    const fresh = all.filter(([name]) => !found.includes(name) && name !== last);
    const from = fresh.length ? fresh : all.filter(([name]) => name !== last);
    const [name, rows] = from[Math.floor(Math.random() * from.length)];
    P = E.fromDrawing(rows, name);
  }
  state = new Array(P.n * P.n).fill(0);
  history = []; started = false; done = false; hints = 0;
  focusAt = 0;
  timer.reset();
  $('result').hidden = true;
  store.set(SAVE, null);
  build();
  setStatus(kind === 'random' ? 'Fill in the pattern' : 'Fill in the hidden picture', 'neutral');
  render();
}
function save() { if (started && !done) store.set(SAVE, { level, P, state, hints, history: history.slice(-60).map((h) => h.join('')), elapsed: timer.elapsed() }); }
function resume() {
  const g = store.get(SAVE, null);
  if (!g || g.level !== level || !g.P || !Array.isArray(g.state) || g.state.length !== g.P.n * g.P.n) return false;
  P = g.P; state = g.state; started = true; done = false; hints = g.hints | 0;
  history = (Array.isArray(g.history) ? g.history : []).filter((h) => typeof h === 'string' && h.length === state.length).map((h) => [...h].map(Number));
  build();
  timer.start(Number(g.elapsed) || 0);
  setStatus('Your picture is where you left it', 'neutral');
  render();
  return true;
}
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { save(); if (timer.running) timer.stop(); }
  else if (started && !done && !timer.running) timer.start(timer.elapsed());
});

function paintTool() { document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool))); }
document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => { tool = b.dataset.tool; paintTool(); play('select'); }));
$('hint').addEventListener('click', hint);
$('check').addEventListener('click', check);
$('undo').addEventListener('click', () => { if (!history.length || done) return; unmark(); state = history.pop(); play('card'); render(); save(); });
$('clear').addEventListener('click', () => { if (done || !state.some(Boolean)) return; unmark(); history.push(state.slice()); state = state.map(() => 0); play('shuffle'); render(); save(); });
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) { play('shuffle'); newGame(); } });
$('again').addEventListener('click', () => { play('shuffle'); newGame(); });
const getLevel = levelSwitch('pic', (l) => { level = l; newGame(); }, {
  easy: '5×5: a small picture, good for learning',
  medium: '10×10: a medium picture',
  hard: '15×15: a big picture, with the most to work out'
});
level = getLevel();
paintTool();
function paintKind() { document.querySelectorAll('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind))); }
document.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', async () => {
  if (b.dataset.kind === kind || !(await confirmNewGame())) return;
  kind = b.dataset.kind;
  store.set(KIND, kind);
  paintKind();
  play('shuffle');
  newGame();
}));
paintKind();
if (!resume()) newGame();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !done);
miniStats();
