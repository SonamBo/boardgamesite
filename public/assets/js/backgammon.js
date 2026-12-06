// Backgammon page: roll, then move your checkers by tapping a checker and then where it goes.
import * as B from './backgammon-engine.js';
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, animationSwitch, moveQueue, slide, askResume, modeName, gameInProgress, confirmNewGame } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { makeDie, paintDie, tumble, pace, gameGuard, d6 } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-bg-game';
const POINTS = 'bgs-backgammon-points';
const score = record('backgammon', { draws: false });
const getLevel = levelSwitch('backgammon', () => newGame());
const getOpp = opponentSwitch('backgammon', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'Gold', p2: 'Ivory' });
const vsCpu = () => getOpp() === 'cpu';
const names = () => (vsCpu() ? ['You', 'Computer'] : ['Gold', 'Ivory']);
const cpuNow = () => vsCpu() && turn === 1;
const tone = (p) => (vsCpu() && p === 1 ? 'cpu' : '');
const subj = (p) => (vsCpu() && p === 0 ? 'You' : names()[p]);
const dieEls = [makeDie($('bg-dice')), makeDie($('bg-dice'))];
const svg = $('bg-board');
const guard = gameGuard();
animationSwitch();
const Q = moveQueue();   // moves animate one at a time

// opening: before the first roll, each side rolls one die and the higher starts with both.
// turnPlays: every legal way to play this roll, worked out once per roll. waitingDone: all dice played, Undo or Done.
let st, turn, dice, used, legal, made, history, sel, over, busy, started, opening, turnPlays, waitingDone, cursor;
let lastTo = [];   // where the last turn's checkers ended up, ringed until the next turn's first move
const log = [];

// ---------- Drawing ----------
const colX = (col) => 10 + col * 20 + (col >= 6 ? 20 : 0);
const spot = (i) => (i < 12 ? { col: 11 - i, top: false } : { col: i - 12, top: true });
// a gold flourish for the middle of each half
const flourish = (cx, cy) => '<g class="orn" transform="translate(' + cx + ' ' + cy + ')"><path d="M0 -7 L1.6 -1.6 L7 0 L1.6 1.6 L0 7 L-1.6 1.6 L-7 0 L-1.6 -1.6Z"/>' +
  '<path class="curl" d="M-8 0 C-11 -5 -17 -6 -20 -2 C-22 1 -19 4 -16.5 2.5 M-8 0 C-11 5 -17 6 -20 2 C-22 -1 -19 -4 -16.5 -2.5 M8 0 C11 -5 17 -6 20 -2 C22 1 19 4 16.5 2.5 M8 0 C11 5 17 6 20 2 C22 -1 19 -4 16.5 -2.5"/></g>';
