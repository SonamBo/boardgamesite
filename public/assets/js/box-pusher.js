// Box Pusher: push every box onto a target. You can push, but never pull, and only one box at a time.
import { LEVELS } from './box-levels.js';
import { parse, steps, walk, liveSquares } from './box-engine.js';
import { ask, dropQuestions } from './puzzle-solver.js';
import { store } from './site.js';
import { setStatus, askCard } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { soloRecord, hintLine } from './solo.js';

const $ = (id) => document.getElementById(id);
const PROGRESS = 'bgs-box-progress';   // { solved: { level id: fewest pushes, … } }
const SAVE = 'bgs-box-game';
const boardEl = $('box-board');

let lv, L, live, W, H, walls, goals, boxes, player, history, moves, pushes, hints, done, started, walking = 0;
const solvedLevels = () => store.get(PROGRESS, {}).solved || {};
const rec = soloRecord('bgs-box-stats', { onPaint: paintRecord });

function load(k) {
  stopWalking(); dropQuestions();
  lv = Math.max(0, Math.min(LEVELS.length - 1, k));
  L = parse(LEVELS[lv].map);
  ({ W, H, walls, goals, player } = L);
  boxes = L.boxes.slice();      // boxes[k] is always the same box, so its picture moves only when it does
  live = liveSquares(L);
  history = []; moves = 0; pushes = 0; hints = 0; done = false; started = false;
  build();
  $('result').hidden = true;
  setStatus('Level ' + (lv + 1) + ': push every box onto a target', 'neutral');
  render();
  paintLevels();
}

let boxEls = [], playerEl;
const place = (el, i) => { el.style.setProperty('--x', i % W); el.style.setProperty('--y', Math.floor(i / W)); };
function build() {
  boardEl.textContent = '';
  // keep tall levels on screen
  boardEl.parentElement.style.maxWidth = Math.round(Math.min(560, 470 * W / H)) + 'px';
  document.querySelector('[data-max-root]').style.setProperty('--board-ratio', String(W / H * 0.88));
  boardEl.style.setProperty('--w', W);
  boardEl.style.setProperty('--h', H);
  // floor squares are the ones the player can reach without walls
  const inside = new Set(), stack = [player];
  while (stack.length) {
    const i = stack.pop();
    if (inside.has(i) || walls.has(i) || i < 0 || i >= W * H) continue;
    inside.add(i);
    stack.push(i - W, i + W);
    if (i % W > 0) stack.push(i - 1);
    if (i % W < W - 1) stack.push(i + 1);
  }
  const add = (cls, i) => {
    const d = document.createElement('i');
    d.className = cls;
    place(d, i);
    boardEl.appendChild(d);
    return d;
  };
  for (let i = 0; i < W * H; i++) add('bx-cell' + (walls.has(i) ? ' wall' : inside.has(i) ? ' floor' : '') + (goals.has(i) ? ' goal' : ''), i);
  boxEls = boxes.map((i) => add('bx-box', i));
  playerEl = add('bx-player', player);
}

function render() {
  boxes.forEach((i, k) => { place(boxEls[k], i); boxEls[k].classList.toggle('home', goals.has(i)); });
  place(playerEl, player);
  $('moves').textContent = String(moves);
  $('pushes').textContent = String(pushes);
  $('level').textContent = (lv + 1) + ' / ' + LEVELS.length;
  $('undo').disabled = !history.length || done;
  $('hint').disabled = done;
  $('prev').disabled = lv === 0;
  $('next').disabled = lv >= LEVELS.length - 1 || lv + 1 > highestOpen();
  const left = boxes.filter((i) => !goals.has(i)).length;
  boardEl.setAttribute('aria-label', 'Level ' + (lv + 1) + '. ' + left + (left === 1 ? ' box' : ' boxes') + ' still off target.');
}

// You can play any level up to one past the furthest you've solved.
function highestOpen() {
  const solved = solvedLevels();
  let k = 0;
  LEVELS.forEach((l, i) => { if (solved[l.id]) k = i + 1; });
  return Math.min(LEVELS.length - 1, k);
}

const snapshot = () => ({ player, boxes: boxes.slice(), moves, pushes });
function remember() { history.push(snapshot()); if (history.length > 500) history.shift(); }

