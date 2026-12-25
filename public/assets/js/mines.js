// Mines: uncover every safe square. Numbers say how many of the 8 neighbours hide a mine.
// Tap to dig, long-press or right-click (or switch to Flag) to flag. Tap a number to clear around it.
// The reasoning behind hints and no-guess fields is in mines-engine.js.
import { setStatus, levelSwitch, MASCOT, gameInProgress, confirmNewGame } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import * as M from './mines-engine.js';
import { clock, fmt, soloRecord, rng, oneTabStop } from './solo.js';
import { store } from './store.js';
import { challengeFor, takeSeed, challengeWin } from './challenge.js';

const $ = (id) => document.getElementById(id);
const LEVELS = {
  easy: { w: 9, h: 9, mines: 10, name: 'Easy' },
  medium: { w: 16, h: 16, mines: 40, name: 'Medium' },
  hard: { w: 30, h: 16, mines: 99, name: 'Hard' }
};
const FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V4"/><path d="M7 4h10l-2.5 4L17 12H7" class="cloth"/></svg>';
const MINE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5.5"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/></svg>';

const SAVE = 'bgs-mines-game';
const FAIR = 'bgs-mines-fair';   // 'on': fields that never need a guess (the default); 'off': classic random fields
const field = $('field');
const timer = clock($('time'));
const rec = soloRecord('bgs-mines-stats', { onPaint: paintRecord });

let L, W, H, NB, mines, open, flags, cells, started, over, opened, flagMode = false, levelKey, fair;
let hints = 0, tip = null, focusAt = 0;   // tip: { cell, at } a hint on show and the numbers behind it
// Challenges: mines come from a seed, laid out on the board in its usual orientation (Hard turns on its side
// on narrow screens), so a friend gets the same field. A challenge also fixes the first square, marked on the board.
let tall = false, seed = 0, startC = null, chStart = null;
const CH = challengeFor('mines');
// the option says the level, with a + for a no-guess field
const chLevel = CH ? String(CH.o).replace('+', '') : '';
if (CH && LEVELS[chLevel]) store.set('bgs-mines-level', chLevel);
const toCanon = (i) => { const x = i % W, y = Math.floor(i / W); return tall ? x * L.w + y : i; };
const fromCanon = (c) => (tall ? (c % L.w) * W + Math.floor(c / L.w) : c);
const startCell = () => (chStart != null && !started && chStart < W * H ? fromCanon(chStart) : -1);

const neighbours = (i) => NB[i];
const count = (i) => neighbours(i).filter((j) => mines[j]).length;
const flagCount = () => flags.filter(Boolean).length;

function newGame(keepSeed) {
  if (!keepSeed) {
    const d = takeSeed();
    seed = d.seed; chStart = d.st;
    fair = d.challenge ? String(d.challenge.o).includes('+') : store.get(FAIR, 'on') !== 'off';
  }
  startC = null; hints = 0;
  store.set(SAVE, null);
  build();
  setStatus(L.name + ': ' + L.mines + ' mines hidden', 'neutral');
}
function build() {
  L = LEVELS[levelKey];
  // Hard is 30 wide; on a narrow screen it turns on its side so the squares stay big enough to tap.
  const room = field.parentElement.clientWidth || 600;
  tall = L.w > L.h && room / L.w < 22;
  W = tall ? L.h : L.w; H = tall ? L.w : L.h;
  NB = M.neighboursOf(W, H);
  mines = new Array(W * H).fill(false);
  open = new Array(W * H).fill(false);
  flags = new Array(W * H).fill(false);
  started = false; over = false; opened = 0; tip = null;
  focusAt = Math.floor(H / 2) * W + Math.floor(W / 2);
  timer.reset();
  $('result').hidden = true;
  field.style.setProperty('--cols', W);
  field.style.setProperty('--rows', H);
  document.querySelector('.mines-fit').style.setProperty('--board-ratio', String(W / H));
  document.querySelector('[data-max-root]').style.setProperty('--board-ratio', String(Math.min(1.9, W / H * 1.02)));
  field.classList.toggle('wide', W >= 30);
  field.textContent = '';
  cells = [];
  for (let i = 0; i < W * H; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mn';
    b.dataset.i = String(i);
    field.appendChild(b);
    cells.push(b);
  }
  paintFair();
  fitText();
  render();
}
function fitText() {
  const cell = field.clientWidth / W;
  // small squares (Medium and Hard on a phone) can be zoomed; the field then scrolls
  if (!zoomed()) $('zoom').hidden = cell >= 27;
  field.style.setProperty('--fs', Math.max(10, Math.min(24, Math.round(cell * 0.56))) + 'px');
}