function drawStatic() {
  let h = '<defs><linearGradient id="bg-wood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8A4A20"/><stop offset=".5" stop-color="#6A3414"/><stop offset="1" stop-color="#4E230C"/></linearGradient>' +
    '<radialGradient id="bg-felt" cx=".5" cy=".5" r=".7"><stop offset="0" stop-color="#6E1A2E"/><stop offset="1" stop-color="#430A1A"/></radialGradient>' +
    '<radialGradient id="ck-gold" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#FFF0B8"/><stop offset=".45" stop-color="#E9B94F"/><stop offset="1" stop-color="#A86F1C"/></radialGradient>' +
    '<radialGradient id="ck-ivory" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".55" stop-color="#F1E8D6"/><stop offset="1" stop-color="#BFAF92"/></radialGradient></defs>';
  h += '<rect x="0" y="0" width="300" height="220" rx="8" class="frame"/><rect x="1.5" y="1.5" width="297" height="217" rx="7" class="frame-line"/>';
  h += '<rect x="8" y="8" width="122" height="204" class="felt"/><rect x="150" y="8" width="122" height="204" class="felt"/>';
  h += '<rect x="130" y="8" width="20" height="204" class="bar"/><rect x="274" y="8" width="20" height="204" rx="3" class="tray"/>';
  for (let i = 0; i < 24; i++) {
    const { col, top } = spot(i), x = colX(col);
    const pts = top ? x + ',8 ' + (x + 20) + ',8 ' + (x + 10) + ',92' : x + ',212 ' + (x + 20) + ',212 ' + (x + 10) + ',128';
    h += '<polygon points="' + pts + '" class="pt ' + ((i % 2) ? 'p1' : 'p2') + '" data-i="' + i + '"/>';
    h += '<text x="' + (x + 10) + '" y="' + (top ? 6.2 : 218.4) + '" class="lbl">' + (i + 1) + '</text>';
  }
  h += '<rect x="8" y="8" width="122" height="204" class="felt-edge"/><rect x="150" y="8" width="122" height="204" class="felt-edge"/>';
  h += flourish(69, 110) + flourish(211, 110) + '<path class="orn star" d="M140 102 L141.6 108.4 L148 110 L141.6 111.6 L140 118 L138.4 111.6 L132 110 L138.4 108.4Z"/>';
  h += '<g id="bg-hl"></g><g id="bg-checkers"></g>';
  svg.innerHTML = h;
}
function drawCheckers() {
  let h = '';
  // at: the point (or 'bar') a checker is on; the top checker of each stack is marked, for animations
  const disc = (x, y, side, cls = '', label = '', at = '') => '<g class="ck s' + side + ' ' + cls + '"' + (at !== '' ? ' data-at="' + at + '"' : '') + '><circle cx="' + x + '" cy="' + y + '" r="8.6"/><circle cx="' + x + '" cy="' + y + '" r="5.6" class="ring"/>' +
    (label ? '<text x="' + x + '" y="' + (y + 2.6) + '" class="cnt">' + label + '</text>' : '<path class="star" transform="translate(' + x + ' ' + y + ')" d="M0 -3.6 L.8 -.8 L3.6 0 L.8 .8 L0 3.6 L-.8 .8 L-3.6 0 L-.8 -.8Z"/>') + '</g>';
  for (let i = 0; i < 24; i++) {
    const n = Math.abs(st.pts[i]);
    if (!n) continue;
    const side = st.pts[i] > 0 ? 0 : 1;
    const { col, top } = spot(i), x = colX(col) + 10;
    const shown = Math.min(n, 5);
    for (let k = 0; k < shown; k++) {
      const y = top ? 17 + k * 17 : 203 - k * 17;
      h += disc(x, y, side, (sel === i && k === shown - 1 ? 'sel' : '') + (k === shown - 1 && lastTo.includes(i) ? ' moved' : ''), k === shown - 1 && n > 5 ? String(n) : '', k === shown - 1 ? i : '');
    }
  }
  // bar: yours in the top half (you re-enter at the top right), the other side's in the bottom half
  [0, 1].forEach((side) => {
    for (let k = 0; k < Math.min(st.bar[side], 3); k++) {
      const y = side === 0 ? 70 - k * 17 : 150 + k * 17;
      h += disc(140, y, side, sel === 'bar' && side === turn && k === 0 ? 'sel' : '', k === 0 && st.bar[side] > 3 ? String(st.bar[side]) : '', k === 0 ? 'bar' + side : '');
    }
  });
  // borne off: thin stacks in the tray
  [0, 1].forEach((side) => {
    for (let k = 0; k < st.off[side]; k++) {
      const y = side === 0 ? 209 - k * 6 : 11 + k * 6;
      h += '<rect x="276" y="' + (side === 0 ? y - 4.6 : y) + '" width="16" height="4.6" rx="1.2" class="offck s' + side + '"/>';
    }
  });
  $('bg-checkers').innerHTML = h;
  // highlights for where the selected checker can go, and checkers that can move
  let hl = '';
  const froms = new Set(legal.map((m) => String(m.from)));
  if (sel == null && canAct()) {
    froms.forEach((f) => {
      if (f === 'bar') hl += '<rect x="131" y="' + (turn === 0 ? 10 : 112) + '" width="18" height="98" class="can"/>';
      else { const { col, top } = spot(+f); hl += '<rect x="' + (colX(col) + 1) + '" y="' + (top ? 9 : 127) + '" width="18" height="84" class="can"/>'; }
    });
  }
  if (sel != null) {
    legal.filter((m) => String(m.from) === String(sel)).forEach((m) => {
      if (m.to === 'off') hl += '<rect x="274" y="' + (turn === 0 ? 112 : 8) + '" width="20" height="100" rx="3" class="dest"/>';
      else { const { col, top } = spot(m.to); hl += '<rect x="' + (colX(col) + 1) + '" y="' + (top ? 9 : 127) + '" width="18" height="84" class="dest"/>'; }
    });
  }
  $('bg-hl').innerHTML = hl;
}
const canAct = () => !over && !busy && !Q.busy() && dice && legal.length && !cpuNow();

