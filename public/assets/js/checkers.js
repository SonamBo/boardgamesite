// The page for Checkers, Russian Checkers and Brazilian Checkers. The board's data-rules says which one:
//   (none)     checkers-engine.js: American rules, black moves first
//   russian    russian-checkers-engine.js: flying kings, men capturing backwards; gold plays White's part, first
//   brazilian  brazilian-checkers-engine.js: the same with the law of the majority and no crowning mid-capture
import { think, stopThinking, hintMove } from './think.js';
import { setStatus, showResult, hideResult, setTurn, levelSwitch, record, opponentSwitch, sideSwitch, animationSwitch, moveQueue, slide, fadeOut, showCaptures, hintButton, moveHistory, askResume, askCard, confirmNewGame, modeName, gameInProgress, playAgain } from './game-ui.js';
import { track } from './firebase.js';
import { store } from './site.js';
import { play } from './sound.js';
import { online, roomInLink } from './online.js';
import { ladder } from './ladder.js';
import { offerReview, hideReview } from './review.js';
import { squareLabels } from './board-labels.js';
import { shake } from './solo.js';

const RULES = document.getElementById('board')?.dataset.rules || 'american';
const US = RULES === 'american', BR = RULES === 'brazilian';
const E = US ? await import('./checkers-engine.js') : BR ? await import('./brazilian-checkers-engine.js') : await import('./russian-checkers-engine.js');
const GAME = US ? 'checkers' : BR ? 'brazilian-checkers' : 'russian-checkers';
const KEY = US ? 'ck' : BR ? 'bck' : 'rck';   // the stored level, record, opponent and side
const FIRST = US ? E.CPU : E.YOU;             // who moves first: black in the American rules, gold in the others

// every move this game, for the post-game review (squares named a1–h8, gold moves up from rank 1)
let gameLog = [];
const SQ = (i) => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8));
const logMove = (b, side, m) => gameLog.push({ position: b.slice(), side, move: m.path.map(SQ).join('-') });

const SAVE = `bgs-${KEY}-game`;

const boardEl = document.getElementById('board');
const undoBtn = document.getElementById('undo');
const resignBtn = document.getElementById('resign');
const FILES = 'abcdefgh';
const CROWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18l-1.6-10.5-4.6 4.2L12 4.5 9.2 11.7 4.6 7.5z"/></svg>';
// Draw rules: only kings moving and nothing captured for 40 moves each (American), 15 (Russian) or 20 (Brazilian),
// or the same position three times with the same player to move.
const DRAW_MOVES = US ? 40 : BR ? 20 : 15;
const DRAW_AFTER = DRAW_MOVES * 2;
const REPEATS = 3;

// Rated practice-ladder game (?bot=…): fixed level, no level changes. Null for an ordinary game.
const L = ladder(GAME, { resign: () => resign(), again: () => newGame() });
const cpuName = L ? L.bot.name : 'Computer';
const getLevel = L ? () => L.level : levelSwitch(KEY, () => newGame());   // a new level starts a new game (it asks first)
const rec = record(KEY);
const getOpp = L ? () => 'cpu' : opponentSwitch(KEY, () => newGame(), { p1: 'Gold', p2: 'Black' });
const friend = () => getOpp() === 'friend';
// Against the computer you play gold or black. Playing black turns the board round.
const getSide = L ? () => 'gold' : sideSwitch(KEY, [US ? 'gold' : 'white', 'black'], () => newGame());
let me = E.YOU;   // the side the person plays against the computer in this game
animationSwitch();
const Q = moveQueue();   // moves animate one at a time
// Moves so far, and a replay at the end: view is the position being replayed (null: the game itself)
let view = null;
const sqIndex = (n) => (8 - Number(n.slice(1))) * 8 + 'abcdefgh'.indexOf(n[0]);
const hist = moveHistory({
  show: (k) => { view = k == null ? null : { board: gameLog[k].position, lastPath: k ? gameLog[k - 1].move.split('-').map(sqIndex) : null }; render(); }
});
// Show hint: Easy and Medium, against the computer
const hint = hintButton({
  shown: () => !L && !friend() && !onlineOn && ['easy', 'medium'].includes(getLevel()),
  find: () => {
    if (!playerMoves().length) return null;
    if (partial.length) { partial = []; render(); }
    const pos = board;   // worked out in the background (think.js); dropped if the position changes meanwhile
    return hintMove(GAME, [pos, 'hint', me, sinceQuiet()]).then((m) => (m && board === pos ? m.path.map((i) => cells[i]) : null));
  }
});
// The positions since the last capture or man move: the computer doesn't go round in circles through them.
const sinceQuiet = () => (quiet ? gameLog.slice(-quiet).map((g) => ({ board: g.position, side: g.side })) : []);

