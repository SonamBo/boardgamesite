// Five in a Row (Gomoku): take turns placing stones. First to make five in a row, in any direction, wins.
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, sideSwitch, movesFirst, animationSwitch, popIn, lightUp, animating, stopAnimations, hintButton, askResume, modeName, tapConfirm, gameInProgress, confirmNewGame, askCard } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { online, roomInLink } from './online.js';
import { lineAt } from './gomoku-ai.js';
import { think, stopThinking, hintMove } from './think.js';
import { offerReview, hideReview } from './review.js';
import { pointLabels } from './board-labels.js';

const $ = (id) => document.getElementById(id);
const N = 15, SAVE = 'bgs-gomoku-game';
const score = record('gomoku');
// a new level, opponent or side starts a new game (it asks first); the saved game goes too
const fresh = () => { store.set(SAVE, null); newGame(); };
const getLevel = levelSwitch('gomoku', fresh);
const getOpp = opponentSwitch('gomoku', fresh, { you: 'You', cpu: 'Computer', p1: 'Black', p2: 'White' });
const vsCpu = () => getOpp() === 'cpu';
// Against the computer you move first (black), second (white) or either at random.
const getSide = sideSwitch('gomoku', ['first', 'second', 'random'], fresh);
let me = 1;   // your colour against the computer in this game: 1 black (first), 2 white
const cpuTurnNow = () => vsCpu() && !onlineOn && turn !== me;
animationSwitch();
const tap2 = tapConfirm({ large: () => true });   // the board is always 15×15: tap once to preview, again to place
// Show hint: Easy and Medium, against the computer
const hint = hintButton({
  shown: () => vsCpu() && !onlineOn && getLevel() !== 'hard',
  find: () => {
    if (over || busy || cpuTurnNow()) return null;
    const n = B.filter(Boolean).length;   // worked out in the background; dropped if a stone was placed meanwhile
    return hintMove('gomoku', [B, me, 'hint']).then((i) => (B.filter(Boolean).length === n && !over ? [cells[i]] : null));
  }
});
// your stones so far (black plays the even moves of the history)
const myStones = () => (me === 1 ? Math.ceil(history.length / 2) : Math.floor(history.length / 2));
function paintSides() {
  if (!vsCpu() || onlineOn) return;
  document.querySelector('[data-name="p1"]').textContent = me === 1 ? 'You' : 'Computer';
  document.querySelector('[data-name="p2"]').textContent = me === 2 ? 'You' : 'Computer';
}
const colour = (p) => (p === 1 ? 'Black' : 'White');
const boardEl = $('gm-board'), resignBtn = $('resign');

let B, turn, over, busy, started, last, winLine, history, held = false, onlineOn = roomInLink, ol = null;
const cells = [];
for (let i = 0; i < N * N; i++) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'gm';
  b.addEventListener('click', (e) => place(i, e.detail === 0));
  boardEl.appendChild(b);
  cells.push(b);
}
pointLabels(boardEl);
const rc = (i) => [Math.floor(i / N), i % N];
// Tab reaches one point of the board; the arrow keys move between points
let cursor = (N * N - 1) / 2;
boardEl.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key], at = cells.indexOf(e.target);
  if (!step || at < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  const [r, c] = rc(at), y = Math.min(N - 1, Math.max(0, r + step[0])), x = Math.min(N - 1, Math.max(0, c + step[1]));
  cursor = y * N + x;
  cells[at].tabIndex = -1; cells[cursor].tabIndex = 0;
  cells[cursor].focus();
});

// The computer (and the win check) live in gomoku-ai.js; Hard thinks in the background (think.js).

function render() {
  cells.forEach((b, i) => {
    b.className = 'gm' + (B[i] === 1 ? ' p1' : B[i] === 2 ? ' p2' : '') + (i === last ? ' last' : '') + (winLine && winLine.includes(i) ? ' win' : '');
    const [r, c] = rc(i);
    b.setAttribute('aria-label', 'abcdefghijklmno'[c] + (N - r) + (B[i] ? (B[i] === 1 ? ', black stone' : ', white stone') : ', empty'));
    // not `disabled`: the arrow keys have to be able to cross a stone
    b.setAttribute('aria-disabled', String(over || !!B[i]));
    b.tabIndex = i === cursor ? 0 : -1;
  });
  // the faint stone under the pointer, the first tap and the hint are in the colour to move
  boardEl.dataset.turn = over ? '' : String(turn);
  boardEl.classList.toggle('won', !!winLine);
  boardEl.classList.toggle('wait', busy || (!onlineOn && cpuTurnNow()));
  resignBtn.disabled = over || !started || held;
  $('row-you').classList.toggle('turn-you', turn === 1 && !over);
  $('row-cpu').classList.toggle('turn-cpu', turn === 2 && !over);
  $('undo').disabled = !(vsCpu() ? myStones() : history.length) || busy || over || onlineOn;
}

