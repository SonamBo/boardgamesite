// Chess page: tap a piece, then where it goes. Play the computer at four levels or a friend.
import * as C from './chess-engine.js';
import { think, stopThinking, hintMove } from './think.js';
import { stockfishMove, stopStockfish } from './stockfish-play.js';
import { pieceSvg, PIECE_NAME } from './chess-pieces.js';
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, animationSwitch, moveQueue, slide, fadeOut, popIn, hintButton, askResume, askCard, modeName, gameInProgress, confirmNewGame } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { online, roomInLink } from './online.js';
import { ladder } from './ladder.js';
import { offerReview, hideReview } from './review.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-chess-game';
const SIDE_KEY = 'bgs-chess-side';
const score = record('chess');
// Rated practice-ladder game (?bot=…): fixed level, no take-backs. Null for an ordinary game.
const L = ladder('chess', { resign: () => resign(), again: () => newGame() });
const getLevel = L ? () => L.level : levelSwitch('chess', () => newGame());   // a new level starts a new game (it asks first)
const getOpp = L ? () => 'cpu' : opponentSwitch('chess', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'White', p2: 'Black' });
const cpuName = L ? L.bot.name : 'Computer';
const vsCpu = () => getOpp() === 'cpu';
const boardEl = $('chess-board');
animationSwitch();
const Q = moveQueue();   // moves animate one at a time
// Show hint: Easy and Medium, against the computer
const hint = hintButton({
  shown: () => !L && vsCpu() && !onlineOn && ['easy', 'medium'].includes(getLevel()),
  find: () => {
    if (!myTurn() || promo) return null;
    const pos = S;   // worked out in the background (think.js); dropped if the position changes meanwhile
    return hintMove('chess', [pos, 'hint', keys]).then((m) => (m && S === pos ? [sqEls[sqToView(m.from)], sqEls[sqToView(m.to)]] : null));
  }
});

let mySide = L ? L.side : store.get(SIDE_KEY, 'w') === 'b' ? 'b' : 'w';
let gameLog = [];   // every move this game, for the post-game review
let S, sel, legalNow, last, sans, keys, history, over, busy, started, promo, onlineOn = roomInLink && !L, ol = null;

// The page already has the 64 squares with the starting position drawn in (so the board shows before this script
// loads); reuse them, or make them if they're missing.
const sqEls = [...boardEl.querySelectorAll(':scope > .cs')];
if (sqEls.length !== 64) {
  boardEl.textContent = '';
  sqEls.length = 0;
  for (let i = 0; i < 64; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cs ' + ((Math.floor(i / 8) + i) % 2 ? 'dk' : 'lt');
    boardEl.appendChild(b);
    sqEls.push(b);
  }
}
sqEls.forEach((b, i) => b.addEventListener('click', () => { cursor = i; tap(viewToSq(i)); }));
// Tab reaches one square; the arrow keys move between squares.
let cursor = 52;
boardEl.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key], from = sqEls.indexOf(e.target);
  if (!step || from < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  const row = Math.min(7, Math.max(0, (from >> 3) + step[0])), col = Math.min(7, Math.max(0, (from & 7) + step[1]));
  sqEls[from].tabIndex = -1;
  cursor = row * 8 + col;
  sqEls[cursor].tabIndex = 0;
  sqEls[cursor].focus();
});
// Promotion: the four pieces stand over the board, on the pawn's own column. A tap elsewhere (or Esc) cancels.
const promoEl = $('promo'), promoBtns = [...document.querySelectorAll('[data-promo]')];
promoEl.setAttribute('role', 'group');
promoEl.setAttribute('aria-label', promoEl.querySelector('span')?.textContent || 'Promote to');
promoBtns.forEach((b) => { b.className = 'cs-pick'; b.setAttribute('aria-label', b.textContent.trim()); });
promoEl.querySelector('span')?.remove();
boardEl.appendChild(promoEl);
function cancelPromo() { if (promo) { promo = null; render(); } }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancelPromo(); });
function showPromo() {
  promoEl.hidden = !promo;
  if (!promo) return;
  const v = sqToView(promo[0].to), white = S.turn === 'w';
  promoEl.style.left = (v % 8) * 12.5 + '%';
  promoEl.classList.toggle('low', v >= 32);   // two players: Black promotes at the bottom
  promoBtns.forEach((b) => { b.innerHTML = pieceSvg(white ? b.dataset.promo.toUpperCase() : b.dataset.promo); });
}
const flipped = () => (onlineOn ? ol.mySeat() === 1 : vsCpu() && mySide === 'b');
const viewToSq = (v) => (flipped() ? 63 - v : v);
const sqToView = (s) => (flipped() ? 63 - s : s);
const myTurn = () => !over && !busy && !Q.busy() && (onlineOn ? ol.myTurn() : (!vsCpu() || S.turn === mySide));

