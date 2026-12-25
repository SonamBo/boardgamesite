// Four in a Row page: vs-computer mode (Easy/Medium/Hard) and the daily challenge.
import * as E from './c4-engine.js';
import { store, dateKey, yesterdayKey } from './site.js';
import { onProgressLoaded } from './store.js';
import { levelSwitch, opponentSwitch, record, sideSwitch, movesFirst, hintButton, askResume, askCard, confirmNewGame, modeName, gameInProgress, addHintCount, playAgain } from './game-ui.js';
import { think, stopThinking, hintMove } from './think.js';
import { play } from './sound.js';
import { track } from './firebase.js';
import { offerReview, hideReview } from './review.js';
import { columnLabels } from './board-labels.js';
import { online, roomInLink } from './online.js';

const $ = (id) => document.getElementById(id);
const boardEl = $('board');
// positions before each move, for Undo (vs the computer it takes back your move and its reply)
let history = [];
const undoBtn = $('undo'), resignBtn = $('resign');
const statusEl = $('status');
const mode = (new URLSearchParams(location.search).get('mode') === 'daily' || location.hash === '#daily') ? 'daily' : 'classic';
window.addEventListener('hashchange', () => location.reload());

const SAVE = 'bgs-c4-game';
const MASCOT = {
  win: '/assets/img/fox-trophy.webp',
  lose: '/assets/img/fox-shrug.webp',
  draw: '/assets/img/fox-three.webp'
};

let board = E.emptyBoard();
let busy = false;        // computer thinking
let over = false;
let highlight = [];      // winning cells
let answerCell = -1;     // daily: where the right move would land
let lastDropped = -1;
let lastCell = -1;        // the last disc dropped, marked until the next one
let started = false;

// ---------- Board DOM ----------
const buttons = [];
for (let i = 0; i < E.ROWS * E.COLS; i++) {
  const c = i % E.COLS;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.col = String(c);
  btn.setAttribute('aria-label', 'Column ' + (c + 1));
  const disc = document.createElement('span');
  disc.className = 'disc';
  btn.appendChild(disc);
  boardEl.appendChild(btn);
  buttons.push(btn);
}
columnLabels(boardEl);
// Tab reaches one column; the left and right arrow keys move along the columns, Enter or Space drops.
let cursor = 3;
const stop = (c) => 35 + c;
buttons.forEach((b) => { b.tabIndex = -1; });
buttons[stop(cursor)].tabIndex = 0;
boardEl.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!step || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  buttons[stop(cursor)].tabIndex = -1;
  cursor = Math.min(6, Math.max(0, cursor + step));
  buttons[stop(cursor)].tabIndex = 0;
  buttons[stop(cursor)].focus();
});
boardEl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-col]');
  if (btn) onColumn(Number(btn.dataset.col));
});
boardEl.addEventListener('mouseover', (e) => {
  const btn = e.target.closest('button[data-col]');
  if (!btn) return;
  const c = btn.dataset.col;
  buttons.forEach((b) => b.classList.toggle('col-hover', b.dataset.col === c));
});
boardEl.addEventListener('mouseleave', () => buttons.forEach((b) => b.classList.remove('col-hover')));
// Keyboard: number keys 1–7 drop into that column, anywhere on the page except while typing in a field
document.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
  const n = Number(e.key);
  if (n >= 1 && n <= 7) { e.preventDefault(); onColumn(n - 1); }
});

function render() {
  boardEl.classList.toggle('hover-ok', !over && !busy);
  for (let i = 0; i < buttons.length; i++) {
    const v = board[i];
    const disc = buttons[i].firstChild;
    disc.className = 'disc' +
      (v === E.YOU ? ' p1' : v === E.CPU ? ' p2' : '') +
      (highlight.includes(i) ? ' win' : '') +
      (i === answerCell ? ' answer' : '') +
      (i === lastDropped ? ' drop' : '') +
      (i === lastCell && !highlight.includes(i) ? ' last' : '');
    // not disabled, so a keyboard player keeps their place while the computer thinks
    buttons[i].setAttribute('aria-disabled', String(over || busy || E.lowestRow(board, i % E.COLS) < 0));
  }
  lastDropped = -1;
  resignBtn.disabled = mode !== 'classic' || over || !started || onlineOn;
  undoBtn.disabled = mode !== 'classic' || busy || over || onlineOn || !(friend() ? history.length : history.some((h) => h.turn === E.YOU));
}

