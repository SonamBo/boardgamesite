// Hex: Black joins top to bottom, White joins left to right. Take turns placing stones; there are no draws.
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, sideSwitch, movesFirst, animationSwitch, popIn, lightUp, animating, stopAnimations, hintButton, tapConfirm, gameInProgress, confirmNewGame, askCard } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { wait } from './dice-ui.js';
import { online, roomInLink } from './online.js';
import { wantsSwap } from './hex-ai.js';
import { hexBoardSvg } from './hex-board.js';
import { think, stopThinking, hintMove } from './think.js';
import { offerReview, hideReview } from './review.js';

const $ = (id) => document.getElementById(id);
const SIZE_KEY = 'bgs-hex-size';
const SWAP_KEY = 'bgs-hex-swap';
const score = record('hex', { draws: false });
const getLevel = levelSwitch('hex', () => newGame());   // a new level starts a new game (it asks first)
const getOpp = opponentSwitch('hex', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'Black', p2: 'White' });
const vsCpu = () => getOpp() === 'cpu';
// Against the computer you move first (black, top to bottom), second (white, left to right) or either at random.
const getSide = sideSwitch('hex', ['first', 'second', 'random'], () => newGame());
let me = 1;   // your colour against the computer in this game
let gameNo = 0;   // a computer move still waiting when a new game starts is dropped
const cpuTurnNow = () => vsCpu() && !onlineOn && turn !== me;
animationSwitch();
const cellEl = (i) => svg.querySelector('.hx[data-i="' + i + '"]');
const tap2 = tapConfirm({ large: () => n >= 11 });   // on the 11×11 board: tap once to preview, again to place
// Show hint: Easy and Medium, against the computer. Worked out in the background.
const hint = hintButton({
  shown: () => vsCpu() && !onlineOn && getLevel() !== 'hard',
  find: () => {
    if (!humanTurn()) return null;
    if (canSwap() && wantsSwap(n, B.indexOf(1))) return 'Swapping is a good idea here';
    const at = history.length, g = gameNo;
    return hintMove('hex', [B, n, me, 'hint', swapRule]).then((i) => (g === gameNo && at === history.length && !over ? [cellEl(i)] : null));
  }
});
const goal = (p) => (p === 1 ? 'join top to bottom' : 'join left to right');
function paintSides() {
  if (!vsCpu() || onlineOn) return;
  document.querySelector('[data-name="p1"]').textContent = me === 1 ? 'You' : 'Computer';
  document.querySelector('[data-name="p2"]').textContent = me === 2 ? 'You' : 'Computer';
}
const svg = $('hx-board');
let n = [7, 9, 11].includes(store.get(SIZE_KEY, 9)) ? store.get(SIZE_KEY, 9) : 9;
let B, turn, over, busy, started, last, winPath, onlineOn = roomInLink, ol = null;
// Swap (pie) rule, off by default: after Black's first stone, White may take it over instead of placing one.
// The stone is replaced by a white stone on the mirror-image cell (row and column swapped), so it serves White's sides.
let swapRule = store.get(SWAP_KEY, false) === true;
// positions before each move, for Undo (vs the computer it takes back your move and its reply)
let history = [];
const undoBtn = $('undo'), swapBtn = $('swap'), resignBtn = $('resign');
const stones = () => B.filter(Boolean).length;
const canSwap = () => swapRule && !over && turn === 2 && stones() === 1 && B.indexOf(1) >= 0;
const humanTurn = () => !busy && !over && !animating() && (onlineOn ? ol.myTurn() : !cpuTurnNow());

const NB = [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0]];
const nbs = (i) => { const r = Math.floor(i / n), c = i % n; return NB.map(([dr, dc]) => [r + dr, c + dc]).filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n).map(([a, b]) => a * n + b); };
// player 1 joins row 0 to row n-1; player 2 joins column 0 to column n-1
const startSide = (p, i) => (p === 1 ? Math.floor(i / n) === 0 : i % n === 0);
const endSide = (p, i) => (p === 1 ? Math.floor(i / n) === n - 1 : i % n === n - 1);