function render() {
  const dests = sel != null ? legalNow.filter((m) => m.from === sel).map((m) => m.to) : [];
  const check = C.inCheck(S) ? S.board.indexOf(S.turn === 'w' ? 'K' : 'k') : -1;
  for (let v = 0; v < 64; v++) {
    const i = viewToSq(v), b = sqEls[v], p = S.board[i];
    b.innerHTML = (p ? pieceSvg(p) : '') + (dests.includes(i) ? '<i class="' + (p || (S.ep === i && S.board[sel]?.toLowerCase() === 'p') ? 'cap' : 'dot') + '"></i>' : '');
    b.classList.toggle('sel', i === sel);
    b.tabIndex = v === cursor ? 0 : -1;
    b.classList.toggle('last', !!last && (i === last.from || i === last.to));
    b.classList.toggle('chk', i === check);
    const f = v % 8, r = Math.floor(v / 8);
    // every square knows its file and rank; only the bottom row and left column show them as labels
    b.dataset.file = 'abcdefgh'[flipped() ? 7 - f : f];
    b.dataset.rank = String(flipped() ? r + 1 : 8 - r);
    b.classList.toggle('edge-file', r === 7);
    b.classList.toggle('edge-rank', f === 0);
    b.setAttribute('aria-label', C.sqName(i) + (p ? ', ' + (p === p.toUpperCase() ? 'white ' : 'black ') + PIECE_NAME[p.toLowerCase()] : '') + (dests.includes(i) ? ', move here' : ''));
  }
  // move list
  const ml = $('moves');
  let h = '';
  for (let k = 0; k < sans.length; k += 2) h += '<li><span>' + (k / 2 + 1) + '.</span> ' + sans[k] + (sans[k + 1] ? ' ' + sans[k + 1] : '') + '</li>';
  ml.innerHTML = h;
  ml.scrollTop = ml.scrollHeight;
  $('undo').disabled = busy || over || onlineOn || !canUndo();
  $('resign').disabled = over || !started || onlineOn;
  const names = onlineOn ? (ol.mySeat() === 1 ? ['Friend', 'You'] : ['You', 'Friend']) : vsCpu() ? (mySide === 'w' ? ['You', cpuName] : [cpuName, 'You']) : ['White', 'Black'];
  const two = !onlineOn && !vsCpu();   // two players on one device: just White and Black
  $('name-w').textContent = names[0] + (two ? '' : ' (White)');
  $('name-b').textContent = names[1] + (two ? '' : ' (Black)');
  $('row-w').classList.toggle('turn-you', S.turn === 'w' && !over);
  $('row-b').classList.toggle('turn-cpu', S.turn === 'b' && !over);
  const lead = S.board.reduce((t, p) => t + (p ? (p === p.toUpperCase() ? 1 : -1) * WORTH[p.toLowerCase()] : 0), 0);
  const ahead = (n) => (n > 0 ? '<b class="cs-ahead">+' + n + '</b>' : '');
  $('cap-w').innerHTML = captured('b').map(pieceSvg).join('') + ahead(lead);
  $('cap-b').innerHTML = captured('w').map(pieceSvg).join('') + ahead(-lead);
  showPromo();
}
const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
// Undo needs a move of yours to take back (as Black, the computer's opening move isn't one)
const canUndo = () => (vsCpu() ? history.some((h) => h.S.turn === mySide) : history.length > 0);
// pieces of `side` that have been taken
function captured(side) {
  const full = side === 'w' ? 'PPPPPPPPNNBBRRQ' : 'ppppppppnnbbrrq';
  const left = S.board.filter((p) => p && p.toLowerCase() !== 'k' && (p === p.toUpperCase()) === (side === 'w')).join('');
  const out = [];
  for (const t of 'qrbnp') {
    const ch = side === 'w' ? t.toUpperCase() : t;
    const n = [...full].filter((x) => x === ch).length - [...left].filter((x) => x === ch).length;
    for (let k = 0; k < Math.max(0, n); k++) out.push(ch);
  }
  return out;
}

