// Reversi page: against the computer, or two players taking turns on one device.
import * as E from './reversi-engine.js';
import { think, stopThinking, hintMove } from './think.js';
import { online, roomInLink } from './online.js';
import { setStatus, showResult, hideResult, setTurn, levelSwitch, record, opponentSwitch, sideSwitch, movesFirst, hintButton, moveHistory, askResume, modeName, gameInProgress, confirmNewGame, askCard, tapConfirm, animationSwitch, playAgain } from './game-ui.js';
import { track } from './firebase.js';
import { offerReview, hideReview } from './review.js';
import { squareLabels } from './board-labels.js';
import { store } from './site.js';
import { play } from './sound.js';

const SAVE = 'bgs-rv-game';
const saveGame = () => onlineOn || store.set(SAVE, { board, last, toMove: turn, mode: getOpp(), me, side: getSide() });
const clearGame = () => store.set(SAVE, null);
function placeSound(flips) {
  play('place');
  flips.slice(0, 12).forEach((_, k) => play('flip', 0.08 + k * 0.035));
}

const boardEl = document.getElementById('board');
const undoBtn = document.getElementById('undo'), resignBtn = document.getElementById('resign');
const FILES = 'abcdefgh';
const getLevel = levelSwitch('rv', () => newGame());   // a new level starts a new game (it asks first)
const rec = record('rv');
const getOpp = opponentSwitch('rv', () => newGame());
const friend = () => getOpp() === 'friend';
// Against the computer you move first (black), second (white) or either at random.
const getSide = sideSwitch('rv', ['first', 'second', 'random'], () => newGame());
let me = E.YOU;   // your colour against the computer in this game: black moves first
// Show hint: Easy and Medium, against the computer. Worked out in the background.
const hint = hintButton({
  shown: () => !friend() && !onlineOn && getLevel() !== 'hard',
  find: () => {
    if (!humanToMove() || friend()) return null;
    const b = board;   // dropped if a move was made, or a new game started, meanwhile
    return hintMove('reversi', [b, 'hint', me]).then((i) => (b === board && i >= 0 && !over ? [cells[i]] : null));
  }
});

// turn: E.YOU (black, moves first) or E.CPU (white). In 2-player mode these are Player 1 and Player 2.
// Against the computer, `me` is your colour and the computer plays -me.
let board, over, busy, last, started, turn;
let cpuTimer = 0;
// positions before each move, for Undo (vs the computer it takes back your move and its reply)
let history = [];
const snapshot = () => history.push({ board: board.slice(), turn, last });
let onlineOn = roomInLink, ol = null;
const friendish = () => friend() || onlineOn; // no computer turns
const nameOf = (side) => (side === E.YOU ? 'Player 1' : 'Player 2');
const humanToMove = () => !over && !busy && (onlineOn ? ol.myTurn() : friend() || turn === me);
const rowOf = (side) => (side === E.YOU ? 'you' : 'cpu');   // the players card has a black row and a white row
// Name the black and white rows for this game.
function paintSides() {
  if (friendish()) return;
  document.querySelector('[data-name="p1"]').textContent = me === E.YOU ? 'You' : 'Computer';
  document.querySelector('[data-name="p2"]').textContent = me === E.YOU ? 'Computer' : 'You';
  boardEl.setAttribute('aria-label', 'Reversi board. You play ' + (me === E.YOU ? 'black and move first.' : 'white and move second.'));
}