function setStatus(text, kind) {
  statusEl.textContent = text;
  statusEl.className = 'status' + (kind ? ' ' + kind : '');
}

function showResult(kind, text, sub) {
  $('result').hidden = false;
  $('result-img').src = MASCOT[kind];
  $('result-text').textContent = text;
  $('result-sub').textContent = sub || '';
  addHintCount($('result-sub'));
  $('result-sub').hidden = !$('result-sub').textContent;
}

function drop(c, p) {
  const r = E.lowestRow(board, c);
  board = E.place(board, c, p);
  lastDropped = lastCell = r * E.COLS + c;
  play('drop');
}

// ---------- Classic: vs computer ----------
const getLevel = mode === 'classic' ? levelSwitch('c4', () => newGame()) : () => 'medium';   // a new level starts a new game (it asks first)
const getOpp = mode === 'classic' ? opponentSwitch('c4', () => newGame()) : () => 'cpu';
const friend = () => getOpp() === 'friend';
// Against the computer you drop first, second, or either at random. You always play black.
const getSide = mode === 'classic' ? sideSwitch('c4', ['first', 'second', 'random'], () => newGame()) : () => 'first';
// Show hint: Easy and Medium, against the computer
const hint = hintButton({
  shown: () => mode === 'classic' && !friend() && !onlineOn && ['easy', 'medium'].includes(getLevel()),
  find: () => {
    if (over || busy || turn !== E.YOU) return null;
    const pos = board;   // worked out in the background (think.js); dropped if a disc falls meanwhile
    return hintMove('c4', [pos, 'hint', E.YOU]).then((c) => (board === pos ? [buttons[E.lowestRow(board, c) * E.COLS + c]] : null));
  }
});
let turn = E.YOU;                       // whose disc drops next (2-player mode: Player 1 = black, Player 2 = white)
let gameId = 0, earlier = false;      // earlier: resumed from an old save whose first moves aren't known
let onlineOn = roomInLink && mode === 'classic', ol = null;
// Win / loss / draw record against the computer (bgs-c4-score), in the same format as the other games
const rec = mode === 'classic' ? record('c4') : null;
// An account's saved progress arrived after sign-in: show the daily streak (the record updates itself).
onProgressLoaded(() => {
  if (mode === 'classic') return;
  const d = store.get('bgs-daily', null);
  renderStreak(d && (d.lastSolved === today || d.lastSolved === yesterdayKey()) ? d : null);
});
function setTurn(who) {
  $('row-you').classList.toggle('turn-you', who === 'you');
  $('row-cpu').classList.toggle('turn-cpu', who === 'cpu');
}
// the column each move so far went into
const columns = () => history.map((h, k) => (k + 1 < history.length ? history[k + 1].board : board).findIndex((v, i) => v !== h.board[i]) % E.COLS);
// The game is saved with its moves, so Undo and the review still cover all of it after a refresh.
const saveGame = (toMove) => onlineOn || store.set(SAVE, { board, toMove, mode: getOpp(), side: getSide(), moves: earlier ? null : columns() });
const clearGame = () => store.set(SAVE, null);