// turn: whose move it is (E.YOU = gold, which starts at the bottom, E.CPU = black at the top)
// seen: how often each position has come up since the last capture or man move (for the repetition draw)
let board, over, busy, partial, lastPath, quiet, started, turn, seen, drawWhy;
let cpuTimer = 0;
// positions before each move, for Undo (vs the computer it takes back your move and its reply)
let history = [];
let gameId = 0, earlier = false;   // earlier: resumed from an old save whose first moves aren't known
const snapshot = () => history.push({ board: board.slice(), turn, quiet, lastPath, log: gameLog.length, seen: { ...seen } });
let onlineOn = roomInLink && !L, ol = null;
// a move as one character per square (keeps online moves short)
const ALPH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const token = (m) => m.path.map((i) => ALPH[i]).join('');
const nameOf = (side) => (side === E.YOU ? 'Gold' : 'Black');
const markTurn = () => setTurn(turn === E.YOU ? 'you' : 'cpu');
// online, seat 0 moves first
const mySeatSide = () => (ol.mySeat() === 0 ? FIRST : -FIRST);
const posKey = (b, side) => b.join('') + side;
// The players card names the gold and black rows for this game; the board turns round when you play black.
function paintSides() {
  const vsCpu = !friend() && !onlineOn;
  const gold = document.querySelector('[data-name="p1"]'), black = document.querySelector('[data-name="p2"]');
  if (vsCpu) { gold.textContent = me === E.YOU ? 'You' : cpuName; black.textContent = me === E.YOU ? cpuName : 'You'; }
  boardEl.classList.toggle('flipped', onlineOn ? !!ol && mySeatSide() === E.CPU : vsCpu && me === E.CPU);
  boardEl.setAttribute('aria-label', (US ? '' : BR ? 'Brazilian ' : 'Russian ') + 'Checkers board. ' + (vsCpu ? 'You play ' + (me === E.YOU ? 'gold' : 'black') + ' from the bottom.' : 'Gold starts at the bottom.'));
}

// ---------- Board DOM ----------
const cells = [];
for (let i = 0; i < 64; i++) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = E.isDark(i) ? 'dark' : 'light';
  btn.dataset.i = String(i);
  if (!E.isDark(i)) { btn.disabled = true; btn.setAttribute('aria-hidden', 'true'); }
  boardEl.appendChild(btn);
  cells.push(btn);
}
squareLabels(boardEl);
boardEl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-i]');
  if (!btn) return;
  setCursor(Number(btn.dataset.i));
  onSquare(Number(btn.dataset.i));
});
// Tab reaches one square; the arrow keys move between the dark squares, and Enter or Space picks. Esc puts back a
// capture that isn't finished.
let cursor = -1;
function setCursor(i) {
  if (!E.isDark(i)) return;
  if (cursor >= 0) cells[cursor].tabIndex = -1;
  cursor = i;
  cells[i].tabIndex = 0;
}
cells.forEach((c) => { c.tabIndex = -1; });
boardEl.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [0, -2], ArrowRight: [0, 2], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
  if (!step || e.ctrlKey || e.metaKey || e.altKey || cells.indexOf(e.target) < 0) return;
  e.preventDefault();
  const way = boardEl.classList.contains('flipped') ? -1 : 1;
  const row = (cursor >> 3) + step[0] * way;
  let col = (cursor & 7) + step[1] * way;
  if (row < 0 || row > 7) return;
  if (step[0]) col = (col & 6) + (row % 2 ? 0 : 1);   // the dark square of the same pair in the next row
  if (col < 0 || col > 7) return;
  setCursor(row * 8 + col);
  cells[cursor].focus();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && partial?.length > 1) { partial = []; render(); } });

const squareName = (i) => FILES[i & 7] + (8 - (i >> 3));

// Moves the person at the screen can make right now.
function playerMoves() {
  if (over || busy || Q.busy()) return [];
  if (onlineOn) return ol.myTurn() ? E.legalMoves(board, turn) : [];
  if (!friend() && turn !== me) return [];
  return E.legalMoves(board, turn);
}