const cells = [];
for (let i = 0; i < 64; i++) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.i = String(i);
  btn.innerHTML = '<span></span>';
  boardEl.appendChild(btn);
  cells.push(btn);
}
squareLabels(boardEl, { top: 1, checks: false });
boardEl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-i]');
  // key: a click from the keyboard plays straight away; a tap may first show what the move flips
  if (btn) choose(Number(btn.dataset.i), e.detail === 0);
});
const tap2 = tapConfirm();   // on phones: tap once to see what flips, again to play
function choose(i, key) {
  if (!humanToMove() || !E.flipsFor(board, i, turn).length) return;
  if (key || tap2.ok(i, cells[i], turn === E.YOU ? 1 : 2)) { look(-1); return onSquare(i); }
  look(i);
  const n = E.flipsFor(board, i, turn).length;
  setStatus('Flips ' + n + (n === 1 ? ' disc' : ' discs') + ': tap again to play');
}
// Ring the discs a move at i would flip (-1: none): under the mouse, on the keyboard's square, or on the first tap.
function look(i) {
  const flips = i >= 0 && humanToMove() ? E.flipsFor(board, i, turn) : [];
  cells.forEach((c, k) => { c.classList.toggle('will', flips.includes(k)); c.classList.toggle('peek', k === i && flips.length > 0); });
}
boardEl.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') look(cells.indexOf(e.target.closest('button'))); });
boardEl.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') look(-1); });
boardEl.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) look(cells.indexOf(e.target)); });
boardEl.addEventListener('focusout', () => look(-1));
// Tab reaches one square; the arrow keys move between squares.
let cursor = 19;
boardEl.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key], from = cells.indexOf(e.target);
  if (!step || from < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  const r = Math.min(7, Math.max(0, (from >> 3) + step[0])), c = Math.min(7, Math.max(0, (from & 7) + step[1]));
  cells[from].tabIndex = -1;
  cursor = r * 8 + c;
  cells[cursor].tabIndex = 0;
  cells[cursor].focus();
});
// "Show moves": the rings on the squares where you can play. Off makes a harder game.
const DOTS = 'bgs-rv-moves';
(() => {
  const segs = document.querySelectorAll('[data-max-root] .panel > .seg');
  const last = segs[segs.length - 1];
  if (!last) return;
  const label = document.createElement('p'), seg = document.createElement('div');
  label.className = 'seg-label'; label.textContent = 'Show moves';
  seg.className = 'seg'; seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Show moves');
  seg.innerHTML = '<button type="button" data-moves="on">On</button><button type="button" data-moves="off">Off</button>';
  const paint = () => {
    const v = store.get(DOTS, 'on');
    seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.moves === v)));
    boardEl.classList.toggle('no-moves', v === 'off');
  };
  seg.addEventListener('click', (e) => { const b = e.target.closest('[data-moves]'); if (b) { store.set(DOTS, b.dataset.moves); paint(); } });
  last.after(label, seg);
  paint();
})();
animationSwitch();

// The score, always in view above the board.
const bar = document.createElement('div');
bar.className = 'rv-score';
bar.setAttribute('aria-hidden', 'true');   // the players card says it in words
bar.innerHTML = '<span class="rv-dot b"></span><b></b><div><i></i></div><b></b><span class="rv-dot w"></span>';
// A skipped turn is easy to miss in the status line, so it's also shown over the board for a moment.
const note = document.createElement('p');
note.className = 'rv-note';
note.hidden = true;
note.setAttribute('aria-hidden', 'true');
boardEl.parentElement.prepend(bar);
boardEl.after(note);
let noteTimer = 0;
function showNote(text) { clearTimeout(noteTimer); note.textContent = text; note.hidden = false; noteTimer = setTimeout(() => { note.hidden = true; }, 2200); }

// Turn the discs a move flipped, spreading out from the disc just placed. byRival: they keep a mark for a
// moment, so you can see what the other side's move did.
function turnOver(i, flips, byRival) {
  const r = i >> 3, c = i & 7;
  for (const k of flips) {
    const el = cells[k], far = Math.max(Math.abs((k >> 3) - r), Math.abs((k & 7) - c));
    el.classList.remove('turn', 'just');
    void el.offsetWidth;   // restart the animation if the same disc turned last time too
    el.style.setProperty('--wait', (far - 1) * 45 + 'ms');
    el.classList.add('turn');
    if (byRival) el.classList.add('just');
  }
}
const stopTurning = () => cells.forEach((c) => c.classList.remove('turn', 'just'));

const squareName = (i) => FILES[i & 7] + ((i >> 3) + 1);
// Moves so far, and a replay at the end: history holds the position before each move, so the position
// after k moves is history[k] (or the board itself). view: the position being replayed (null: the game).
let view = null;
const hist = moveHistory({ show: (k) => { view = k == null ? null : { board: history[k].board, last: history[k].last }; render(); } });