function finishClassic(result, resigned = false) {
  over = true;
  clearGame();
  setTurn(null);
  if (onlineOn) {
    // result is from black's side; black is seat 0
    const mine = result === 'draw' ? 'draw' : (result === 'win') === (ol.mySeat() === 0) ? 'win' : 'lose';
    setStatus(mine === 'win' ? 'You win!' : mine === 'lose' ? 'Your friend wins' : 'It’s a draw', mine === 'lose' ? 'cpu' : 'neutral');
    showResult(mine, mine === 'win' ? 'You win!' : mine === 'lose' ? 'Your friend wins' : 'It’s a draw', mine === 'draw' ? 'The board is full.' : 'Good game.');
    play(mine === 'lose' ? 'lose' : 'win');
    return;
  }
  if (friend()) {
    // result is from Player 1's side
    if (result === 'draw') { setStatus('It’s a draw', 'neutral'); showResult('draw', 'It’s a draw', 'The board is full.'); }
    else {
      const winner = result === 'win' ? 'Player 1' : 'Player 2';
      setStatus(winner + ' wins!', result === 'win' ? '' : 'cpu');
      showResult('win', winner + ' wins!', resigned ? nameOf(turn) + ' resigned.' : 'Nicely played. New game?');
    }
    play(result === 'draw' ? 'draw' : 'win');
    track('game_end', { game: 'four_in_a_row', result, mode: 'friend' });
    return;
  }
  if (result === 'win') { setStatus('You win!'); showResult('win', 'You win!', 'Nicely played.'); }
  if (result === 'lose') { setStatus(resigned ? 'You resigned' : 'Computer wins', 'cpu'); showResult('lose', resigned ? 'You resigned' : 'Computer wins', 'Have another go?'); }
  if (result === 'draw') { setStatus('It’s a draw', 'neutral'); showResult('draw', 'It’s a draw', 'The board is full.'); }
  play(result);
  rec.add(result);
  track('game_end', { game: 'four_in_a_row', result, level: getLevel() });
  offerReview(reviewGame);
}
// The game for the post-game review (review.js): each move (its column, 1–7) with the position before it, as
// text (6 rows of . g b, top first). You are always black against the computer.
const asText = (b) => [0, 1, 2, 3, 4, 5].map((r) => b.slice(r * 7, r * 7 + 7).map((v) => (v === E.YOU ? 'g' : v === E.CPU ? 'b' : '.')).join('')).join('/');
const reviewGame = () => ({
  // the lesson board won't show a finished line, so a won game opens on the position before the last drop
  game: 'c4', board: 'c4', me: E.YOU, final: E.findLine(board, E.YOU) || E.findLine(board, E.CPU) ? null : asText(board),
  plies: history.map((h, k) => {
    const after = k + 1 < history.length ? history[k + 1].board : board;
    const cell = after.findIndex((v, i) => v !== h.board[i]);
    return { position: asText(h.board), side: h.turn, move: String((cell % 7) + 1) };
  })
});
function startComputerTurn() {
  busy = true;
  turn = E.CPU;
  setTurn('cpu');
  setStatus('Computer is thinking…', 'cpu');
  render();
  const id = gameId;
  think('c4', [board, getLevel(), E.CPU], { forced: E.validCols(board).length === 1 }).then((c) => { if (id === gameId && busy && !over) computerMove(c); });
}
function computerMove(c) {
  history.push({ board: board.slice(), turn: E.CPU });
  drop(c, E.CPU);
  busy = false;
  const cpuLine = E.findLine(board, E.CPU);
  if (cpuLine) { highlight = cpuLine; finishClassic('lose'); }
  else if (E.isFull(board)) finishClassic('draw');
  else { turn = E.YOU; saveGame(E.YOU); setTurn('you'); setStatus('Your turn'); }
  render();
}
const nameOf = (p) => (p === E.YOU ? 'Player 1' : 'Player 2');
function classicMove(c, remote = false) {
  if (!started) { started = true; track('game_start', { game: 'four_in_a_row', mode: 'classic', level: friend() ? 'friend' : getLevel() }); }
  const me = friend() || onlineOn ? turn : E.YOU;
  history.push({ board: board.slice(), turn: me });
  drop(c, me);
  const line = E.findLine(board, me);
  if (onlineOn && !remote) ol.send(String(c), me === E.YOU ? 1 : 0, !!line || E.isFull(board));
  if (line) { highlight = line; finishClassic(me === E.YOU ? 'win' : 'lose'); render(); return; }
  if (E.isFull(board)) { finishClassic('draw'); render(); return; }
  if (onlineOn) {
    turn = me === E.YOU ? E.CPU : E.YOU;
    setTurn(turn === E.YOU ? 'you' : 'cpu');
    setStatus(ol.myTurn() ? 'Your turn' : 'Waiting for your friend', ol.myTurn() ? '' : 'cpu');
    render();
    return;
  }
  if (friend()) {
    turn = me === E.YOU ? E.CPU : E.YOU;
    saveGame(turn);
    setTurn(turn === E.YOU ? 'you' : 'cpu');
    setStatus(nameOf(turn) + '’s turn', turn === E.CPU ? 'cpu' : '');
    render();
    return;
  }
  saveGame(E.CPU);
  startComputerTurn();
}
function newGame() {
  gameId++; earlier = false;
  stopThinking();
  hint.reset();
  board = E.emptyBoard(); lastCell = -1;
  history = []; hideReview();
  over = false; busy = false; highlight = []; started = false; turn = E.YOU;
  clearGame();
  $('result').hidden = true;
  if (!friend() && !onlineOn && !movesFirst(getSide())) { startComputerTurn(); return; }   // the computer drops first
  setTurn('you');
  setStatus(friend() ? 'Player 1’s turn' : 'Your turn' + (getSide() === 'random' && !onlineOn ? ': you go first this time' : ''));
  render();
}
// Pick up an unfinished game after a refresh or a return visit.
function resumeClassic() {
  const g = store.get(SAVE, null);
  if (!g || !Array.isArray(g.board) || g.board.length !== E.ROWS * E.COLS) return false;
  if (!g.board.some(Boolean) || E.findLine(g.board, E.YOU) || E.findLine(g.board, E.CPU) || E.isFull(g.board)) return false;
  if ((g.mode || 'cpu') !== getOpp()) return false;
  // a game against the computer reopens only with the same First / Second / Random choice
  if (getOpp() === 'cpu' && (g.side || 'first') !== getSide()) return false;
  board = g.board; lastCell = -1;
  history = [];
  // play the saved moves again, for Undo and the review (a game saved before moves were kept has none)
  if (Array.isArray(g.moves)) {
    let b = E.emptyBoard(), p = getOpp() === 'cpu' && g.moves.length % 2 === (g.toMove === E.YOU ? 1 : 0) ? E.CPU : E.YOU, at = -1;
    const past = [];
    for (const c of g.moves) {
      const r = c >= 0 && c < E.COLS ? E.lowestRow(b, c) : -1;
      if (r < 0) break;
      past.push({ board: b, turn: p });
      at = r * E.COLS + c;
      b = E.place(b, c, p);
      p = 3 - p;
    }
    if (b.join() === board.join()) { history = past; lastCell = at; }
  }
  earlier = !history.length;
  over = false; highlight = []; started = true;
  turn = g.toMove === E.CPU ? E.CPU : E.YOU;
  $('result').hidden = true;
  busy = true; render();   // the saved game shows behind the question (and the number keys wait)
  const order = { first: 'you go first', second: 'you go second', random: 'random order' }[getSide()];
  askResume(modeName(friend(), getLevel(), friend() ? '' : order), { level: true }).then((ok) => {
    busy = false;
    if (!ok) return newGame();
    if (friend()) {
      setTurn(turn === E.YOU ? 'you' : 'cpu');
      setStatus(nameOf(turn) + '’s turn', turn === E.CPU ? 'cpu' : '');
      return render();
    }
    if (turn === E.CPU) return startComputerTurn();
    setTurn('you');
    setStatus('Your turn');
    render();
  });
  return true;
}