// key: a click from the keyboard places straight away; a tap may ask for a second tap first
function place(i, key = false) {
  if (over || busy || animating() || B[i] || (onlineOn ? !ol.myTurn() : cpuTurnNow())) return;
  if (key || tap2.ok(i, cells[i], turn)) put(i);
}
function put(i, remote = false) {
  tap2.clear();
  if (!started) { started = true; track('game_start', { game: 'five-in-a-row', opponent: getOpp(), level: vsCpu() && !onlineOn ? getLevel() : 'friend' }); }
  history.push(i);
  B[i] = turn; last = i;
  play('place');
  const line = lineAt(B, i, turn);
  const full = B.every((x) => x);
  if (onlineOn && !remote) ol.send(String(i), 2 - turn, !!line || full);
  if (line) {
    winLine = line;
    finish(turn);
    // light up the five, from one end to the other
    lightUp(line.slice().sort((a, b) => a - b).map((k) => cells[k]), 90);
    return;
  }
  if (full) return finish(0);
  turn = 3 - turn;
  render();
  popIn(cells[i], 200);
  save();
  if (onlineOn) { setStatus(ol.myTurn() ? 'Your turn' : 'Waiting for your friend', ol.myTurn() ? '' : 'cpu'); return; }
  if (cpuTurnNow()) cpuTurn();
  else setStatus(turnText(), !vsCpu() && turn === 2 ? 'cpu' : '');
}
let turnNo = 0;   // a reply for an earlier turn (before New game or Undo) is dropped
function cpuTurn() {
  busy = true; render();
  setStatus('Computer is thinking…', 'cpu');
  const g = ++turnNo;
  think('gomoku', [B, 3 - me, getLevel()]).then((i) => { if (g !== turnNo) return; busy = false; if (!over) put(i); });
}
const turnText = () => (vsCpu() ? 'Your turn' : colour(turn) + '’s turn');

function finish(w, resigned = false) {
  over = true;
  render();
  store.set(SAVE, null);
  if (onlineOn) {
    const kind = !w ? 'draw' : w - 1 === ol.mySeat() ? 'win' : 'lose';
    showResult(kind, kind === 'draw' ? 'It’s a draw' : kind === 'win' ? 'Five in a row! You won' : 'Your friend made five in a row', history.length + ' stones played.');
    setStatus(kind === 'win' ? 'You won!' : kind === 'lose' ? 'You lost' : 'Draw', kind === 'lose' ? 'cpu' : '');
    play(kind === 'win' ? 'win' : 'lose', 0.1);
    return;
  }
  if (!w) { if (vsCpu()) score.add('draw'); showResult('draw', 'It’s a draw', 'The board is full.'); setStatus('Draw', 'neutral'); ended('draw'); return; }
  if (vsCpu()) {
    const won = w === me;
    score.add(won ? 'win' : 'lose');
    showResult(won ? 'win' : 'lose', won ? 'Five in a row! You won' : resigned ? 'You resigned' : 'The computer made five in a row', history.length + ' stones played.');
    setStatus(won ? 'You won!' : resigned ? 'You resigned' : 'The computer won', won ? '' : 'cpu');
    play(won ? 'win' : 'lose', 0.1);
  } else { showResult('win', colour(w) + ' wins!', resigned ? colour(3 - w) + ' resigned.' : 'Five in a row.'); setStatus(colour(w) + ' wins!'); play('win', 0.1); }
  ended(w === (vsCpu() ? me : 1) ? 'win' : 'lose', resigned);
}
function ended(result, resigned = false) {
  if (vsCpu()) offerReview(reviewGame);
  track('game_end', { game: 'five-in-a-row', result, resigned, stones: history.length, ...(vsCpu() ? { level: getLevel() } : { mode: 'friend' }) });
}
// The game for the post-game review (review.js): each move with the position before it, as rows of . g b
// (black, white), ' b' when white is to move. Points are named a1 (bottom left) to o15.
function reviewGame() {
  const b = new Array(N * N).fill('.');
  const plies = history.map((i, k) => {
    const side = k % 2 + 1;
    const position = Array.from({ length: N }, (_, r) => b.slice(r * N, r * N + N).join('')).join('/') + (side === 2 ? ' b' : '');
    b[i] = 'gb'[side - 1];
    return { position, side, move: 'abcdefghijklmno'[i % N] + (N - Math.floor(i / N)) };
  });
  return { game: 'gomoku', board: 'gomoku', me, plies };
}
async function resign() {
  if (over || !started || held || onlineOn) return;
  const stones = history;   // a new game or an undo makes a new list
  if (!(await askCard({ title: 'Resign this game?', text: vsCpu() ? 'It will count as a loss.' : colour(turn) + ' gives up and ' + colour(3 - turn) + ' wins.', yes: 'Resign', no: 'Keep playing', focusNo: true }))) return;
  if (over || stones !== history) return;
  turnNo++; stopThinking(); stopAnimations(); tap2.clear(); busy = false;   // you can resign while the computer thinks
  finish(vsCpu() ? 3 - me : 3 - turn, true);
}