function render() {
  const shown = view ? view.board : board, shownLast = view ? view.last : last;
  const moves = new Set(humanToMove() ? E.legalMoves(board, turn) : []);
  const dotClass = 'move-dot' + (turn === E.CPU ? ' p2' : '');
  boardEl.classList.toggle('white', turn === E.CPU);
  for (let i = 0; i < 64; i++) {
    const v = shown[i];
    const btn = cells[i];
    const span = btn.firstChild;
    const cls = v === E.YOU ? 'disc you' : v === E.CPU ? 'disc cpu' : moves.has(i) ? dotClass : '';
    if (span.className !== cls) span.className = cls;
    btn.classList.toggle('last', i === shownLast);
    btn.classList.toggle('can', moves.has(i));
    // not `disabled`: the arrow keys have to be able to cross every square
    btn.setAttribute('aria-disabled', String(!moves.has(i)));
    btn.tabIndex = i === cursor ? 0 : -1;
    btn.setAttribute('aria-label', squareName(i) + ', ' + (v === E.YOU ? 'black' : v === E.CPU ? 'white' : moves.has(i) ? 'you can play here' : 'empty'));
  }
  undoBtn.disabled = busy || over || onlineOn || !(friend() ? history.length : history.some((h) => h.turn === me));
  resignBtn.disabled = over || !started || onlineOn;
  const c = E.count(shown), [nb, nw] = bar.querySelectorAll('b');
  nb.textContent = c.you; nw.textContent = c.cpu;
  bar.querySelector('i').style.width = 100 * c.you / (c.you + c.cpu) + '%';
  hist.set(history.map((h, k) => squareName(k + 1 < history.length ? history[k + 1].last : last)));
  document.getElementById('count-you').textContent = c.you + (c.you === 1 ? ' disc' : ' discs');
  document.getElementById('count-cpu').textContent = c.cpu + (c.cpu === 1 ? ' disc' : ' discs');
}

// how a game that stopped early ended: worth saying, as the board isn't full
const why = (c) => (!c.empty ? '' : !c.you || !c.cpu ? ' All the discs are one colour.' : ' Neither side can move.');
function finish() {
  over = true; busy = false;
  clearGame();
  setTurn(null);
  const c = E.count(board);
  const result = c.you > c.cpu ? 'win' : c.you < c.cpu ? 'lose' : 'draw';
  const line = c.you + '–' + c.cpu;
  if (onlineOn) {
    const mine = result === 'draw' ? 'draw' : (result === 'win') === (ol.mySeat() === 0) ? 'win' : 'lose';
    play(mine === 'lose' ? 'lose' : 'win', 0.4);
    setStatus(mine === 'win' ? 'You win ' + line : mine === 'lose' ? 'Your friend wins ' + line : 'It’s a draw', mine === 'lose' ? 'cpu' : '');
    showResult(mine, mine === 'win' ? 'You win!' : mine === 'lose' ? 'Your friend wins' : 'It’s a draw', 'Final score ' + line + ' (Black – White).' + why(c));
    render(); hist.end();
    return;
  }
  if (friend()) {
    play(result === 'draw' ? 'draw' : 'win', 0.4);
    if (result === 'draw') { setStatus('It’s a draw', 'neutral'); showResult('draw', 'It’s a draw', c.you + ' discs each.'); }
    else {
      const winner = result === 'win' ? 'Player 1' : 'Player 2';
      setStatus(winner + ' wins ' + line, result === 'win' ? '' : 'cpu');
      showResult('win', winner + ' wins!', 'Final score ' + line + '.' + why(c));
    }
    track('game_end', { game: 'reversi', result, mode: 'friend' });
    render(); hist.end();
    return;
  }
  // against the computer: your discs first
  const mine = me === E.YOU ? result : result === 'win' ? 'lose' : result === 'lose' ? 'win' : 'draw';
  const myLine = me === E.YOU ? line : c.cpu + '–' + c.you;
  play(mine, 0.4);
  if (mine === 'win') { setStatus('You win ' + myLine); showResult('win', 'You win!', 'Final score ' + myLine + '.' + why(c)); }
  if (mine === 'lose') { setStatus('Computer wins ' + myLine, 'cpu'); showResult('lose', 'Computer wins', 'Final score ' + myLine + '.' + why(c)); }
  if (mine === 'draw') { setStatus('It’s a draw', 'neutral'); showResult('draw', 'It’s a draw', c.you + ' discs each.'); }
  rec.add(mine);
  track('game_end', { game: 'reversi', result: mine, level: getLevel() });
  offerReview(reviewGame);
  render(); hist.end();
}
async function resign() {
  if (over || !started || onlineOn) return;
  const id = gameId;
  if (!(await askCard({ title: 'Resign this game?', text: friend() ? '' : 'It will count as a loss.', yes: 'Resign', no: 'Keep playing', focusNo: true }))) return;
  if (over || id !== gameId) return;
  clearTimeout(cpuTimer); stopThinking(); gameId++;   // you can resign while the computer thinks
  over = true; busy = false;
  clearGame(); setTurn(null); tap2.clear(); look(-1);
  if (friend()) {
    const winner = nameOf(-turn);
    play('win', 0.2);
    setStatus(winner + ' wins!', turn === E.YOU ? 'cpu' : '');
    showResult('win', winner + ' wins!', '');
    track('game_end', { game: 'reversi', result: turn === E.YOU ? 'lose' : 'win', mode: 'friend', resigned: true });
  } else {
    play('lose', 0.2);
    setStatus('You resigned', 'cpu');
    showResult('lose', 'You resigned', '');
    rec.add('lose');
    track('game_end', { game: 'reversi', result: 'lose', level: getLevel(), resigned: true });
    offerReview(reviewGame);
  }
  render(); hist.end();
}
// The game for the post-game review (review.js): each move with the position before it, as text
// (rows of . g b, top first: g is black, who moves first, and b white; ' b' when white is to move).
const asText = (b, side) => [0, 1, 2, 3, 4, 5, 6, 7].map((r) => b.slice(r * 8, r * 8 + 8).map((v) => (v === E.YOU ? 'g' : v === E.CPU ? 'b' : '.')).join('')).join('/') + (side === E.CPU ? ' b' : '');
const reviewGame = () => ({
  game: 'reversi', board: 'reversi', me, final: asText(board, E.YOU),
  plies: history.map((h, k) => ({ position: asText(h.board, h.turn), side: h.turn, move: squareName(k + 1 < history.length ? history[k + 1].last : last) }))
});