// ---------- Daily challenge ----------
const today = dateKey();
const puzzle = mode === 'daily' ? E.dailyPuzzle(today) : null;
function renderStreak(d) {
  $('daily-streak').textContent = d && d.streak > 0 ? d.streak + (d.streak === 1 ? ' day' : ' days') : '0 days';
}
function dailyMove(c, restoring) {
  const right = c === puzzle.answer;
  if (restoring) board = E.place(board, c, E.YOU);
  else drop(c, E.YOU);
  over = true;
  if (right) {
    highlight = E.findLine(board, E.YOU) || [];
    setStatus('Solved!');
  } else {
    const r = E.lowestRow(board, puzzle.answer);
    answerCell = r >= 0 ? r * E.COLS + puzzle.answer : -1;
    setStatus('Not this time', 'neutral');
  }
  let d = store.get('bgs-daily', null);
  if (!restoring) {
    const streak = right ? ((d && d.lastSolved === yesterdayKey()) ? d.streak + 1 : 1) : 0;
    d = { date: today, solved: right, col: c, streak, lastSolved: right ? today : (d && d.lastSolved) || null };
    store.set('bgs-daily', d);
    play(right ? 'win' : 'lose', 0.15);
    track('daily_attempt', { game: 'four_in_a_row', solved: right });
  }
  renderStreak(d);
  showResult(right ? 'win' : 'lose',
    right ? 'Solved!' : 'Not quite',
    right ? 'Come back tomorrow for a new one.' : 'The winning move was column ' + (puzzle.answer + 1) + ' (circled). New puzzle at midnight.');
  render();
}