function render() {
  let shown = view ? view.board : board;
  const shownPath = view ? view.lastPath : lastPath;
  const moves = playerMoves();
  const matching = moves.filter((m) => partial.every((p, k) => m.path[k] === p));
  const pickable = new Set(partial.length <= 1 ? moves.map((m) => m.path[0]) : []);
  const targets = new Set(partial.length ? matching.map((m) => m.path[partial.length]).filter((x) => x !== undefined) : []);
  const mustCapture = moves.length && moves[0].caps.length > 0;
  // pieces already jumped in the capture being entered (they stay on the board until it ends)
  const jumped = new Set();
  if (partial.length > 1 && matching.length) matching[0].caps.slice(0, partial.length - 1).forEach((x) => jumped.add(x));

  // and the capturing piece stands where it has got to (a Russian man crowned on the way is a king already)
  if (partial.length > 1 && !view) {
    const from = partial[0], at = partial[partial.length - 1];
    shown = shown.slice();
    const piece = shown[from] * (!BR && E.crowns(board, { path: partial, caps: [] }) ? 2 : 1);
    shown[from] = 0;
    shown[at] = piece;
  }
  if (cursor < 0) setCursor(me === E.YOU ? 40 : 23);   // the left of your front row

  for (let i = 0; i < 64; i++) {
    if (!E.isDark(i)) continue;
    const p = shown[i];
    const btn = cells[i];
    btn.classList.toggle('last', !!shownPath && shownPath.includes(i));
    btn.classList.toggle('sel', partial.length > 0 && partial[partial.length - 1] === i);
    btn.classList.toggle('can', pickable.has(i) || targets.has(i));
    btn.classList.toggle('must', mustCapture && !partial.length && pickable.has(i));
    let html = '';
    if (p) html = '<span class="piece ' + (p > 0 ? 'you' : 'cpu') + '"' + (jumped.has(i) ? ' style="opacity: .45"' : '') + '>' + (Math.abs(p) === 2 ? CROWN : '') + '</span>';
    else if (targets.has(i)) html = '<span class="hint-dot"></span>';
    if (btn.innerHTML !== html) btn.innerHTML = html;
    const who = friend() || onlineOn ? (p > 0 ? 'gold ' : p < 0 ? 'black ' : '') : (p * me > 0 ? 'your ' : p ? 'computer ' : '');
    const what = p ? who + (Math.abs(p) === 2 ? 'king' : 'piece') + (jumped.has(i) ? ', captured' : '') : (targets.has(i) ? 'move here' : 'empty');
    btn.setAttribute('aria-label', squareName(i) + ', ' + what);
    // squares you can't use still take a tap (it says why) and the keyboard, but look dimmer
    btn.classList.toggle('off', !(pickable.has(i) || targets.has(i)));
  }
  // Undo: vs the computer only once you've moved (it may have opened the game)
  undoBtn.disabled = busy || over || onlineOn || !(friend() ? history.length : history.some((h) => h.turn === me));
  const n = E.countPieces(shown);
  hist.set(gameLog.map((e) => e.move));
  resignBtn.disabled = over || !started || onlineOn;
  document.getElementById('count-you').textContent = n.you + (n.you === 1 ? ' piece' : ' pieces');
  document.getElementById('count-cpu').textContent = n.cpu + (n.cpu === 1 ? ' piece' : ' pieces');
  // what each side has taken (both start with 12)
  showCaptures(document.getElementById('cap-you'), 12 - n.cpu, 'ck-black', 'Pieces gold has taken');
  showCaptures(document.getElementById('cap-cpu'), 12 - n.you, 'ck-gold', 'Pieces black has taken');
  if (!over && !busy) {
    const whose = friend() ? nameOf(turn) + '’s turn' : 'Your turn';
    setStatus(partial.length > 1 ? 'Keep capturing, or tap your piece to start again' : mustCapture ? whose + ': you must capture' : whose, friend() && turn === E.CPU ? 'cpu' : '');
  }
}

function onSquare(i) {
  if (over || busy) return;
  const moves = playerMoves();
  if (!moves.length) return;
  const firstPicks = new Set(moves.map((m) => m.path[0]));
  if (partial.length <= 1 && firstPicks.has(i)) {
    partial = partial[0] === i ? [] : [i];
    if (partial.length) play('select');
    render();
    return;
  }
  const matching = partial.length ? moves.filter((m) => partial.every((p, k) => m.path[k] === p)) : [];
  if (!matching.some((m) => m.path[partial.length] === i)) {
    // your own piece again, or where it started: take back a capture that isn't finished
    if (partial.length > 1) { if (i === partial[partial.length - 1] || i === partial[0]) { partial = []; render(); } return; }
    // a piece that can't move: say why
    if (board[i] * turn > 0) {
      partial = [];
      render();
      shake(cells[i], play);
      setStatus(moves[0].caps.length ? 'You must capture: use a ringed piece' : 'That piece can’t move', 'neutral');
    }
    return;
  }
  partial = partial.concat(i);
  const done = matching.find((m) => m.path.length === partial.length && m.path[partial.length - 1] === i);
  if (done) playerMove(done);
  else render();
}