function onSquare(i, remote = false) {
  if ((!remote && !humanToMove()) || !E.flipsFor(board, i, turn).length) return;
  if (!started) { started = true; track('game_start', { game: 'reversi', level: friend() ? 'friend' : getLevel() }); }
  snapshot();
  const r = E.play(board, i, turn);
  placeSound(r.flips);
  board = r.board;
  last = i;
  tap2.clear();
  turnOver(i, r.flips, remote);
  afterMove(-turn);
  if (onlineOn && !remote) ol.send(String(i), turn === E.YOU ? 0 : 1, E.isOver(board));
  if (onlineOn && !over) setStatus(ol.myTurn() ? 'Your turn' : 'Waiting for your friend', ol.myTurn() ? '' : 'cpu');
}

// Hand the turn to `next`, handling passes and the end of the game.
function afterMove(next) {
  if (E.isOver(board)) return finish();
  if (!E.legalMoves(board, next).length) {
    // `next` must pass; the same side plays again.
    const mover = -next;
    turn = mover;
    saveGame();
    const passer = friendish() ? nameOf(next) + ' has no move.' : next !== me ? 'Computer has no move.' : 'You have no move.';
    if (!friendish() && mover !== me) {
      setStatus(passer + ' Computer plays again', 'cpu');
      showNote(passer + ' Computer plays again');
      busy = true;
      setTurn(rowOf(mover));
      render();
      cpuTimer = setTimeout(computerMove, 1500);
      return;
    }
    busy = false;
    setTurn(rowOf(mover));
    const said = passer + ' ' + (friendish() ? nameOf(mover) + ' again' : 'Your turn again');
    setStatus(said, friendish() && mover === E.CPU ? 'cpu' : '');
    showNote(said);
    render();
    return;
  }
  turn = next;
  saveGame();
  if (!friendish() && turn !== me) {
    busy = true;
    setTurn(rowOf(turn));
    setStatus('Computer is thinking…', 'cpu');
    render();
    cpuTimer = setTimeout(computerMove, 0);
    return;
  }
  busy = false;
  setTurn(rowOf(turn));
  setStatus(friend() ? nameOf(turn) + '’s turn' : 'Your turn', friend() && turn === E.CPU ? 'cpu' : '');
  render();
}

