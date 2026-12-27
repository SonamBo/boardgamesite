// Tile Match (Mahjong solitaire): clear the stack by matching pairs of free tiles.
// A tile is free when nothing is on top of it and its left or right side is open.
// Deals are built backwards from an empty table, so every deal can be cleared.
import { store } from './site.js';
import { setStatus, MASCOT, gameInProgress, confirmNewGame } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { ICONS, NAMES, faceHtml, neighbours, isFree as free } from './tile-faces.js';
import { clock, fmt, soloRecord, shake, hintLine } from './solo.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-tiles-game';
const boardEl = $('tm-board');
const timer = clock($('time'));
const rec = soloRecord('bgs-tiles-stats', { onPaint: paintRecord });

// ---------- The layout: three layers, 72 tiles ----------
const SLOTS = [];
for (let y = 0; y < 5; y++) for (let x = 0; x < 8; x++) SLOTS.push({ x, y, z: 0 });
for (let y = 0.5; y < 4; y++) for (let x = 1; x < 7; x++) SLOTS.push({ x, y, z: 1 });
for (let y = 1.5; y < 3; y++) for (let x = 2; x < 6; x++) SLOTS.push({ x, y, z: 2 });
const COLS = 8, ROWS = 5;

// Who covers whom, and who sits beside whom.
const NEAR = neighbours(SLOTS);
const isFree = (i, present) => free(i, present, NEAR);


// Deal faces onto the given slots by taking pairs of free tiles away from a full table.
function dealOnto(slots, rand = Math.random) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const present = SLOTS.map((_, i) => slots.includes(i));
    const faces = new Array(SLOTS.length).fill(-1);
    // a shuffled list of face pairs, two pairs of each face
    const pairs = [];
    const nPairs = slots.length / 2;
    for (let k = 0; k < nPairs; k++) pairs.push(Math.floor(k / 2) % ICONS.length);
    for (let k = pairs.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [pairs[k], pairs[j]] = [pairs[j], pairs[k]]; }
    let ok = true;
    for (const f of pairs) {
      const free = slots.filter((i) => present[i] && isFree(i, present));
      if (free.length < 2) { ok = false; break; }
      const a = free.splice(Math.floor(rand() * free.length), 1)[0];
      const b = free[Math.floor(rand() * free.length)];
      faces[a] = f; faces[b] = f;
      present[a] = false; present[b] = false;
    }
    if (ok) return faces;
  }
  return null;
}

// Where to put the last tiles when no picture could make them clearable (two tiles left, one on the other): flat on
// the bottom layer, around the middle, where every tile can be reached from the ends of its row.
const FLAT = SLOTS.map((_, i) => i).filter((i) => SLOTS[i].z === 0).sort((a, b) => Math.hypot(SLOTS[a].x - 3.5, SLOTS[a].y - 2) - Math.hypot(SLOTS[b].x - 3.5, SLOTS[b].y - 2));

// A way to clear the table from here, as pairs in order: quick random games that take safe pairs first. Null when
// none turns up in time (most tables that can be cleared give one within a few tries).
function findLine(ms = 300) {
  const end = Date.now() + ms;
  do {
    const p = present.slice(), out = [];
    let left = p.filter(Boolean).length;
    while (left) {
      const free = new Map(), all = new Map();
      p.forEach((on, i) => {
        if (!on) return;
        all.set(faces[i], (all.get(faces[i]) || 0) + 1);
        if (isFree(i, p)) free.set(faces[i], [...(free.get(faces[i]) || []), i]);
      });
      const ready = [...free].filter(([, l]) => l.length > 1);
      if (!ready.length) break;
      // every tile left of a picture is free: taking them can't do any harm
      const [, l] = ready.find(([f, x]) => x.length === all.get(f)) || ready[Math.floor(Math.random() * ready.length)];
      const a = l.splice(Math.floor(Math.random() * l.length), 1)[0], b = l[Math.floor(Math.random() * l.length)];
      p[a] = p[b] = false; left -= 2;
      out.push([a, b]);
    }
    if (!left) return out;
  } while (Date.now() < end);
  return null;
}