function render() {
  drawCheckers();
  dieEls.forEach((el, k) => paintDie(el, dice ? dice[k] : 0, { p2: opening ? k === 1 : turn === 1, dim: dice ? usedUp(k) : false }));
  const mine = !cpuNow();
  // Roll is also Done (after the last move) and Roll to start (the opening roll); it stays focusable throughout
  $('roll').disabled = over;
  $('roll').setAttribute('aria-disabled', String(busy || Q.busy() || !mine || (!!dice && !waitingDone)));
  $('roll-text').textContent = waitingDone ? 'Done' : opening ? 'Roll to start' : 'Roll';
  $('undo').disabled = !made.length || busy || Q.busy() || !mine;
  $('score-you').textContent = 'Pips ' + B.pips(st, 0);
  $('score-cpu').textContent = 'Pips ' + B.pips(st, 1);
  $('row-you').classList.toggle('turn-you', turn === 0 && !over && !opening);
  $('row-cpu').classList.toggle('turn-cpu', turn === 1 && !over && !opening);
  paintPoints();
  paintKeys();
}
function usedUp(k) {
  if (!dice || opening) return false;
  if (dice[0] === dice[1]) return used.length >= (k === 0 ? 2 : 4);
  return used.includes(dice[k]);
}

// Moves still allowed, given what's been played so far this turn (from the sequences worked out at the roll).
function computeLegal() {
  const ok = turnPlays.filter((p) => made.every((m, j) => p.seq[j] && String(p.seq[j].from) === String(m.from) && String(p.seq[j].to) === String(m.to)));
  const out = [], seen = new Set();
  ok.forEach((p) => { const m = p.seq[made.length]; if (m && !seen.has(m.from + '>' + m.to)) { seen.add(m.from + '>' + m.to); out.push(m); } });
  return out;
}
const fmtMove = (m) => (m.from === 'bar' ? 'bar' : m.from + 1) + '→' + (m.to === 'off' ? 'off' : m.to + 1) + (m.hit ? '*' : '');

// Start the turn with these dice (a fresh roll, the opening roll, or dice saved before a reload)
async function playDice(v, g) {
  dice = v; used = []; made = []; history = [st]; sel = null; waitingDone = false;
  turnPlays = B.plays(st, turn, dice, false);
  legal = computeLegal();
  save();
  if (!legal.length) {
    setStatus(subj(turn) + ' rolled ' + v.join(' and ') + ': no legal moves. ' + (vsCpu() ? (turn ? 'Your turn next' : 'The computer’s turn next') : names()[1 - turn] + '’s turn next'), 'neutral');
    addLog(names()[turn] + ': ' + v.join('-') + ', no moves');
    render();
    await pace(2600);
    if (!guard.live(g)) return;
    return endTurn();
  }
  setStatus(subj(turn) + ' rolled ' + v.join(' and ') + (dice[0] === dice[1] ? ': doubles, four moves!' : ''), tone(turn));
  render();
  if (cpuNow()) cpuMoves(g);
}