function connected(b, p) {
  const seen = new Set(), prev = new Map(), q = [];
  for (let i = 0; i < n * n; i++) if (b[i] === p && startSide(p, i)) { q.push(i); seen.add(i); }
  while (q.length) {
    const i = q.shift();
    if (endSide(p, i)) { const path = []; for (let x = i; x != null; x = prev.get(x)) path.push(x); return path; }
    for (const j of nbs(i)) if (!seen.has(j) && b[j] === p) { seen.add(j); prev.set(j, i); q.push(j); }
  }
  return null;
}
// The computer lives in hex-ai.js; it thinks in the background (think.js).

// ---------- Drawing (hex-board.js) ----------
const layout = document.querySelector('.game-layout');
const board = hexBoardSvg(svg, { onSize: (ratio) => layout.style.setProperty('--fit-ratio', ratio.toFixed(3)) });
let cursor = -1;   // the cell the keyboard is on: Tab reaches one cell, the arrow keys move between them
function render() {
  const focused = svg.contains(document.activeElement);
  if (cursor < 0 || cursor >= n * n) cursor = Math.floor(n / 2) * n + Math.floor(n / 2);
  board.draw({
    n, b: B, last, win: winPath, turn: over ? 0 : turn,
    cell: (i, v) => 'tabindex="' + (i === cursor ? 0 : -1) + '" role="button" aria-label="Row ' + (Math.floor(i / n) + 1) + ', column ' + (i % n + 1) + ', ' + (v ? colour(v).toLowerCase() : 'empty') + '"'
  });
  if (focused) cellEl(cursor)?.focus({ preventScroll: true });
  svg.classList.toggle('wait', busy || over || cpuTurnNow());
  undoBtn.disabled = busy || over || onlineOn || !(vsCpu() ? history.some((h) => h.turn === me) : history.length);
  resignBtn.disabled = over || !started;
  swapBtn.hidden = !(canSwap() && humanTurn());
  $('row-you').classList.toggle('turn-you', turn === 1 && !over);
  $('row-cpu').classList.toggle('turn-cpu', turn === 2 && !over);
}