// One step. joined: part of a longer walk, which Undo takes back in one go.
function step(dir, joined = false) {
  if (done) return false;
  const d = steps(W)[dir], to = player + d, k = boxes.indexOf(to);
  if (walls.has(to) || k >= 0 && (walls.has(to + d) || boxes.includes(to + d))) { play('error'); return false; }
  if (!joined) remember();
  let stuck = false;
  if (k >= 0) {
    boxes[k] = to + d;
    pushes++;
    clearHint();
    stuck = !live.has(to + d);
    play(goals.has(to + d) ? 'found' : 'place');
  } else play('select');
  player = to;
  moves++;
  if (!started) { started = true; rec.played(); track('game_start', { game: 'box-pusher', level: lv + 1 }); }
  render();
  if (boxes.every((i) => goals.has(i))) { win(); return false; }
  if (k >= 0) setStatus(stuck ? 'That box is stuck there. Undo to free it' : 'Level ' + (lv + 1), 'neutral');
  save();
  return true;
}

// Tap a square: walk there the short way, or push the box beside you.
function stopWalking() { clearTimeout(walking); walking = 0; }
function goTo(i) {
  if (done || i === player || walls.has(i)) return;
  const beside = Object.entries(steps(W)).find(([, d]) => player + d === i);
  if (beside) return step(beside[0]);
  if (boxes.includes(i)) { setStatus('Stand beside a box to push it', 'neutral'); play('error'); return; }
  const path = walk(L, boxes, player, i);
  if (!path) { setStatus('You can’t get there yet: something is in the way', 'neutral'); play('error'); return; }
  let first = true;
  (function next() {
    walking = 0;
    if (!step(path.shift(), !first)) return;
    first = false;
    if (path.length) walking = setTimeout(next, 55);
  })();
}

// ---------- Hint ----------
let hinted = null;
function clearHint() { if (hinted) { delete hinted.dataset.push; hinted = null; } }
async function hint() {
  if (done) return;
  stopWalking(); clearHint();
  const now = JSON.stringify([lv, player, boxes]);
  setStatus('Looking for the best push…', 'neutral');
  dropQuestions();
  const way = await ask('box', { map: LEVELS[lv].map, boxes, player });
  if (now !== JSON.stringify([lv, player, boxes]) || done) return;
  if (!way) { setStatus(way === null ? 'It can’t be solved from here. Undo a few pushes' : 'No hint for this position', 'neutral'); play('error'); return; }
  hints++;
  hinted = boxEls[boxes.indexOf(way[0].box)];
  hinted.dataset.push = way[0].dir;
  setStatus('Push the marked box ' + way[0].dir + (way.length > 1 ? ': ' + way.length + ' pushes to go' : ''), 'neutral');
  play('king');
  save();
}

function win() {
  done = true;
  const p = store.get(PROGRESS, {}), id = LEVELS[lv].id;
  p.solved = p.solved || {};
  const first = !p.solved[id];
  if (first || pushes < p.solved[id]) p.solved[id] = pushes;
  store.set(PROGRESS, p);
  if (first) rec.won(); else rec.lost();
  store.set(SAVE, null);
  render();
  const par = LEVELS[lv].pushes;
  setStatus('Level ' + (lv + 1) + ' solved!');
  $('result-text').textContent = 'Level ' + (lv + 1) + ' solved!';
  $('result-sub').textContent = moves + ' moves, ' + pushes + ' pushes' + (pushes <= par ? '. The fewest pushes possible!' : ' (fewest possible: ' + par + ').') + hintLine(hints);
  $('again').textContent = lv < LEVELS.length - 1 ? 'Next level' : 'Play again';
  $('result').hidden = false;
  play('win', 0.1);
  track('game_end', { game: 'box-pusher', result: 'win', level: lv + 1, moves, pushes, hints });
}

function paintRecord() {
  const solved = solvedLevels();
  $('record').textContent = LEVELS.filter((l) => solved[l.id]).length + ' of ' + LEVELS.length + ' levels solved';
  if (L) { render(); paintLevels(); }   // records from the player's account have arrived
}