const zoomed = () => document.querySelector('.mines-fit').classList.contains('zoomed');
function setZoom(on) {
  document.querySelector('.mines-fit').classList.toggle('zoomed', on);
  $('zoom').setAttribute('aria-pressed', String(on));
  fitText();
  const near = cells[focusAt];
  if (on && near) near.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function layMines(safe) {
  // The first square and its neighbours stay clear, so the first tap always opens an area.
  // Worked in the board's usual orientation, from the seed, so the same seed and first square give the same field anywhere.
  M.lay(L.w, L.h, L.mines, toCanon(safe), rng(seed), fair).forEach((m, c) => { if (m) mines[fromCanon(c)] = true; });
}

function dig(i) {
  if (over || flags[i]) return;
  focusAt = i;
  if (open[i]) return chord(i);
  if (!started) {
    const s = startCell();
    if (s >= 0 && i !== s) { setStatus('Start on the marked square'); cells[s].focus(); return; }
    started = true;
    startC = toCanon(i);
    layMines(i);
    timer.start(0);
    rec.played();
    track('game_start', { game: 'mines', level: levelKey });
  }
  if (mines[i]) return lose(i);
  const n = flood(i);
  play(n > 1 ? 'shuffle' : 'flip');
  after();
}

function flood(start) {
  const stack = [start];
  let n = 0;
  while (stack.length) {
    const i = stack.pop();
    if (open[i] || flags[i]) continue;
    open[i] = true; opened++; n++;
    if (count(i) === 0) neighbours(i).forEach((j) => { if (!open[j] && !mines[j]) stack.push(j); });
  }
  return n;
}

// Tapping an opened number whose flags are all placed opens the rest of its neighbours.
function chord(i) {
  const c = count(i);
  if (!c) return;
  const ns = neighbours(i);
  const missing = c - ns.filter((j) => flags[j]).length, covered = ns.filter((j) => !open[j] && !flags[j]);
  if (missing && covered.length) {
    play('error');
    setStatus(missing > 0 ? 'Flag ' + missing + (missing === 1 ? ' more mine' : ' more mines') + ' around that ' + c + ' first' : 'There are too many flags around that ' + c, 'neutral');
    // show which squares it means
    covered.forEach((j) => cells[j].classList.add('around'));
    setTimeout(() => cells.forEach((el) => el.classList.remove('around')), 900);
    return;
  }
  let hit = -1, n = 0;
  for (const j of ns) {
    if (open[j] || flags[j]) continue;
    if (mines[j]) { hit = j; continue; }
    n += flood(j);
  }
  if (hit >= 0) return lose(hit);
  if (n) { play('shuffle'); after(); }
}

function flag(i) {
  if (over || open[i]) return;
  focusAt = i; tip = null;
  flags[i] = !flags[i];
  play(flags[i] ? 'place' : 'flip');
  if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) { /* ignore */ }
  render();
  save();
}

function after() {
  tip = null;
  setStatus(L.name + ': ' + L.mines + ' mines hidden', 'neutral');
  if (opened === W * H - L.mines) return win();
  render();
  save();
}