async function computerMove() {
  const forced = E.legalMoves(board, -me).length === 1;
  const m = await think('reversi', [board, getLevel(), -me], { forced });
  busy = false;
  if (m < 0) return afterMove(me);
  snapshot();
  const r = E.play(board, m, -me);
  placeSound(r.flips);
  board = r.board;
  last = m;
  turnOver(m, r.flips, true);
  afterMove(me);
}

let gameId = 0, resumed = false;   // resumed: picked up from an earlier visit, so its first moves aren't in history
function newGame() {
  gameId++; resumed = false;
  clearTimeout(cpuTimer); stopThinking();
  hint.reset(); tap2.clear(); look(-1); stopTurning(); note.hidden = true;
  board = E.startBoard();
  history = []; view = null; hist.reset(); hideReview();
  over = false; busy = false; last = -1; started = false; turn = E.YOU;   // black moves first
  me = movesFirst(getSide()) ? E.YOU : E.CPU;
  clearGame();
  hideResult();
  paintSides();
  if (!friendish() && me !== E.YOU) {
    // the computer opens
    busy = true; setTurn('you'); setStatus('Computer is thinking…', 'cpu'); render();
    cpuTimer = setTimeout(computerMove, 0);
    return;
  }
  setTurn('you');
  setStatus(friend() ? 'Player 1’s turn' : 'Your turn' + (getSide() === 'random' && !onlineOn ? ': you move first this time' : ''));
  render();
}

// Pick up an unfinished game after a refresh or a return visit.
function resume() {
  const g = store.get(SAVE, null);
  if (!g || !Array.isArray(g.board) || g.board.length !== 64 || E.isOver(g.board)) return false;
  if ((g.mode || 'cpu') !== getOpp()) return false;
  // a game against the computer reopens only with the same First / Second / Random choice
  if (getOpp() === 'cpu' && (g.side || 'first') !== getSide()) return false;
  me = g.me === E.CPU ? E.CPU : E.YOU;
  paintSides();
  board = g.board;
  last = typeof g.last === 'number' ? g.last : -1;
  over = false; busy = false; started = true; resumed = true;
  hideResult();
  const next = g.toMove === E.CPU ? E.CPU : E.YOU;
  turn = next; busy = true; render();   // the saved game shows behind the question
  askResume(modeName(friend(), getLevel(), friend() ? '' : 'you play ' + (me === E.YOU ? 'black' : 'white')), { level: true }).then((ok) => {
    busy = false;
    if (!ok) return newGame();
    // afterMove(next) hands the turn to `next` (or handles a pass).
    afterMove(next);
  });
  return true;
}

document.getElementById('new-game').addEventListener('click', async () => { if (!onlineOn && (await confirmNewGame())) newGame(); });
playAgain(() => { if (!onlineOn) newGame(); });
resignBtn.addEventListener('click', resign);
resignBtn.classList.add('online-hide');
undoBtn.addEventListener('click', () => {
  if (busy || over || onlineOn || !history.length) return;
  // vs the computer, take back your move and its reply
  let h = history.pop();
  while (!friend() && h.turn !== me && history.length) h = history.pop();
  if (!friend() && h.turn !== me) { history.push(h); return; }
  board = h.board; turn = h.turn; last = h.last;
  // back to before your first move: no game to lose, so nothing to save or ask about
  started = resumed || history.some((x) => friend() || x.turn === me);
  tap2.clear(); look(-1); stopTurning(); note.hidden = true;
  play('card');
  if (started) saveGame(); else clearGame();
  setTurn(rowOf(turn));
  setStatus(friend() ? nameOf(turn) + '’s turn' : 'Your turn', friend() && turn === E.CPU ? 'cpu' : '');
  render();
});
undoBtn.classList.add('online-hide');
document.getElementById('new-game').classList.add('online-hide');
ol = online('reversi', {
  reset: () => newGame(),
  apply: (t) => onSquare(Number(t), true),
  seatName: (s) => (s === 0 ? 'Black (first)' : 'White'),
  over: () => over,
  onlineChanged: (on) => { onlineOn = on; document.body.classList.toggle('online', on); render(); }
});
if (roomInLink || !resume()) newGame();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