function tap(i) {
  if (promo) return cancelPromo();
  if (!myTurn()) return;
  const p = S.board[i];
  if (sel != null) {
    const ms = legalNow.filter((m) => m.from === sel && m.to === i);
    if (ms.length) {
      if (ms.length > 1) { promo = ms; sel = null; render(); promoBtns[0].focus({ preventScroll: true }); return; } // promotion: choose a piece
      return doMove(ms[0]);
    }
  }
  if (p && (p === p.toUpperCase()) === (S.turn === 'w') && legalNow.some((m) => m.from === i)) { sel = i; play('select'); }
  else if (p && (p === p.toUpperCase()) === (S.turn === 'w')) { shake(sqEls[sqToView(i)], play); setStatus(C.inCheck(S) ? 'You’re in check: that piece can’t help' : 'That piece can’t move', 'neutral'); sel = null; }
  else sel = null;
  render();
}

// Slide the piece (and the rook when castling) on the board as drawn; fade a captured piece, also en passant.
function showMove(m) {
  const at = (i) => sqEls[sqToView(i)].querySelector('svg');
  const cell = (i) => sqEls[sqToView(i)];
  const jobs = [slide(at(m.from), [cell(m.to)], 240)];
  if (m.captured) jobs.push(fadeOut(at(m.ep ? m.to + (S.turn === 'w' ? 8 : -8) : m.to), 240));
  if (m.castle) {
    const row = m.from >> 3, [rf, rt] = m.castle === 'k' ? [row * 8 + 7, row * 8 + 5] : [row * 8, row * 8 + 3];
    jobs.push(slide(at(rf), [cell(rt)], 240));
  }
  return Promise.all(jobs);
}
function doMove(m, remote = false) {
  sel = null; promo = null; promoEl.hidden = true;
  Q.run(() => showMove(m), () => makeMove(m, remote));
}
function makeMove(m, remote) {
  gameLog.push({ position: C.toFen(S), side: S.turn, move: C.sqName(m.from) + C.sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '') });
  // the computer's opening move alone isn't a game under way
  if (!started && (onlineOn || !vsCpu() || S.turn === mySide)) { started = true; track('game_start', { game: 'chess', opponent: onlineOn ? 'online' : getOpp(), level: getLevel() }); L?.start(); }
  history.push({ S, last, sans: sans.slice(), keys: keys.slice() });
  sans.push(C.san(S, m));
  S = C.make(S, m);
  keys.push(C.key(S));
  last = m; sel = null; promo = null;
  legalNow = C.legal(S);
  play(m.captured ? 'capture' : m.castle ? 'king' : 'move');
  const st = C.status(S, keys);
  if (onlineOn && !remote) ol.send(C.sqName(m.from) + C.sqName(m.to) + (m.promo ? m.promo.toLowerCase() : ''), S.turn === 'w' ? 0 : 1, st.over);
  render();
  if (m.promo) popIn(sqEls[sqToView(m.to)].querySelector('svg'), 260);
  if (st.over) return finish(st);
  if (onlineOn) { if (C.inCheck(S)) { setStatus('Check!', 'neutral'); play('error'); } return; }
  sayTurn();
  if (C.inCheck(S)) play('error');
  save();
  if (vsCpu() && S.turn !== mySide) cpuMove();
}
const turnText = () => (vsCpu() ? (S.turn === mySide ? 'Your move' : cpuName + ' is thinking…') : (S.turn === 'w' ? 'White' : 'Black') + ' to move');
function sayTurn() {
  if (!C.inCheck(S)) return setStatus(turnText(), S.turn === mySide || !vsCpu() ? '' : 'cpu');
  setStatus(vsCpu() && S.turn === mySide ? 'You’re in check: save your king' : 'Check!', 'neutral');
}
const movesPlayed = () => { const n = Math.ceil(sans.length / 2); return n + (n === 1 ? ' move played.' : ' moves played.'); };