async function roll() {
  if (over || busy || Q.busy()) return;
  if (waitingDone) return endTurn();
  if (dice) return;
  const g = guard.now();
  if (opening) return openingRoll(g);
  if (!started) { started = true; track('game_start', { game: 'backgammon', opponent: getOpp() }); watchProgress(); }
  busy = true;
  const v = [d6(), d6()];
  await tumble((vv) => { dice = vv; render(); }, [0, 1], v);
  if (!guard.live(g)) return;
  busy = false;
  await playDice(v, g);
}
// One die each: the higher starts and plays both. A tie rolls again.
async function openingRoll(g) {
  busy = true;
  let v;
  for (;;) {
    v = [d6(), d6()];
    await tumble((vv) => { dice = vv; render(); }, [0, 1], v);
    if (!guard.live(g)) return;
    if (v[0] !== v[1]) break;
    setStatus('Both rolled ' + v[0] + ': roll again', 'neutral');
    dice = v; render();
    await pace(900);
    if (!guard.live(g)) return;
  }
  opening = false; busy = false;
  if (!started) { started = true; track('game_start', { game: 'backgammon', opponent: getOpp() }); watchProgress(); }
  turn = v[0] > v[1] ? 0 : 1;
  addLog('Opening: ' + names()[0] + ' ' + v[0] + ', ' + names()[1] + ' ' + v[1]);
  setStatus(names()[0] + ' ' + v[0] + ', ' + names()[1] + ' ' + v[1] + ': ' + (vsCpu() ? (turn ? 'the computer starts' : 'you start') : names()[turn] + ' starts') + ' with ' + v.join(' and '), tone(turn));
  render();
  await pace(1200);
  if (!guard.live(g)) return;
  await playDice(v, g);
}

// ---------- Showing moves ----------
// a board position (in the SVG's units) on the screen
const toScreen = (x, y) => { const c = svg.getScreenCTM(); return { x: c.a * x + c.e, y: c.d * y + c.f }; };
// where the next checker arriving on point i (or the bar, or borne off) is drawn
function landing(to, side, s, hit = false) {
  if (to === 'off') return toScreen(284, side === 0 ? 206 - s.off[side] * 6 : 14 + s.off[side] * 6);
  if (to === 'bar') return toScreen(140, side === 0 ? 70 - Math.min(s.bar[side], 2) * 17 : 150 + Math.min(s.bar[side], 2) * 17);
  const { col, top } = spot(to), k = hit ? 0 : Math.min(Math.abs(s.pts[to]), 4);   // a stack shows five at most
  return toScreen(colX(col) + 10, top ? 17 + k * 17 : 203 - k * 17);
}
// Slide the checker to its new point (or off the board); a hit checker then slides to the bar.
async function showMove(m, side) {
  const from = m.from === 'bar' ? 'bar' + side : m.from;
  const el = svg.querySelector('.ck[data-at="' + from + '"]');
  const dist = m.from === 'bar' || m.to === 'off' ? 6 : Math.abs(m.to - m.from);
  await slide(el, [landing(m.to, side, st, !!m.hit)], 170 + 22 * Math.min(dist, 12));
  if (m.hit) await slide(svg.querySelector('.ck[data-at="' + m.to + '"]'), [landing('bar', 1 - side, st)], 260);
}
function doMove(m) {
  sel = null;
  const side = turn, g = guard.now();
  return Q.run(() => showMove(m, side), () => { if (guard.live(g)) makeMove(m); });
}
function makeMove(m) {
  if (!made.length) lastTo = [];
  st = B.apply(st, turn, m = { ...m });
  made.push(m); used.push(m.d);
  play(m.hit ? 'capture' : m.to === 'off' ? 'king' : 'place');
  sel = null;
  if (B.winner(st) >= 0) { addLog(names()[turn] + ': ' + made.map(fmtMove).join(' ')); render(); return finish(B.winner(st)); }
  legal = computeLegal();
  // all dice played: a person presses Done (Undo still works); the computer carries on
  if (!legal.length && !cpuNow()) {
    waitingDone = true;
    setStatus('Moves made: ' + made.map(fmtMove).join(', ') + '. Press Done, or Undo', '');
    if (svg.contains(document.activeElement) || document.activeElement?.closest?.('.bg-keys')) $('roll').focus({ preventScroll: true });
  }
  render();
}