// history holds pairs taken, and for each shuffle the table as it was: { faces, present }
let faces, present, history, sel, started, done, hintPair, line, hints, shuffles;
const tileEls = SLOTS.map((s, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tm-tile z' + s.z;
  b.dataset.i = String(i);
  b.style.setProperty('--x', s.x);
  b.style.setProperty('--y', s.y);
  b.style.setProperty('--z', s.z);
  b.style.zIndex = String(s.z * 100 + Math.round(s.y * 2) * 10 + Math.round(s.x));
  b.addEventListener('click', () => tap(i));
  boardEl.appendChild(b);
  return b;
});
boardEl.style.setProperty('--cols', COLS);
boardEl.style.setProperty('--rows', ROWS);

function moves() {
  const free = SLOTS.map((_, i) => i).filter((i) => isFree(i, present));
  const out = [];
  for (let a = 0; a < free.length; a++) for (let b = a + 1; b < free.length; b++) if (faces[free[a]] === faces[free[b]]) out.push([free[a], free[b]]);
  return out;
}

function render() {
  tileEls.forEach((b, i) => {
    b.hidden = !present[i];
    if (!present[i]) return;
    if (b.dataset.f !== String(faces[i])) { b.innerHTML = faceHtml(faces[i]); b.dataset.f = String(faces[i]); }
    const free = isFree(i, present);
    b.classList.toggle('free', free);
    b.classList.toggle('sel', i === sel);
    b.classList.toggle('hint', !!hintPair && hintPair.includes(i));
    b.setAttribute('aria-label', NAMES[faces[i]] + (free ? ', free' : ', blocked') + (i === sel ? ', selected' : ''));
    b.tabIndex = free ? 0 : -1;
  });
  const left = present.filter(Boolean).length;
  $('left').textContent = String(left);
  const m = done ? [] : moves();
  $('pairs').textContent = String(m.length);
  $('undo').disabled = !history.length || done;
  $('hint').disabled = done || !m.length;
  if (!done && left && !m.length) {
    setStatus('No pairs left. Undo, or shuffle the tiles', 'cpu');
    $('shuffle').classList.add('btn-gold', 'raised'); $('shuffle').classList.remove('btn-outline');
  } else { $('shuffle').classList.remove('btn-gold', 'raised'); $('shuffle').classList.add('btn-outline'); }
}

function tap(i) {
  if (done || !present[i]) return;
  if (!isFree(i, present)) { shake(tileEls[i], play); setStatus('Blocked: free tiles have an open side', 'neutral'); return; }
  // the partner of a hinted tile stays lit until the pair is taken
  if (hintPair && !hintPair.includes(i)) hintPair = null;
  if (sel == null || sel === i) { sel = sel === i ? null : i; play('select'); render(); return; }
  if (faces[sel] !== faces[i]) { sel = i; play('select'); render(); return; }
  if (!started) { started = true; timer.start(0); rec.played(); track('game_start', { game: 'tile-match' }); }
  const next = line && line[0];
  line = next && next.includes(sel) && next.includes(i) ? line.slice(1) : null;
  hintPair = null;
  history.push([sel, i]);
  present[sel] = false; present[i] = false;
  sel = null;
  play('capture');
  if (!present.some(Boolean)) return win();
  setStatus(present.filter(Boolean).length + ' tiles to go', 'neutral');
  render();
  save();
}

function win() {
  done = true;
  timer.stop();
  const t = timer.elapsed();
  const record = rec.won('all', t);
  render();
  store.set(SAVE, null);
  setStatus('Table cleared!');
  $('result-img').src = MASCOT.win;
  $('result-text').textContent = 'Table cleared!';
  $('result-sub').textContent = 'All 72 tiles in ' + fmt(t) + '.' + (record ? ' A new best time!' : '') + (shuffles ? (shuffles === 1 ? ' 1 shuffle used.' : ' ' + shuffles + ' shuffles used.') : '') + hintLine(hints);
  $('result').hidden = false;
  play('win', 0.1);
  track('game_end', { game: 'tile-match', result: 'win', seconds: Math.round(t / 1000) });
}

