// Peg Solitaire (English board, 33 holes): jump pegs over each other until one is left.
import { store } from './site.js';
import { setStatus, MASCOT, gameInProgress, confirmNewGame } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { clock, fmt, soloRecord, shake, hintLine } from './solo.js';
import { ON, CENTRE } from './peg-engine.js';
import { ask, dropQuestions } from './puzzle-solver.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-peg-game';
const FEWEST = 'bgs-peg-fewest';
const boardEl = $('peg-board');
const timer = clock($('time'));
const rec = soloRecord('bgs-peg-stats', { onPaint: paintRecord });

let pegs, sel, history, started, done, won, hints, tip = null;   // tip: the jump a hint is showing

const holes = [];
for (let i = 0; i < 49; i++) {
  const r = Math.floor(i / 7), c = i % 7;
  const b = document.createElement(ON(r, c) ? 'button' : 'span');
  if (ON(r, c)) {
    b.type = 'button';
    b.className = 'peg-hole';
    b.innerHTML = '<i></i>';
    b.addEventListener('click', () => tap(i));
  } else b.className = 'peg-off';
  boardEl.appendChild(b);
  holes.push(b);
}

// Jumps from one hole: over a neighbour into the empty hole beyond.
function jumpsFrom(i, p = pegs) {
  if (!p[i]) return [];
  const r = Math.floor(i / 7), c = i % 7, out = [];
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const r1 = r + dr, c1 = c + dc, r2 = r + 2 * dr, c2 = c + 2 * dc;
    if (ON(r2, c2) && p[r1 * 7 + c1] && !p[r2 * 7 + c2]) out.push({ over: r1 * 7 + c1, to: r2 * 7 + c2 });
  }
  return out;
}
const anyMove = () => pegs.some((v, i) => v && jumpsFrom(i).length);
const count = () => pegs.filter(Boolean).length;

function render() {
  const targets = tip && sel === tip.from ? [tip.to] : sel != null ? jumpsFrom(sel).map((j) => j.to) : [];
  holes.forEach((b, i) => {
    if (!b.classList.contains('peg-hole')) return;
    b.classList.toggle('on', !!pegs[i]);
    b.classList.toggle('sel', i === sel);
    b.classList.toggle('target', targets.includes(i));
    b.classList.toggle('can', !!pegs[i] && (won || !done && jumpsFrom(i).length > 0));   // the winning peg ends up white
    const r = Math.floor(i / 7) + 1, c = i % 7 + 1;
    b.setAttribute('aria-label', 'Row ' + r + ', column ' + c + ': ' + (pegs[i] ? 'peg' : 'empty') + (targets.includes(i) ? ', jump here' : '') + (i === sel ? ', selected' : ''));
    b.disabled = done;
  });
  $('left').textContent = String(count());
  $('undo').disabled = !history.length || won;
  $('hint').disabled = done;
}

function tap(i) {
  if (done) return;
  if (pegs[i]) {
    if (!jumpsFrom(i).length) { shake(holes[i], play); setStatus('That peg has no jump', 'neutral'); return; }
    sel = sel === i ? null : i; tip = null;
    play('select');
    render();
    return;
  }
  if (sel == null) return;
  const j = jumpsFrom(sel).find((m) => m.to === i);
  if (!j) { sel = null; render(); return; }
  history.push(pegs.slice()); tip = null;
  pegs[sel] = false; pegs[j.over] = false; pegs[i] = true;
  if (!started) { started = true; timer.start(0); rec.played(); track('game_start', { game: 'peg-solitaire' }); }
  // keep jumping with the same peg if it can
  sel = jumpsFrom(i).length ? i : null;
  play('capture');
  render();
  if (!anyMove()) finish();
  else { setStatus(count() + ' pegs left', 'neutral'); save(); checkHope(); }
}

// Once the solver proves one peg is out of reach, say so (Undo can still put it right).
async function checkHope() {
  dropQuestions();
  if (count() > 26) return;
  const now = pegs;
  const was = JSON.stringify(now);
  if (await ask('peg', { pegs: now }) === null && !done && was === JSON.stringify(pegs)) setStatus(count() + ' pegs left. One peg is out of reach now', 'neutral');
}

async function hint() {
  if (done) return;
  const was = JSON.stringify(pegs), same = () => !done && was === JSON.stringify(pegs);
  dropQuestions();
  setStatus('Looking for the best jump…', 'neutral');
  const way = await ask('peg', { pegs });
  if (!same()) return;
  if (way && way.length) {
    hints++; tip = way[0]; sel = tip.from;
    setStatus('Jump the marked peg into the marked hole', 'neutral');
    play('king');
    render(); save();
    return;
  }
  if (way === undefined) { setStatus('This one is too hard to call. Try keeping the pegs together', 'neutral'); return; }
  setStatus('One peg isn’t possible from here. Looking back…', 'neutral');
  const back = await ask('peg-back', { past: history });
  if (same()) setStatus(back ? 'One peg isn’t possible from here. Undo ' + back + (back === 1 ? ' jump' : ' jumps') + ' to get it back' : 'One peg isn’t possible from here. Undo a few jumps', 'neutral');
}