function endTurn() {
  if (over) return;
  if (made.length) addLog(names()[turn] + ' ' + dice.join('-') + ': ' + made.map(fmtMove).join(' '));
  lastTo = made.map((m) => m.to).filter((t) => t !== 'off');
  dice = null; legal = []; made = []; used = []; sel = null; waitingDone = false; turnPlays = [];
  turn = 1 - turn;
  render();
  save();
  if (cpuNow()) cpuTurn();
  else setStatus((vsCpu() ? 'Your' : names()[turn] + '’s') + ' turn: roll', '');
}

async function cpuTurn() {
  const g = guard.now();
  setStatus('Computer’s turn', 'cpu');
  await pace(600);
  if (!guard.live(g)) return;
  await roll();
}
// The computer plays the dice it has: its moves are described as it makes them
async function cpuMoves(g) {
  const seq = B.choose(st, 1, dice, getLevel());
  for (const m of seq) {
    await pace(450);
    if (!guard.live(g) || over) return;
    await doMove(m);
    if (!guard.live(g)) return;
  }
  if (over || !guard.live(g)) return;
  const said = made.map((m) => (m.from === 'bar' ? 'entered on ' + (m.to + 1) : m.to === 'off' ? 'bore off from ' + (m.from + 1) : 'moved ' + (m.from + 1) + ' to ' + (m.to + 1)) + (m.hit ? ', hitting your checker' : '')).join('; ');
  setStatus('Computer ' + said, 'cpu');
  await pace(900);
  if (!guard.live(g)) return;
  endTurn();
}

function finish(w) {
  over = true; waitingDone = false;
  const loser = 1 - w;
  // gammon: loser bore off nothing; backgammon: and still has a checker in the winner's home or on the bar
  const gammon = st.off[loser] === 0;
  const homeOfWinner = w === 0 ? [0, 5] : [18, 23];
  const bg = gammon && (st.bar[loser] > 0 || st.pts.some((v, i) => i >= homeOfWinner[0] && i <= homeOfWinner[1] && (loser === 0 ? v > 0 : v < 0)));
  const kind = bg ? 'a backgammon (triple win)' : gammon ? 'a gammon (double win)' : '';
  const worth = bg ? 3 : gammon ? 2 : 1;
  render();
  store.set(SAVE, null);
  if (vsCpu()) {
    const res = w === 0 ? 'win' : 'lose';
    score.add(res);
    // points: a gammon counts 2 and a backgammon 3, beside the plain win/loss record
    const pts = store.get(POINTS, { you: 0, cpu: 0 });
    pts[w === 0 ? 'you' : 'cpu'] += worth;
    store.set(POINTS, pts);
    paintPoints();
    showResult(res, w === 0 ? 'You won!' : 'The computer won', (w === 0 ? 'You bore off all 15 checkers first' : 'The computer bore off first') + (kind ? ', for ' + kind : '') + '. ' + worth + (worth === 1 ? ' point.' : ' points.'));
    play(res === 'win' ? 'win' : 'lose', 0.1);
    track('game_end', { game: 'backgammon', result: res, gammon: !!kind });
  } else { showResult('win', names()[w] + ' wins!', 'All 15 checkers borne off' + (kind ? ', for ' + kind : '') + '.'); play('win', 0.1); }
  setStatus(names()[w] + (w === 0 && vsCpu() ? ' win!' : ' wins!'));
}
function paintPoints() {
  const p = store.get(POINTS, { you: 0, cpu: 0 });
  $('bg-points').textContent = vsCpu() && (p.you || p.cpu) ? ' · points ' + p.you + '–' + p.cpu : '';
}

// The move list, in the panel
function addLog(line) {
  log.push(line);
  if (log.length > 40) log.shift();
  $('bg-log').innerHTML = log.slice(-12).map((l) => '<li>' + l + '</li>').join('');
}