// Before the move is applied: count king-only moves, and start the repetition count again after
// anything that can't be undone (a capture or a man moving).
function noteQuiet(m) {
  const wasKing = Math.abs(board[m.path[0]]) === 2;
  quiet = m.caps.length || !wasKing ? 0 : quiet + 1;
  if (!quiet) seen = {};
}
// After the move: is it a draw now?
function drawNow(next) {
  const k = posKey(board, next);
  seen[k] = (seen[k] || 0) + 1;
  if (seen[k] >= REPEATS) { drawWhy = 'The same position came up three times.'; return true; }
  if (quiet >= DRAW_AFTER) { drawWhy = DRAW_MOVES + ' moves each with only kings moving and nothing captured.'; return true; }
  return false;
}

function moveSound(m) {
  play(m.caps.length ? 'capture' : 'move');
  if (E.crowns(board, m)) play('king', 0.2);
}

// The game is saved with its moves, so Undo and the review still cover all of it after a refresh.
const saveGame = (toMove) => onlineOn || L || store.set(SAVE, { board, quiet, seen, toMove, lastPath, mode: getOpp(), me, moves: earlier ? null : gameLog.map((g) => g.move) });
const clearGame = () => store.set(SAVE, null);

function finish(result, resigned = false) {
  over = true;
  if (!friend() && !onlineOn) offerReview(() => ({ game: GAME, board: US ? 'checkers' : 'russian-checkers', plies: gameLog, me, final: board.slice() }));
  clearGame();
  setTurn(null);
  const drawSub = drawWhy;
  if (onlineOn) {
    // result is from gold's side
    const mine = result === 'draw' ? 'draw' : (result === 'win') === (mySeatSide() === E.YOU) ? 'win' : 'lose';
    play(mine === 'lose' ? 'lose' : 'win', 0.25);
    setStatus(mine === 'win' ? 'You win!' : mine === 'lose' ? 'Your friend wins' : 'It’s a draw', mine === 'lose' ? 'cpu' : 'neutral');
    showResult(mine, mine === 'win' ? 'You win!' : mine === 'lose' ? 'Your friend wins' : 'It’s a draw', mine === 'draw' ? drawSub : 'Good game.');
    render(); hist.end();
    return;
  }
  if (friend()) {
    // result is from gold's side
    play(result === 'draw' ? 'draw' : 'win', 0.25);
    if (result === 'draw') { setStatus('It’s a draw', 'neutral'); showResult('draw', 'It’s a draw', drawSub); }
    else {
      const winner = nameOf(result === 'win' ? E.YOU : E.CPU);
      setStatus(winner + ' wins!', result === 'win' ? '' : 'cpu');
      showResult('win', winner + ' wins!', resigned ? nameOf(turn) + ' resigned.' : 'Nicely played. New game?');
    }
    track('game_end', { game: GAME, result, mode: 'friend' });
    render(); hist.end();
    return;
  }
  play(result, 0.25);
  L?.finish(result);
  if (result === 'win') { setStatus('You win!'); showResult('win', 'You win!', 'Nicely played.'); }
  if (result === 'lose') { setStatus(resigned ? 'You resigned' : cpuName + ' wins', 'cpu'); showResult('lose', resigned ? 'You resigned' : cpuName + ' wins', 'Have another go?'); }
  if (result === 'draw') { setStatus('It’s a draw', 'neutral'); showResult('draw', 'It’s a draw', drawSub); }
  rec.add(result);
  track('game_end', { game: GAME, result, level: getLevel() });
  render(); hist.end();
}