function save() { if (started && !over && !onlineOn) store.set(SAVE, { opp: getOpp(), history, me, side: getSide() }); }
// moves: a game to pick up (after Undo or a return visit), played with your colour `side`;
// hold: show it and wait (a saved game, while the Resume / New game question is open)
function newGame(moves = [], side = 0, hold = false) {
  turnNo++; stopThinking();
  hint.reset(); hideReview();
  stopAnimations(); tap2.clear();
  B = new Array(N * N).fill(0); turn = 1; over = false; busy = false; started = false; last = -1; winLine = null; history = []; held = hold;
  me = side || (movesFirst(getSide()) ? 1 : 2);
  $('result').hidden = true;
  moves.forEach((i) => { B[i] = turn; turn = 3 - turn; history.push(i); last = i; });
  started = moves.length > 0;
  paintSides();
  if (hold) { busy = true; render(); return; }
  render();
  if (cpuTurnNow()) return cpuTurn();
  setStatus(moves.length ? turnText() : turnText() + ': place a stone anywhere', '');
}
$('undo').addEventListener('click', () => {
  if (!history.length || busy || over) return;
  // vs the computer, take back your move and its reply
  const h = history.slice(0, vsCpu() ? Math.max(0, history.length - 2) : history.length - 1);
  newGame(h, me); play('card'); save();
});
$('new-game').addEventListener('click', async () => { if (!held && !onlineOn && (await confirmNewGame())) fresh(); });
resignBtn.addEventListener('click', resign);
resignBtn.classList.add('online-hide');
$('new-game').classList.add('online-hide');
$('undo').classList.add('online-hide');
ol = online('five-in-a-row', {
  reset: () => newGame(),
  apply: (t) => { const i = Number(t); if (B[i] === 0) put(i, true); },
  seatName: (s) => (s === 0 ? 'Black (first)' : 'White'),
  over: () => over,
  onlineChanged: (on) => { onlineOn = on; document.body.classList.toggle('online', on); render(); }
});
$('again').addEventListener('click', () => newGame());
window.addEventListener('pagehide', save);
const g = roomInLink ? null : store.get(SAVE, null);
// a game against the computer reopens only with the same First / Second / Random choice
if (g && g.opp === getOpp() && Array.isArray(g.history) && g.history.length && (!vsCpu() || (g.side || 'first') === getSide())) {
  newGame(g.history, g.me === 2 ? 2 : 1, true);
  askResume(modeName(!vsCpu(), getLevel(), vsCpu() ? 'you play ' + (me === 1 ? 'black' : 'white') : ''), { level: true }).then((ok) => {
    busy = false; held = false;
    if (!ok) { store.set(SAVE, null); return newGame(); }
    render();
    if (cpuTurnNow()) return cpuTurn();
    setStatus(turnText(), '');
  });
} else newGame();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