// ---------- Input ----------
function pointFromEvent(e) {
  const r = svg.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * 300, y = (e.clientY - r.top) / r.height * 220;
  if (x >= 274) return 'off';
  if (x >= 130 && x < 150) return 'bar';
  const col = x < 130 ? Math.floor((x - 10) / 20) : 6 + Math.floor((x - 150) / 20);
  if (col < 0 || col > 11) return null;
  return y < 110 ? 12 + col : 11 - col;
}
function pick(p) {
  if (!canAct() || p == null) return;
  if (sel != null) {
    const m = legal.find((x) => String(x.from) === String(sel) && String(x.to) === String(p));
    if (m) return doMove(m);
  }
  const froms = legal.filter((x) => String(x.from) === String(p));
  if (froms.length) {
    // a second tap on the selected checker with only one place to go moves it
    if (sel === p && new Set(froms.map((x) => x.to)).size === 1) return doMove(froms[0]);
    sel = p; play('select');
  } else sel = null;
  render();
}
svg.addEventListener('click', (e) => pick(pointFromEvent(e)));
svg.addEventListener('dblclick', (e) => {
  if (!canAct()) return;
  const p = pointFromEvent(e);
  const froms = legal.filter((x) => String(x.from) === String(p));
  if (froms.length) doMove(froms.sort((a, b) => b.d - a.d)[0]);
});

// ---------- Keyboard: a button over every point, the bar and the tray ----------
// One of them is in the Tab order; the arrow keys move between them, Enter or Space picks.
const ROWS = [[12, 13, 14, 15, 16, 17, 'bar', 18, 19, 20, 21, 22, 23, 'off'], [11, 10, 9, 8, 7, 6, 'bar', 5, 4, 3, 2, 1, 0, 'off']];
const keyBox = $('bg-keys');
const keyEls = new Map();
ROWS.forEach((row, r) => row.forEach((p) => {
  const id = p + (p === 'bar' || p === 'off' ? r : '');
  if (keyEls.has(id)) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.tabIndex = -1;
  b.dataset.p = String(p);
  let x, y = r ? 50 : 0, w = 20 / 300 * 100;
  if (p === 'bar') x = 130; else if (p === 'off') { x = 274; } else x = colX(spot(p).col);
  Object.assign(b.style, { left: (x / 300 * 100) + '%', top: (r ? 128 : 8) / 220 * 100 + '%', width: w + '%', height: (84 / 220 * 100) + '%' });
  b.addEventListener('click', () => pick(p === 'bar' || p === 'off' ? p : +p));
  keyBox.appendChild(b);
  keyEls.set(id, b);
}));
cursor = [0, 0];
function paintKeys() {
  keyEls.forEach((b, id) => {
    const p = b.dataset.p, n = p === 'bar' ? st.bar[turn] : p === 'off' ? st.off[turn] : Math.abs(st.pts[+p]);
    const who = p === 'bar' || p === 'off' ? (vsCpu() && turn === 0 ? 'your' : names()[turn] + '’s') : st.pts[+p] > 0 ? names()[0] : names()[1];
    const can = legal.some((m) => String(m.from) === p), dest = sel != null && legal.some((m) => String(m.from) === String(sel) && String(m.to) === p);
    const where = p === 'bar' ? 'Bar' : p === 'off' ? 'Borne off' : 'Point ' + (+p + 1);
    b.setAttribute('aria-label', where + ', ' + (n ? n + ' ' + (p === 'bar' || p === 'off' ? who + ' checkers' : who + (n === 1 ? ' checker' : ' checkers')) : 'empty') + (sel != null && String(sel) === p ? ', selected' : '') + (dest ? ', move here' : can && sel == null ? ', can move' : ''));
    void id;
  });
  const cur = ROWS[cursor[0]][cursor[1]];
  const curId = cur + (cur === 'bar' || cur === 'off' ? cursor[0] : '');
  keyEls.forEach((b, id) => { b.tabIndex = id === String(curId) ? 0 : -1; });
}
keyBox.addEventListener('keydown', (e) => {
  const k = e.key;
  let [r, c] = cursor;
  if (k === 'ArrowLeft') c = Math.max(0, c - 1);
  else if (k === 'ArrowRight') c = Math.min(ROWS[r].length - 1, c + 1);
  else if (k === 'ArrowUp' || k === 'ArrowDown') r = k === 'ArrowUp' ? 0 : 1;
  else if (k === 'Escape') { sel = null; render(); return; }
  else return;
  e.preventDefault();
  cursor = [r, c];
  paintKeys();
  const cur = ROWS[r][c];
  keyEls.get(String(cur) + (cur === 'bar' || cur === 'off' ? r : ''))?.focus();
});
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, .resume-card')) return;
  const k = e.key.toLowerCase();
  if (cpuNow()) return;
  if (k === 'r' || (k === 'd' && waitingDone)) { e.preventDefault(); roll(); }
  else if (k === 'u') { e.preventDefault(); undoOne(); }
});