// ---------- Input ----------
function onColumn(c) {
  if (over || busy || E.lowestRow(board, c) < 0) return;
  if (onlineOn && !ol.myTurn()) return;
  if (mode === 'daily') dailyMove(c, false);
  else classicMove(c);
}

// ---------- Start ----------
document.querySelectorAll('[data-mode-link]').forEach((a) => {
  if (a.dataset.modeLink === mode) a.setAttribute('aria-current', 'page');
});
if (mode === 'daily') {
  document.querySelectorAll('#site-nav a').forEach((a) => {
    if (a.getAttribute('href') === '/') a.removeAttribute('aria-current');
    if (a.getAttribute('href') === '/play/four-in-a-row?mode=daily') a.setAttribute('aria-current', 'page');
  });
  document.title = 'Daily Challenge – Four in a Row | BoardGameSite';
  $('classic-panel').hidden = true;
  $('level-box').hidden = true;
  $('daily-panel').hidden = false;
  $('new-game').hidden = true;
  undoBtn.closest('.peg-tools').hidden = true;
  $('board-title').textContent = 'Daily challenge';
  $('board-hint').textContent = 'Black to move. One move wins — you get one try.';
  board = puzzle.board.slice();
  const saved = store.get('bgs-daily', null);
  renderStreak(saved && (saved.lastSolved === today || saved.lastSolved === yesterdayKey()) ? saved : null);
  if (saved && saved.date === today) dailyMove(saved.col, true);
  else { setStatus('Find the winning move'); render(); }
} else {
  $('new-game').addEventListener('click', async () => { if (!onlineOn && (await confirmNewGame())) newGame(); });
  resignBtn.addEventListener('click', async () => {
    if (over || !started || onlineOn) return;
    const id = gameId;
    if (!(await askCard({ title: 'Resign this game?', text: friend() ? '' : 'It will count as a loss.', yes: 'Resign', no: 'Keep playing', focusNo: true })) || id !== gameId || over) return;
    gameId++; stopThinking(); busy = false;
    finishClassic(friend() && turn === E.CPU ? 'win' : 'lose', true);
    render();
  });
  resignBtn.classList.add('online-hide');
  undoBtn.addEventListener('click', () => {
    if (busy || over || onlineOn || !history.length) return;
    // vs the computer, take back your move and its reply
    let h = history.pop();
    while (!friend() && h.turn !== E.YOU && history.length) h = history.pop();
    if (!friend() && h.turn !== E.YOU) { history.push(h); return; }   // only the computer's opening drop is left
    board = h.board; turn = h.turn; highlight = []; lastCell = -1;
    play('card');
    // back to before your first move: no game to lose, so nothing to save or ask about
    started = earlier || (friend() ? history.length > 0 : history.some((x) => x.turn === E.YOU));
    if (started) saveGame(turn); else clearGame();
    setTurn(turn === E.YOU ? 'you' : 'cpu');
    setStatus(friend() ? nameOf(turn) + '’s turn' : 'Your turn', friend() && turn === E.CPU ? 'cpu' : '');
    render();
  });
  undoBtn.classList.add('online-hide');
  $('new-game').classList.add('online-hide');
  playAgain(() => { if (!onlineOn) newGame(); });
  ol = online('four-in-a-row', {
    reset: () => newGame(),
    apply: (t) => { const c = Number(t); if (E.lowestRow(board, c) >= 0) classicMove(c, true); },
    seatName: (s) => (s === 0 ? 'Black (first)' : 'White'),
    over: () => over,
    onlineChanged: (on) => { onlineOn = on; document.body.classList.toggle('online', on); render(); }
  });
  if (roomInLink || !resumeClassic()) newGame();
}
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