function cpuMove() {
  busy = true;
  render();
  setStatus(cpuName + ' is thinking…', 'cpu');
  // thinks in the background (think.js), and never replies sooner than a natural pause
  const forced = C.legal(S).length === 1, pos = S;
  (getLevel() === 'expert' && !forced ? expertMove() : think('chess', [S, getLevel() === 'expert' ? 'hard' : getLevel(), keys], { forced })).then((m) => {
    if (S !== pos) return;   // a new game (or resign) since: this reply is for an old position
    busy = false;
    if (m && !over) doMove(m);
  });
}
// Expert: Stockfish plays (stockfish-play.js), after the same natural pause. If it can't load or doesn't answer
// within 8 s, Hard plays instead.
const uciOf = (m) => C.sqName(m.from) + C.sqName(m.to) + (m.promo ? m.promo.toLowerCase() : '');
function expertMove() {
  const pos = S;
  const sf = Promise.all([stockfishMove(C.toFen(pos)), new Promise((r) => setTimeout(r, 700))])
    .then(([u]) => C.legal(pos).find((x) => uciOf(x) === u) || null);
  const fallback = new Promise((r) => setTimeout(r, 8000)).then(() => 'late');
  return Promise.race([sf, fallback]).then((m) => (m && m !== 'late' ? m : (stopStockfish(), think('chess', [pos, 'hard', keys]))));
}

function finish(st) {
  over = true;
  if (vsCpu() && !onlineOn) offerReview(() => ({ game: 'chess', board: 'chess', plies: gameLog, me: mySide, final: C.toFen(S) }));
  render();
  store.set(SAVE, null);
  if (onlineOn) {
    const mine = ol.mySeat() === 0 ? 'w' : 'b';
    const kind = st.result === 'draw' ? 'draw' : st.result === mine ? 'win' : 'lose';
    showResult(kind, kind === 'draw' ? 'Draw' : kind === 'win' ? 'Checkmate! You won' : 'Checkmate. You lost', kind === 'draw' ? 'By ' + st.reason + '.' : movesPlayed());
    setStatus(kind === 'draw' ? 'Draw by ' + st.reason : kind === 'win' ? 'You won!' : 'Checkmate', kind === 'lose' ? 'cpu' : '');
    play(kind === 'win' ? 'win' : 'lose', 0.1);
    return;
  }
  if (st.result === 'draw') {
    if (vsCpu()) score.add('draw');
    L?.finish('draw');
    showResult('draw', 'Draw', 'By ' + st.reason + '.');
    setStatus('Draw by ' + st.reason, 'neutral');
    play('lose', 0.1);
  } else if (vsCpu()) {
    const won = st.result === mySide;
    score.add(won ? 'win' : 'lose');
    L?.finish(won ? 'win' : 'lose');
    const resigned = st.reason === 'resignation';
    showResult(won ? 'win' : 'lose', resigned ? 'You resigned' : won ? 'Checkmate! You won' : 'Checkmate. ' + (L ? cpuName : 'The computer') + ' won', movesPlayed());
    setStatus(resigned ? 'You resigned' : won ? 'Checkmate! You won' : 'Checkmate', won ? '' : 'cpu');
    play(won ? 'win' : 'lose', 0.1);
  } else if (st.reason === 'resignation') {
    showResult('win', (st.result === 'w' ? 'White' : 'Black') + ' wins!', movesPlayed());
    setStatus((st.result === 'w' ? 'White' : 'Black') + ' wins!');
    play('win', 0.1);
  } else {
    showResult('win', (st.result === 'w' ? 'White' : 'Black') + ' wins by checkmate!', movesPlayed());
    setStatus((st.result === 'w' ? 'White' : 'Black') + ' wins by checkmate!');
    play('win', 0.1);
  }
  track('game_end', { game: 'chess', result: st.result, reason: st.reason });
}