// ---------- Undo: one move at a time, until Done ----------
function undoOne() {
  if (!made.length || busy || Q.busy() || cpuNow()) return;
  made.pop(); used.pop();
  st = history[0];
  for (const m of made) st = B.apply(st, turn, { ...m });
  sel = null; waitingDone = false;
  legal = computeLegal();
  play('card');
  setStatus('Took back a move. ' + (made.length ? 'Moves so far: ' + made.map(fmtMove).join(', ') : 'Play your roll: ' + dice.join(' and ')), '');
  render();
}

// ---------- New game, save and resume ----------
// Saved at each roll (with the dice and the position before any move) and at the end of each turn,
// so a reload brings back the same dice: never a free re-roll.
function save() {
  if (over || !started) return;
  store.set(SAVE, { opp: getOpp(), st: dice ? history[0] : st, turn, dice: dice || null });
}
function resume() {
  Q.reset();
  const g = store.get(SAVE, null);
  if (!g || g.opp !== getOpp() || !g.st || !Array.isArray(g.st.pts)) return false;
  guard.start();
  st = g.st; turn = g.turn | 0; dice = null; legal = []; made = []; used = []; sel = null; over = false; started = true; opening = false; waitingDone = false; turnPlays = [];
  const saved = Array.isArray(g.dice) && g.dice.length === 2 && g.dice.every((v) => v >= 1 && v <= 6) ? g.dice : null;
  busy = true; render();   // the saved game shows behind the question
  askResume(modeName(!vsCpu(), getLevel()) + ' · pips ' + B.pips(st, 0) + ' to ' + B.pips(st, 1)).then(async (ok) => {
    busy = false;
    if (!ok) { store.set(SAVE, null); return newGame(); }
    watchProgress();
    const gg = guard.now();
    if (saved) return playDice(saved, gg);
    render();
    if (cpuNow()) cpuTurn(); else setStatus((vsCpu() ? 'Your' : names()[turn] + '’s') + ' turn: roll', '');
  });
  return true;
}
function newGame() {
  guard.start();
  Q.reset();
  st = B.start(); turn = 0; dice = null; legal = []; made = []; used = []; history = []; sel = null; over = false; busy = false; started = false; lastTo = [];
  opening = true; waitingDone = false; turnPlays = [];
  log.length = 0; $('bg-log').innerHTML = '';
  $('result').hidden = true;
  store.set(SAVE, null);
  setStatus('Roll to see who starts: each side rolls one die', '');
  render();
}
window.addEventListener('pagehide', () => { if (!busy && !Q.busy()) save(); });
$('roll').addEventListener('click', () => { if (!cpuNow()) roll(); });
$('undo').addEventListener('click', undoOne);
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
// a game under way: New game and the settings ask first; against the computer quitting counts as a loss
function watchProgress() {
  gameInProgress(() => started && !over, vsCpu() ? { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); store.set(SAVE, null); } } : {});
}
drawStatic();
if (!resume()) newGame();