// ---------- Hint: one square that's certain to be safe, and why ----------
const WHY = {
  count: 'The highlighted number already touches all its mines.',
  pair: 'Compare the two highlighted numbers.',
  cases: 'Every way to place the mines around the highlighted numbers leaves it clear.',
  left: 'All the mines left are somewhere else.'
};
function hint() {
  if (over) return;
  if (!started) { setStatus('Dig any square to start: the first one is always safe', 'neutral'); return; }
  hints++;
  const badFlag = flags.findIndex((f, i) => f && !mines[i]);
  if (badFlag >= 0) {
    tip = { cell: badFlag, at: [] };
    setStatus('Hint: the marked flag is wrong. There’s no mine there.', 'neutral');
  } else {
    const view = open.map((o, i) => (o ? count(i) : -1)), known = view.map(() => 0);
    let s, safe = -1;
    while ((s = M.step(view, NB, L.mines, known))) {
      if (s.safe.length) { safe = s.safe[0]; break; }
      s.mines.forEach((i) => { known[i] = 1; });
    }
    if (safe < 0) {
      tip = null; hints--;
      setStatus('No square is certain here, so this one comes down to a guess', 'neutral');
    } else {
      tip = { cell: safe, at: s.at };
      setStatus('Hint: the marked square is safe. ' + WHY[s.how], 'neutral');
    }
  }
  render();
  save();
  if (tip) { focusAt = tip.cell; if (zoomed()) cells[tip.cell].scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}

// ---------- Saved game: squares are kept in the board's usual orientation, so it comes back on any screen ----------
const list = (a) => a.flatMap((v, i) => (v ? [toCanon(i)] : []));
function save() {
  if (started && !over) store.set(SAVE, { level: levelKey, fair, seed, startC, hints, mines: list(mines), open: list(open), flags: list(flags), elapsed: timer.elapsed() });
}
function resume() {
  const g = store.get(SAVE, null), l = g && LEVELS[g.level];
  const good = (a) => Array.isArray(a) && a.every((c) => Number.isInteger(c) && c >= 0 && c < l.w * l.h);
  if (!l || g.level !== levelKey || !good(g.mines) || g.mines.length !== l.mines || !good(g.open) || !g.open.length || !good(g.flags) || g.open.some((c) => g.mines.includes(c))) return false;
  fair = !!g.fair; seed = g.seed; startC = g.startC; chStart = null; hints = g.hints | 0;
  build();
  g.mines.forEach((c) => { mines[fromCanon(c)] = true; });
  g.open.forEach((c) => { open[fromCanon(c)] = true; });
  g.flags.forEach((c) => { if (!open[fromCanon(c)]) flags[fromCanon(c)] = true; });
  opened = open.filter(Boolean).length;
  started = true;
  timer.start(Number(g.elapsed) || 0);
  setStatus('Your game is where you left it', 'neutral');
  render();
  return true;
}
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });

function win() {
  over = true;
  timer.stop();
  store.set(SAVE, null);
  const t = timer.elapsed();
  // Flag the rest for the player.
  mines.forEach((m, i) => { if (m) flags[i] = true; });
  const record = rec.won(levelKey, hints ? null : t);   // a best time is one without hints
  render();
  setStatus('Cleared in ' + fmt(t) + '!');
  showResult('win', 'Field cleared!', L.name + ' in ' + fmt(t) + '.' + (record ? ' A new best time!' : '') + (hints ? ' Best times are for games won without hints.' : ''));
  play('win', 0.1);
  track('game_end', { game: 'mines', result: 'win', level: levelKey, seconds: Math.round(t / 1000) });
  if (!hints) challengeWin({ seed, o: levelKey + (fair ? '+' : ''), t, st: startC });
}

function lose(i) {
  over = true; tip = null;
  timer.stop();
  store.set(SAVE, null);
  rec.lost();
  render(i);
  setStatus('Boom! You hit a mine', 'cpu');
  const left = W * H - L.mines - opened;
  showResult('lose', 'You hit a mine', left + (left === 1 ? ' safe square was' : ' safe squares were') + ' left to uncover.');
  play('lose');
  track('game_end', { game: 'mines', result: 'lose', level: levelKey });
}

function showResult(kind, text, sub) {
  $('result-img').src = MASCOT[kind];
  $('result-text').textContent = text;
  $('result-sub').textContent = sub;
  $('result').hidden = false;
}

function render(boom = -1) {
  for (let i = 0; i < W * H; i++) {
    const b = cells[i];
    let cls = i === startCell() ? 'mn start' : 'mn', html = '', label;
    const x = i % W + 1, y = Math.floor(i / W) + 1;
    if (open[i]) {
      const c = count(i);
      cls += ' open';
      if (c) { cls += ' n' + c; html = String(c); }
      label = c ? c + (c === 1 ? ' mine' : ' mines') + ' nearby' : 'clear';
    } else if (over && mines[i] && !flags[i]) {
      cls += ' mine' + (i === boom ? ' boom' : '');
      html = MINE;
      label = 'mine';
    } else if (flags[i]) {
      cls += ' flag' + (over && !mines[i] ? ' wrong' : '');
      html = FLAG;
      label = 'flagged';
    } else label = i === startCell() ? 'start here' : 'hidden';
    if (tip && !over) { if (i === tip.cell) { cls += ' hinted'; label += ', hint'; } else if (tip.at.includes(i)) cls += ' why'; }
    if (b.className !== cls) b.className = cls;
    if (b.innerHTML !== html) b.innerHTML = html;
    b.setAttribute('aria-label', 'Row ' + y + ', column ' + x + ': ' + label);
    b.disabled = over;
  }
  oneTabStop(cells, focusAt);
  $('hint').disabled = over;
  $('left').textContent = String(L.mines - flagCount());
  field.classList.toggle('flagging', flagMode);
}