async function put(i, remote = false) {
  tap2.clear();
  history.push({ B: B.slice(), turn, last });
  if (!started) { started = true; track('game_start', { game: 'hex', opponent: getOpp(), size: n, level: vsCpu() && !onlineOn ? getLevel() : 'friend' }); }
  B[i] = turn; last = i;
  play('place');
  const path = connected(B, turn);
  if (onlineOn && !remote) ol.send(String(i), 2 - turn, !!path);
  if (path) {
    winPath = path;
    finish(turn);
    // light up the winning chain from one edge to the other
    lightUp(path.slice().reverse().map(cellEl), 80);
    return;
  }
  turn = 3 - turn;
  render();
  popIn(cellEl(i), 200);
  if (onlineOn) { setStatus(ol.myTurn() ? (canSwap() ? 'Your turn: place a stone, or swap' : 'Your turn: join ' + (ol.mySeat() === 0 ? 'top to bottom' : 'left to right')) : 'Waiting for your friend', ol.myTurn() ? '' : 'cpu'); return; }
  setStatus(statusText(), (vsCpu() ? turn !== me : turn === 2) ? 'cpu' : '');
  if (cpuTurnNow()) cpuTurn();
}
const colour = (p) => (p === 1 ? 'Black' : 'White');
const statusText = () => {
  const todo = canSwap() ? 'place a stone, or swap' : null;
  if (vsCpu()) return turn === me ? 'Your turn: ' + (todo || goal(me)) : 'Computer is thinking…';
  return colour(turn) + ': ' + (todo || goal(turn));
};
async function cpuTurn() {
  const g = gameNo;
  busy = true; render();
  if (canSwap() && wantsSwap(n, B.indexOf(1), getLevel())) { await wait(500); if (g !== gameNo) return; busy = false; if (!over) swap(); return; }
  const i = await think('hex', [B, n, 3 - me, getLevel(), swapRule]);   // in the background, at a natural pace
  if (g !== gameNo) return;
  busy = false;
  if (over) return;
  put(i);
}
function swap(remote = false) {
  if (!canSwap()) return;
  history.push({ B: B.slice(), turn, last, swap: true });
  const i = B.indexOf(1), r = Math.floor(i / n), c = i % n, j = c * n + r;
  B[i] = 0; B[j] = 2; last = j;
  play('card');
  if (onlineOn && !remote) ol.send('s', 0, false);
  turn = 1;
  render();
  if (onlineOn) { setStatus(ol.myTurn() ? 'Swapped. Your turn: top to bottom' : 'Waiting for your friend', ol.myTurn() ? '' : 'cpu'); return; }
  if (cpuTurnNow()) { setStatus('You swapped. Computer is thinking…', 'cpu'); cpuTurn(); return; }
  setStatus(vsCpu() ? 'The computer swapped. Your turn' : 'White swapped. Black: join top to bottom', '');
}
function finish(w, resigned = false) {
  over = true; render();
  if (onlineOn) {
    const won = w - 1 === ol.mySeat();
    showResult(won ? 'win' : 'lose', won ? 'You connected!' : 'Your friend connected', w === 1 ? 'Top joined to bottom.' : 'Left joined to right.');
    setStatus(won ? 'You won!' : 'You lost', won ? '' : 'cpu');
    play(won ? 'win' : 'lose', 0.1);
    return;
  }
  const how = resigned ? (vsCpu() ? 'The computer wins this one.' : colour(3 - w) + ' resigned.') : w === 1 ? 'Top joined to bottom.' : 'Left joined to right.';
  if (vsCpu()) {
    const won = w === me;
    score.add(won ? 'win' : 'lose');
    showResult(won ? 'win' : 'lose', won ? 'You connected!' : resigned ? 'You resigned' : 'The computer connected', how);
    setStatus(won ? 'You win!' : resigned ? 'You resigned' : 'The computer wins', won ? '' : 'cpu');
    play(won ? 'win' : 'lose', 0.1);
    offerReview(reviewGame);
  } else { showResult('win', colour(w) + ' wins!', how); setStatus(colour(w) + ' wins!', ''); play('win', 0.1); }
  track('game_end', { game: 'hex', size: n, resigned, ...(vsCpu() ? { result: w === me ? 'win' : 'lose', level: getLevel() } : { result: w === 1 ? 'win' : 'lose', mode: 'friend' }) });
}
// The game for the post-game review (review.js): your moves with the position before each, as rows of . g b
// (black, white), ' b' when white is to move. A swap isn't a stone placed, so it isn't graded.
const reviewGame = () => {
  const text = (b, side) => Array.from({ length: n }, (_, r) => b.slice(r * n, r * n + n).map((v) => '.gb'[v]).join('')).join('/') + (side === 2 ? ' b' : '');
  const name = (i) => 'abcdefghijk'[i % n] + (Math.floor(i / n) + 1);
  return { game: 'hex', board: 'hex', me, plies: history.map((h, k) => ({ position: text(h.B, h.turn), side: h.turn, move: name(k + 1 < history.length ? history[k + 1].last : last), swap: h.swap })).filter((p) => !p.swap) };
};
async function resign() {
  if (over || !started || onlineOn) return;
  const g = gameNo;
  if (!(await askCard({ title: 'Resign this game?', text: vsCpu() ? 'It will count as a loss.' : colour(turn) + ' gives up and ' + colour(3 - turn) + ' wins.', yes: 'Resign', no: 'Keep playing', focusNo: true }))) return;
  if (over || g !== gameNo) return;
  gameNo++; stopThinking(); stopAnimations(); busy = false;   // you can resign while the computer thinks
  finish(vsCpu() ? 3 - me : 3 - turn, true);
}
function newGame() {
  gameNo++; stopThinking();
  stopAnimations();
  hint.reset(); hideReview();
  B = new Array(n * n).fill(0); turn = 1; history = []; over = false; busy = false; started = false; last = -1; winPath = null;
  me = movesFirst(getSide()) ? 1 : 2;
  $('result').hidden = true;
  paintSides();
  render();
  setStatus(statusText(), cpuTurnNow() ? 'cpu' : '');
  if (cpuTurnNow()) cpuTurn();
}
// a click from the keyboard (detail 0) places straight away; a tap may ask for a second tap first
svg.addEventListener('click', (e) => { const h = e.target.closest('.hx'); if (!h || !humanTurn()) return; const i = Number(h.dataset.i); if (!B[i] && (e.detail === 0 || tap2.ok(i, h, turn))) put(i); });
svg.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key], h0 = e.target.closest('.hx');
  if (!step || !h0 || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  const i = Number(h0.dataset.i), r = Math.min(n - 1, Math.max(0, Math.floor(i / n) + step[0])), c = Math.min(n - 1, Math.max(0, i % n + step[1]));
  h0.setAttribute('tabindex', '-1');
  cursor = r * n + c;
  const to = cellEl(cursor); to.setAttribute('tabindex', '0'); to.focus();
});
svg.addEventListener('keydown', (e) => { const h = e.target.closest('.hx'); if (h && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); h.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
document.querySelector('[data-hsize]').parentElement.classList.add('online-hide');
document.querySelector('[data-hsize]').parentElement.previousElementSibling.classList.add('online-hide');
document.querySelectorAll('[data-hsize]').forEach((b) => {
  b.setAttribute('aria-pressed', String(Number(b.dataset.hsize) === n));
  b.addEventListener('click', async () => { if (busy || Number(b.dataset.hsize) === n || !(await confirmNewGame())) return; n = Number(b.dataset.hsize); store.set(SIZE_KEY, n); document.querySelectorAll('[data-hsize]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.hsize) === n))); newGame(); });
});
$('new-game').addEventListener('click', async () => { if (!onlineOn && (await confirmNewGame())) newGame(); });
$('new-game').classList.add('online-hide');
// works as soon as it shows, even while the first stone is still popping in
swapBtn.addEventListener('click', () => { if (!busy && canSwap() && (onlineOn ? ol.myTurn() : !cpuTurnNow())) { stopAnimations(); swap(); } });
undoBtn.addEventListener('click', () => {
  if (busy || over || onlineOn || !history.length) return;
  // vs the computer, take back your move and its reply
  let h = history.pop();
  while (vsCpu() && h.turn !== me && history.length) h = history.pop();
  if (vsCpu() && h.turn !== me) { history.push(h); return; }
  B = h.B; turn = h.turn; last = h.last; winPath = null;
  play('card');
  render();
  setStatus(statusText(), !vsCpu() && turn === 2 ? 'cpu' : '');
});
undoBtn.classList.add('online-hide');
resignBtn.classList.add('online-hide');
resignBtn.addEventListener('click', resign);
document.querySelector('[data-hswap]').parentElement.classList.add('online-hide');
document.querySelector('[data-hswap]').parentElement.previousElementSibling.classList.add('online-hide');
document.querySelectorAll('[data-hswap]').forEach((b) => {
  const paint = () => document.querySelectorAll('[data-hswap]').forEach((x) => x.setAttribute('aria-pressed', String((x.dataset.hswap === 'on') === swapRule)));
  paint();
  b.addEventListener('click', async () => { if (busy || (b.dataset.hswap === 'on') === swapRule || !(await confirmNewGame())) return; swapRule = b.dataset.hswap === 'on'; store.set(SWAP_KEY, swapRule); paint(); newGame(); });
});
ol = online('hex', {
  reset: () => newGame(),
  apply: (t) => { if (t === 's') return swap(true); const i = Number(t); if (B[i] === 0) put(i, true); },
  seatName: (s) => (s === 0 ? 'Black (top to bottom)' : 'White (left to right)'),
  // the room carries the board size, plus 's' when the swap rule is on: '9' or '9s'
  variant: (v) => { if (v) { const k = parseInt(v, 10); if ([7, 9, 11].includes(k)) n = k; swapRule = /s$/.test(v); } return String(n) + (swapRule ? 's' : ''); },
  over: () => over,
  onlineChanged: (on) => { onlineOn = on; document.body.classList.toggle('online', on); render(); }
});
$('again').addEventListener('click', newGame);
newGame();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