// Slide the piece hop by hop, longer hops (a flying king) taking longer, and fade the captured pieces.
// at: the hop it has already got to on the board, when the capture was entered one square at a time.
function showMove(m, at = 0) {
  const step = 190;
  const path = m.path.slice(at);
  const weights = path.slice(1).map((to, k) => 0.55 + 0.45 * Math.abs((to >> 3) - (path[k] >> 3)));
  const total = weights.reduce((a, b) => a + b, 0);
  const jobs = [slide(cells[path[0]].querySelector('.piece'), path.slice(1).map((i) => cells[i]), step, weights)];
  // Checkers: each piece goes as it's jumped. Russian and Brazilian (Turkish strike): all together at the end
  let t = 0;
  m.caps.forEach((c, k) => {
    if (k >= at) t += weights[k - at];
    jobs.push(fadeOut(cells[c].querySelector('.piece'), US ? 200 : 220, US ? Math.max(0, step * t - 60) : step * total));
  });
  return Promise.all(jobs);
}
function playerMove(m, remote = false) {
  const at = Math.max(0, partial.length - 2);
  partial = [];
  Q.run(() => showMove(m, at), () => makePlayerMove(m, remote));
}
function makePlayerMove(m, remote) {
  snapshot();
  logMove(board, turn, m);
  if (!started) { started = true; track('game_start', { game: GAME, level: friend() ? 'friend' : getLevel() }); L?.start(); }
  noteQuiet(m);
  moveSound(m);
  board = E.applyMove(board, m);
  lastPath = m.path;
  partial = [];
  const next = -turn;
  const stuck = !E.legalMoves(board, next).length;
  const draw = !stuck && drawNow(next);
  if (onlineOn && !remote) ol.send(token(m), next === FIRST ? 0 : 1, stuck || draw);
  // the result is from gold's side in 2-player and online games, and from yours against the computer
  if (stuck) return finish(turn === (friend() || onlineOn ? E.YOU : me) ? 'win' : 'lose');
  if (draw) return finish('draw');
  turn = next;
  saveGame(turn);
  if (onlineOn) { markTurn(); render(); setStatus(ol.myTurn() ? 'Your move' : 'Waiting for your friend', ol.myTurn() ? '' : 'cpu'); return; }
  if (friend()) { markTurn(); render(); return; }
  startComputerTurn();
}

function startComputerTurn() {
  turn = -me;
  busy = true;
  markTurn();
  setStatus(cpuName + ' is thinking…', 'cpu');
  render();
  cpuTimer = setTimeout(computerMove, 0);
}

async function computerMove() {
  const forced = E.legalMoves(board, -me).length === 1;
  const m = await think(GAME, [board, getLevel(), -me, sinceQuiet()], { forced });
  if (!m) { busy = false; return finish('win'); }
  Q.run(() => showMove(m), () => { busy = false; makeComputerMove(m); });
}
function makeComputerMove(m) {
  snapshot();
  logMove(board, -me, m);
  noteQuiet(m);
  moveSound(m);
  board = E.applyMove(board, m);
  lastPath = m.path;
  if (!E.legalMoves(board, me).length) return finish('lose');
  if (drawNow(me)) return finish('draw');
  turn = me;
  saveGame(me);
  markTurn();
  render();
}

function newGame() {
  Q.reset();
  view = null; hist.reset();
  hint.reset();
  L?.newGame();
  gameLog = []; history = []; hideReview();
  board = E.startBoard();
  over = false; busy = false; partial = []; lastPath = null; quiet = 0; seen = {}; drawWhy = ''; started = false; turn = FIRST; earlier = false; gameId++;
  me = getSide() === 'black' ? E.CPU : E.YOU;
  clearTimeout(cpuTimer); stopThinking();
  clearGame();
  hideResult();
  paintSides();
  setCursor(me === E.YOU ? 40 : 23);
  if (!friend() && !onlineOn && me !== FIRST) { startComputerTurn(); return; }
  markTurn();
  render();
}