function paintRecord(stats, best) {
  const parts = [stats.won + ' of ' + stats.played + (stats.played === 1 ? ' game' : ' games') + ' won'];
  ['easy', 'medium', 'hard'].forEach((l) => { if (best[l]) parts.push(LEVELS[l].name + ' best ' + fmt(best[l])); });
  $('record').textContent = parts.join(' · ');
}

// ---------- Input: tap, long-press, right-click, keyboard ----------
let press = null;
field.addEventListener('contextmenu', (e) => {
  const b = e.target.closest('.mn');
  e.preventDefault();
  if (press && press.touch) return; // a long press on a touch screen is handled below
  if (b) flag(Number(b.dataset.i));
});
field.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('.mn');
  if (!b || e.button > 0 || over) return;
  const i = Number(b.dataset.i);
  press = { i, x: e.clientX, y: e.clientY, longDone: false, touch: e.pointerType !== 'mouse' };
  if (e.pointerType !== 'mouse') {
    press.t = setTimeout(() => {
      if (!press || press.i !== i) return;
      press.longDone = true;
      if (open[i]) chord(i); else if (flagMode) dig(i); else flag(i);
    }, 420);
  }
});
field.addEventListener('pointermove', (e) => {
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 12) { clearTimeout(press.t); press = null; }
});
field.addEventListener('pointerup', (e) => {
  if (!press) return;
  clearTimeout(press.t);
  const p = press;
  press = null;
  if (p.longDone || e.button > 0) return;
  const b = e.target.closest('.mn');
  if (!b || Number(b.dataset.i) !== p.i) return;
  if (open[p.i]) chord(p.i);
  else if (flagMode) flag(p.i);
  else dig(p.i);
});
field.addEventListener('pointercancel', () => { if (press) clearTimeout(press.t); press = null; });
field.addEventListener('keydown', (e) => {
  const b = e.target.closest('.mn');
  if (!b) return;
  const i = Number(b.dataset.i);
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (flagMode) flag(i); else dig(i); return; }
  if (e.key === 'f' || e.key === 'F') { e.preventDefault(); flag(i); return; }
  const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -W, ArrowDown: W }[e.key];
  if (d) {
    e.preventDefault();
    const j = i + d;
    if (j >= 0 && j < W * H && !(Math.abs(d) === 1 && Math.floor(j / W) !== Math.floor(i / W))) { focusAt = j; oneTabStop(cells, j); cells[j].focus(); }
  }
});

function paintMode() {
  document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.tool === 'flag') === flagMode)));
}
document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => {
  flagMode = b.dataset.tool === 'flag';
  paintMode();
  play('select');
  render();
}));
document.addEventListener('keydown', (e) => {
  if ((e.key === 'm' || e.key === 'M') && !e.target.closest?.('input, textarea')) { flagMode = !flagMode; paintMode(); render(); }
});

$('hint').addEventListener('click', hint);
$('zoom').addEventListener('click', () => { setZoom(!zoomed()); play('select'); });
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) { play('shuffle'); newGame(); } });
$('again').addEventListener('click', () => { play('shuffle'); newGame(); });
const getLevel = levelSwitch('mines', (l) => { levelKey = l; newGame(); }, {
  easy: 'Easy: 9×9 field with 10 mines',
  medium: 'Medium: 16×16 field with 40 mines',
  hard: 'Hard: 30×16 field with 99 mines'
});
levelKey = getLevel();
paintMode();
// No guessing or classic fields
function paintFair() { document.querySelectorAll('[data-fair]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.fair === 'on') === fair))); }
document.querySelectorAll('[data-fair]').forEach((b) => b.addEventListener('click', async () => {
  if ((b.dataset.fair === 'on') === fair || !(await confirmNewGame())) return;
  store.set(FAIR, b.dataset.fair);
  play('shuffle');
  newGame();
}));
if (CH) {
  // a challenge link: carry on with the same field after a reload, otherwise start it
  const g = store.get(SAVE, null);
  if (g && g.seed === CH.s && !!g.fair === String(CH.o).includes('+') && resume()) takeSeed(); else newGame();
} else if (!resume()) newGame();
// A game in progress keeps its shape; between games, re-fit Hard to the screen.
window.addEventListener('resize', () => { if (!started && levelKey === 'hard') newGame(true); else fitText(); });
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