// again: the page was reloaded on a finished board, so it's shown without its result window
function finish(again = false) {
  done = true;
  dropQuestions();
  timer.stop();
  const n = count();
  won = n === 1;
  const t = timer.elapsed();
  const fewest = store.get(FEWEST, null);
  if (fewest == null || n < fewest) store.set(FEWEST, n);
  let kind = 'lose', text, sub;
  if (again) { sel = null; render(); setStatus(n + ' pegs left. No more jumps', 'neutral'); return; }
  if (n === 1) {
    rec.won('one', t);
    kind = 'win';
    text = pegs[CENTRE] ? 'Perfect! One peg, in the centre' : 'One peg left!';
    sub = pegs[CENTRE] ? 'The hardest finish of all, in ' + fmt(t) + '.' : 'Solved in ' + fmt(t) + '. Now try to finish in the centre hole.';
  } else {
    rec.lost();
    if (n <= 3) kind = 'draw';
    text = n + ' pegs left';
    sub = n <= 3 ? 'So close. No more jumps are possible.' : 'No more jumps are possible. Try leaving fewer.';
    sub += ' Undo to try another way.';
  }
  sel = null;
  render();
  if (won) store.set(SAVE, null); else save();   // a stuck board stays, so Undo still works after a reload
  setStatus(text, kind === 'win' ? '' : 'neutral');
  $('result-img').src = MASCOT[kind];
  $('result-text').textContent = text;
  $('result-sub').textContent = sub + hintLine(hints);
  $('result-undo').hidden = won;
  $('result').hidden = false;
  play(kind === 'win' ? 'win' : 'lose', 0.1);
  track('game_end', { game: 'peg-solitaire', result: kind, pegs: n });
}

function paintRecord(stats, best) {
  const f = store.get(FEWEST, null);
  $('record').textContent = (stats.won || 0) + ((stats.won || 0) === 1 ? ' time' : ' times') + ' down to one peg' + (f != null ? ' · fewest left ' + f : '') + (best.one ? ' · best time ' + fmt(best.one) : '');
}

function newGame() {
  pegs = new Array(49).fill(false).map((_, i) => ON(Math.floor(i / 7), i % 7) && i !== CENTRE);
  sel = null; tip = null; history = []; started = false; done = false; won = false; hints = 0;
  dropQuestions();
  timer.reset();
  $('result').hidden = true;
  store.set(SAVE, null);
  setStatus('Jump pegs until only one is left', 'neutral');
  render();
}
const pack = (p) => p.map((v) => (v ? 1 : 0)).join(''), unpack = (s) => [...s].map((v) => v === '1');
function save() { if (started && !won) store.set(SAVE, { pegs, elapsed: timer.elapsed(), hints, history: history.map(pack) }); }
function resume() {
  const g = store.get(SAVE, null);
  if (!g || !Array.isArray(g.pegs) || g.pegs.length !== 49) return false;
  pegs = g.pegs.map(Boolean); sel = null; tip = null; started = true; done = false; won = false; hints = g.hints | 0;
  history = (Array.isArray(g.history) ? g.history : []).filter((s) => /^[01]{49}$/.test(s)).map(unpack);
  timer.start(Number(g.elapsed) || 0);
  setStatus('Your game is where you left it', 'neutral');
  render();
  if (!anyMove()) finish(true);
  return true;
}
window.addEventListener('pagehide', save);

// Undo works after the last jump too: the board opens up again and the clock carries on.
function undo() {
  if (!history.length || won) return;
  if (done) { done = false; $('result').hidden = true; timer.start(timer.elapsed()); }
  pegs = history.pop(); sel = null; tip = null;
  dropQuestions();
  play('card');
  setStatus(count() + ' pegs left', 'neutral');
  render(); save();
}
$('undo').addEventListener('click', undo);
$('result-undo').addEventListener('click', undo);
$('hint').addEventListener('click', hint);
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) { play('shuffle'); newGame(); } });
$('again').addEventListener('click', () => { play('shuffle'); newGame(); });
// Keyboard: arrow keys move between holes.
boardEl.addEventListener('keydown', (e) => {
  const b = e.target.closest('.peg-hole');
  if (!b) return;
  const i = holes.indexOf(b), r = Math.floor(i / 7), c = i % 7;
  const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
  if (!d) return;
  e.preventDefault();
  for (let k = 1; k < 7; k++) {
    const rr = r + d[0] * k, cc = c + d[1] * k;
    if (rr < 0 || cc < 0 || rr > 6 || cc > 6) break;
    if (ON(rr, cc)) { holes[rr * 7 + cc].focus(); break; }
  }
});

if (!resume()) newGame();
// a game under way (a jump made, not finished): New game asks first
gameInProgress(() => started && !done);