// The saved moves played again from the start: { board, turn, quiet, seen, lastPath, history, log }, or null.
function replay(moves) {
  let b = E.startBoard(), side = FIRST, q = 0, cnt = {}, lp = null;
  const past = [], log = [];
  for (const name of moves) {
    const m = E.legalMoves(b, side).find((x) => x.path.map(SQ).join('-') === name);
    if (!m) return null;
    past.push({ board: b, turn: side, quiet: q, lastPath: lp, log: log.length, seen: { ...cnt } });
    log.push({ position: b, side, move: name });
    q = m.caps.length || Math.abs(b[m.path[0]]) !== 2 ? 0 : q + 1;
    if (!q) cnt = {};
    b = E.applyMove(b, m);
    side = -side;
    lp = m.path;
    cnt[posKey(b, side)] = (cnt[posKey(b, side)] || 0) + 1;
  }
  return { board: b, turn: side, quiet: q, seen: cnt, lastPath: lp, history: past, log };
}
// Pick up an unfinished game after a refresh or a return visit.
function resume() {
  Q.reset();
  view = null; hist.reset();
  const g = store.get(SAVE, null);
  if (L || !g || !Array.isArray(g.board) || g.board.length !== 64) return false;
  if ((g.mode || 'cpu') !== getOpp()) return false;
  // a game against the computer reopens only with the side it was played with
  if (getOpp() === 'cpu' && (g.me === E.CPU) !== (getSide() === 'black')) return false;
  me = g.me === E.CPU ? E.CPU : E.YOU;
  if (!E.legalMoves(g.board, E.YOU).length || !E.legalMoves(g.board, E.CPU).length) return false;
  board = g.board;
  quiet = g.quiet | 0;
  seen = g.seen && typeof g.seen === 'object' ? g.seen : {};
  drawWhy = '';
  lastPath = Array.isArray(g.lastPath) ? g.lastPath : null;
  over = false; busy = false; partial = []; started = true;
  turn = g.toMove === E.CPU ? E.CPU : E.YOU;
  history = []; gameLog = [];
  const whole = Array.isArray(g.moves) ? replay(g.moves) : null;   // a game saved before moves were kept: nothing to go back to
  if (whole && whole.turn === turn && whole.board.join() === board.join()) ({ history, quiet, seen, lastPath } = whole, gameLog = whole.log);
  earlier = !history.length;
  hideResult();
  paintSides();
  setCursor(me === E.YOU ? 40 : 23);
  markTurn();
  busy = true; render();   // the saved game shows behind the question
  askResume(modeName(friend(), getLevel(), friend() ? '' : 'you play ' + (me === E.YOU ? 'gold' : 'black')), { level: true }).then((ok) => {
    busy = false;
    if (!ok) return newGame();
    if (turn !== me && !friend()) return startComputerTurn();
    render();
  });
  return true;
}

document.getElementById('new-game').addEventListener('click', async () => { if (!onlineOn && (await confirmNewGame())) newGame(); });
undoBtn.addEventListener('click', () => {
  // a rated (ladder) game has no take-backs: Undo is hidden there, and does nothing if reached anyway
  if (busy || over || onlineOn || L || !history.length || Q.busy()) return;
  // vs the computer, take back your move and its reply
  let h = history.pop();
  while (!friend() && h.turn !== me && history.length) h = history.pop();
  if (!friend() && h.turn !== me) { history.push(h); return; }
  board = h.board; turn = h.turn; quiet = h.quiet; lastPath = h.lastPath; seen = { ...h.seen };
  gameLog.length = h.log;
  partial = [];
  play('card');
  // back to before your first move: no game to lose, so nothing to save or ask about
  started = earlier || (friend() ? history.length > 0 : history.some((x) => x.turn === me));
  if (started) saveGame(turn); else clearGame();
  markTurn();
  render();
});
// Resigning: it counts as a loss against the computer
function resign() {
  if (over || !started) return;
  clearTimeout(cpuTimer); stopThinking(); Q.reset(); busy = false; partial = [];
  finish(friend() ? (turn === E.YOU ? 'lose' : 'win') : 'lose', true);
}
resignBtn.addEventListener('click', async () => {
  if (over || !started || onlineOn || L) return;
  const id = gameId;
  if (!(await askCard({ title: 'Resign this game?', text: friend() ? '' : 'It will count as a loss.', yes: 'Resign', no: 'Keep playing', focusNo: true }))) return;
  if (id === gameId) resign();
});
resignBtn.classList.add('online-hide');
undoBtn.classList.add('online-hide');
document.getElementById('new-game').classList.add('online-hide');
playAgain(() => { if (!onlineOn) newGame(); });
ol = online(GAME, {
  reset: () => newGame(),
  // an online move waits for any move still animating, then is found on the board as it is then
  apply: (t) => Q.run(async () => { const m = E.legalMoves(board, turn).find((x) => token(x) === t); if (!m) return false; await showMove(m); return m; }, (m) => makePlayerMove(m, true)),
  seatName: (s) => ((s === 0) === (FIRST === E.YOU) ? 'Gold' : 'Black') + (s === 0 ? ' (moves first)' : ''),
  over: () => over,
  onlineChanged: (on) => { onlineOn = on; document.body.classList.toggle('online', on); paintSides(); render(); }
});
if (roomInLink || !resume()) newGame();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