// ---------- The list of levels ----------
function paintLevels() {
  const solved = solvedLevels(), open = highestOpen();
  $('level-list').innerHTML = LEVELS.map((l, k) => {
    const best = solved[l.id], shut = k > open;
    return '<button type="button" data-k="' + k + '"' + (shut ? ' disabled' : '') + (k === lv ? ' aria-current="true"' : '') +
      ' class="' + (best ? (best <= l.pushes ? 'best' : 'done') : '') + '" aria-label="Level ' + (k + 1) + (best ? ', solved in ' + best + ' pushes' + (best <= l.pushes ? ', the fewest possible' : ', fewest possible ' + l.pushes) : shut ? ', locked' : ', not solved yet') + '">' +
      '<b>' + (k + 1) + '</b><small>' + (best ? best + (best <= l.pushes ? ' ★' : '') : shut ? '' : '–') + '</small></button>';
  }).join('');
}
async function changeLevel(k) {
  stopWalking();
  if (k === lv && !done) return;
  if (started && !done && !(await askCard({ title: 'Change level?', text: 'Your moves in this level will be lost.', yes: 'Change level', no: 'Cancel', focusNo: true }))) return;
  store.set(SAVE, null);
  load(k);
}
$('level-list').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) changeLevel(Number(b.dataset.k)); });

function save() { if (started && !done) store.set(SAVE, { id: LEVELS[lv].id, ...snapshot(), hints, history: history.slice(-200) }); }
function resume() {
  const g = store.get(SAVE, null);
  if (!g || !Array.isArray(g.boxes)) return false;
  const k = LEVELS.findIndex((l) => l.id === (g.id || String(g.lv + 1)));   // older saves held the level's number
  if (k < 0) return false;
  load(k);
  const fits = (s) => s && Array.isArray(s.boxes) && s.boxes.length === L.boxes.length && ![s.player, ...s.boxes].some((i) => !Number.isInteger(i) || i < 0 || i >= W * H || walls.has(i));
  if (!fits(g)) return false;
  boxes = g.boxes; player = g.player; moves = g.moves | 0; pushes = g.pushes | 0; hints = g.hints | 0; started = true;
  history = (Array.isArray(g.history) ? g.history : []).filter(fits);
  setStatus('Level ' + (lv + 1) + ' is where you left it', 'neutral');
  render();
  return true;
}
window.addEventListener('pagehide', save);

// ---------- Input: arrow keys, swipes, taps, on-screen arrows ----------
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' };
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea') || document.querySelector('.resume-card')) return;
  if (KEYS[e.key]) { e.preventDefault(); stopWalking(); step(KEYS[e.key]); }
  else if (e.key === 'z' || e.key === 'u' || e.key === 'Backspace') { e.preventDefault(); undo(); }
  else if (e.key === 'r') restart();
  else if (e.key === 'h') hint();
});
let touch = null;
boardEl.addEventListener('pointerdown', (e) => { touch = { x: e.clientX, y: e.clientY }; });
boardEl.addEventListener('pointerup', (e) => {
  if (!touch) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  touch = null;
  stopWalking();
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) {
    const rect = boardEl.getBoundingClientRect();
    const cx = Math.floor((e.clientX - rect.left) / rect.width * W), cy = Math.floor((e.clientY - rect.top) / rect.height * H);
    if (cx >= 0 && cy >= 0 && cx < W && cy < H) goTo(cy * W + cx);
    return;
  }
  step(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
});
document.querySelectorAll('[data-dir]').forEach((b) => b.addEventListener('click', () => { stopWalking(); step(b.dataset.dir); }));
function undo() {
  stopWalking();
  if (!history.length || done) return;
  ({ player, boxes, moves, pushes } = history.pop());
  boxes = boxes.slice();
  clearHint();
  play('card');
  setStatus('Level ' + (lv + 1), 'neutral');
  render(); save();
}
// Back to the start of the level. Undo brings the position back.
function restart() {
  stopWalking();
  if (done) return load(lv);
  if (!moves) return;
  remember();
  boxes = L.boxes.slice(); player = L.player; moves = 0; pushes = 0;
  clearHint();
  play('shuffle');
  setStatus('Back to the start. Undo brings your moves back', 'neutral');
  render(); save();
}
$('undo').addEventListener('click', undo);
$('hint').addEventListener('click', hint);
$('restart').addEventListener('click', restart);
$('new-game').addEventListener('click', restart);
$('prev').addEventListener('click', () => changeLevel(lv - 1));
$('next').addEventListener('click', () => changeLevel(lv + 1));
$('again').addEventListener('click', () => load(lv < LEVELS.length - 1 ? lv + 1 : lv));

if (!resume()) load(highestOpen());