function resign() {
  if (over || !started) return;
  stopThinking(); stopStockfish(); Q.reset(); busy = false; promo = null;   // resigning while the computer thinks
  finish({ over: true, result: (vsCpu() ? mySide : S.turn) === 'w' ? 'b' : 'w', reason: 'resignation' });
}
let gameId = 0, earlier = false;   // earlier: resumed from an old save whose first moves aren't known
$('resign').classList.add('online-hide');
$('resign').addEventListener('click', async () => {
  if (over || !started || onlineOn || L) return;
  const id = gameId;
  if (!(await askCard({ title: 'Resign this game?', text: vsCpu() ? 'It will count as a loss.' : '', yes: 'Resign', no: 'Keep playing', focusNo: true }))) return;
  if (!over && id === gameId) resign();
});
// The game is saved as its moves, so Undo and the review still cover all of it after a refresh.
function save() { if (started && !over && !onlineOn && !L) store.set(SAVE, { opp: getOpp(), side: mySide, fen: C.toFen(S), sans, keys, last, ucis: gameLog.map((g) => g.move) }); }
function replay(ucis) {
  let s = C.fromFen(C.START), l = null;
  const o = { sans: [], keys: [C.key(s)], history: [], log: [] };
  for (const u of ucis) {
    const m = C.legal(s).find((x) => uciOf(x) === u);
    if (!m) return null;
    o.history.push({ S: s, last: l, sans: o.sans.slice(), keys: o.keys.slice() });
    o.log.push({ position: C.toFen(s), side: s.turn, move: u });
    o.sans.push(C.san(s, m));
    s = C.make(s, m); l = m;
    o.keys.push(C.key(s));
  }
  return Object.assign(o, { S: s, last: l });
}
function resume() {
  Q.reset();
  const g = store.get(SAVE, null);
  if (L || !g || g.opp !== getOpp() || (vsCpu() && g.side !== mySide) || typeof g.fen !== 'string') return false;
  S = C.fromFen(g.fen); sans = g.sans || []; keys = g.keys || []; last = g.last || null; history = []; gameLog = [];
  const whole = Array.isArray(g.ucis) && replay(g.ucis);   // a game saved before this, or not from the start: no moves to go back to
  if (whole && C.toFen(whole.S) === g.fen) ({ S, sans, keys, history, last } = whole, gameLog = whole.log);
  earlier = !history.length;
  sel = null; over = false; started = true; promo = null;
  legalNow = C.legal(S);
  busy = true; render();   // the saved game shows behind the question
  askResume(modeName(!vsCpu(), getLevel(), vsCpu() ? 'you play ' + (mySide === 'w' ? 'white' : 'black') : ''), { level: true }).then((ok) => {
    busy = false;
    if (!ok) return newGame();
    render();
    sayTurn();
    if (vsCpu() && S.turn !== mySide) cpuMove();
  });
  return true;
}
function newGame() {
  gameId++; earlier = false;
  stopThinking(); stopStockfish();
  Q.reset();
  hint.reset();
  if (L) { L.newGame(); mySide = L.side; }
  gameLog = []; hideReview();
  S = C.fromFen(C.START); sel = null; last = null; sans = []; keys = [C.key(S)]; history = []; over = false; busy = false; started = false; promo = null;
  legalNow = C.legal(S);
  $('result').hidden = true;
  store.set(SAVE, null);
  render();
  setStatus(turnText(), '');
  if (vsCpu() && mySide === 'b' && !onlineOn) cpuMove();
}

document.querySelectorAll('[data-promo]').forEach((b) => b.addEventListener('click', () => {
  if (!promo) return;
  const m = promo.find((x) => x.promo.toLowerCase() === b.dataset.promo);
  if (m) doMove(m);
}));
$('undo').addEventListener('click', () => {
  if (!canUndo() || busy || over || onlineOn || L || Q.busy()) return;
  // vs the computer, take back your move and its reply
  let h = history.pop();
  while (vsCpu() && h.S.turn !== mySide) h = history.pop();
  ({ S, last, sans, keys } = h);
  gameLog.length = history.length;
  sel = null; promo = null;
  legalNow = C.legal(S);
  play('card');
  // back to before your first move: no game to lose, so nothing to save or ask about
  started = earlier || canUndo();
  if (started) save(); else store.set(SAVE, null);
  render();
  sayTurn();
});
document.querySelectorAll('[data-side]').forEach((b) => {
  b.setAttribute('aria-pressed', String(b.dataset.side === mySide));
  b.addEventListener('click', async () => {
    if (b.dataset.side === mySide || !(await confirmNewGame())) return;
    mySide = b.dataset.side; store.set(SIDE_KEY, mySide);
    document.querySelectorAll('[data-side]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.side === mySide)));
    newGame();
  });
});
$('new-game').addEventListener('click', async () => { if (!onlineOn && (await confirmNewGame())) newGame(); });
$('new-game').classList.add('online-hide');
ol = online('chess', {
  reset: () => { newGame(); },
  // an online move waits for any move still animating, then is found on the board as it is then
  apply: (t) => Q.run(async () => {
    const m = legalNow.find((x) => C.sqName(x.from) + C.sqName(x.to) + (x.promo ? x.promo.toLowerCase() : '') === t);
    if (!m) return false;
    await showMove(m);
    return m;
  }, (m) => makeMove(m, true)),
  seatName: (s) => (s === 0 ? 'White' : 'Black'),
  over: () => over,
  onlineChanged: (on) => { onlineOn = on; document.body.classList.toggle('online', on); render(); }
});
$('again').addEventListener('click', newGame);
window.addEventListener('pagehide', save);
if (roomInLink || !resume()) newGame();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