function shuffleTiles() {
  if (done) return;
  let slots = SLOTS.map((_, i) => i).filter((i) => present[i]);
  let f = dealOnto(slots), moved = false;
  if (!f) { slots = FLAT.slice(0, slots.length); f = dealOnto(slots); moved = true; }
  if (!f) return;
  history.push({ faces: faces.slice(), present: present.slice() });
  shuffles++;
  if (!started) { started = true; timer.start(0); rec.played(); track('game_start', { game: 'tile-match' }); }
  if (moved) present = SLOTS.map((_, i) => slots.includes(i));
  slots.forEach((i) => { faces[i] = f[i]; });
  sel = null; hintPair = null; line = null;
  play('shuffle');
  setStatus(moved ? 'Shuffled, and laid out flat' : 'Shuffled. Keep going', 'neutral');
  render();
  save();
}

function paintRecord(stats, best) {
  $('record').textContent = (stats.won || 0) + ' of ' + (stats.played || 0) + ' tables cleared' + (best.all ? ' · best time ' + fmt(best.all) : '');
}

function newGame() {
  faces = dealOnto(SLOTS.map((_, i) => i));
  present = SLOTS.map(() => true);
  history = []; sel = null; started = false; done = false; hintPair = null; line = null; hints = 0; shuffles = 0;
  timer.reset();
  $('result').hidden = true;
  store.set(SAVE, null);
  setStatus('Match pairs of free tiles', 'neutral');
  render();
}
function save() { if (started && !done) store.set(SAVE, { faces, present, elapsed: timer.elapsed(), hints, shuffles, history }); }
function resume() {
  const g = store.get(SAVE, null);
  if (!g || !Array.isArray(g.faces) || g.faces.length !== SLOTS.length || !Array.isArray(g.present) || !g.present.some(Boolean)) return false;
  faces = g.faces; present = g.present.map(Boolean); hints = g.hints | 0; shuffles = g.shuffles | 0; line = null;
  history = (Array.isArray(g.history) ? g.history : []).filter((h) => (Array.isArray(h) ? h.length === 2 : h && Array.isArray(h.faces) && h.faces.length === SLOTS.length && Array.isArray(h.present)));
  sel = null; started = true; done = false; hintPair = null;
  timer.start(Number(g.elapsed) || 0);
  setStatus('Your table is where you left it', 'neutral');
  render();
  return true;
}
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { save(); if (timer.running) timer.stop(); }
  else if (started && !done && !timer.running) timer.start(timer.elapsed());
});

$('undo').addEventListener('click', () => {
  const p = history.pop();
  if (!p || done) return;
  if (Array.isArray(p)) p.forEach((i) => { present[i] = true; });
  else { faces = p.faces; present = p.present; shuffles = Math.max(0, shuffles - 1); }
  sel = null; hintPair = null; line = null;
  setStatus(present.filter(Boolean).length + ' tiles to go', 'neutral');
  play('card');
  render(); save();
});
$('hint').addEventListener('click', () => {
  const m = moves();
  if (!m.length) return;
  // a pair that keeps the table clearable, when there is one
  line = line && line.length ? line : findLine();
  hintPair = line ? line[0] : m[Math.floor(Math.random() * m.length)];
  hints++;
  setStatus(line ? 'Take the marked pair' : 'You can take this pair, but the table may need a shuffle', 'neutral');
  sel = null;
  play('king');
  render();
});
$('shuffle').addEventListener('click', shuffleTiles);
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) { play('shuffle'); newGame(); } });
$('again').addEventListener('click', () => { play('shuffle'); newGame(); });

if (!resume()) newGame();
// a game under way (a pair taken, not finished): New game asks first
gameInProgress(() => started && !done);
