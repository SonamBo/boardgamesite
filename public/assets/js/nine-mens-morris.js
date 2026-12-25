// Nine Men's Morris: place your nine pieces, then move them along the lines. Three in a row (a mill)
// lets you remove an opponent's piece. Reduce them to two pieces, or leave them no move, to win.
// Draws: the same position three times with the same player to move, or 50 moves each with no piece removed.
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, sideSwitch, movesFirst, animationSwitch, moveQueue, slide, fadeOut, popIn, showCaptures, hintButton, askResume, askCard, confirmNewGame, modeName, gameInProgress } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { online, roomInLink } from './online.js';
import { MILLS, onBoard, phase, moves, removable, apply, lost, evaluate, fullMoves, posKey } from './morris-engine.js';
import { think, stopThinking, hintMove } from './think.js';
import { XY, VIEW, LINES, point, pointName, colourName } from './morris-board.js';

const $ = (id) => document.getElementById(id);
const score = record('morris');
const SAVE = 'bgs-morris-game';
const getLevel = levelSwitch('morris', () => newGame());   // a new level starts a new game (it asks first)
const getOpp = opponentSwitch('morris', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'Black', p2: 'White' });
let onlineOn = roomInLink, ol = null;
const vsCpu = () => !onlineOn && getOpp() === 'cpu';
// Against the computer you move first (black), second (white) or either at random.
const getSide = sideSwitch('morris', ['first', 'second', 'random'], () => newGame());
let me = 1;   // your colour against the computer in this game
let gameNo = 0;   // a computer move still waiting when a new game starts is dropped
const cpuTurnNow = () => vsCpu() && turn !== me;
animationSwitch();
const Q = moveQueue();   // moves animate one at a time
// Show hint: Easy and Medium, against the computer
const hint = hintButton({
  shown: () => vsCpu() && ['easy', 'medium'].includes(getLevel()),
  find: () => {
    if (!humanTurn()) return null;
    const at = (i) => svg.querySelector('.pt[data-i="' + i + '"]');
    if (removing) {
      // the piece whose removal leaves you best placed
      let best = null, bv = -Infinity;
      removable(S.b, turn).forEach((t) => { const b = S.b.slice(); b[t] = 0; const v = evaluate({ b, hand: S.hand }, turn); if (v > bv) { bv = v; best = t; } });
      return [at(best)];
    }
    const pos = S;   // worked out in the background; dropped if a piece moves meanwhile
    return hintMove('morris', [pos, me, 'hint', seen]).then((m) => (S === pos ? [m.from != null ? at(m.from) : null, at(m.to)] : null));
  }
});
const humanTurn = () => !over && !busy && !Q.busy() && (onlineOn ? ol.myTurn() : !cpuTurnNow());
function paintSides() {
  if (!vsCpu()) return;
  document.querySelector('[data-name="p1"]').textContent = me === 1 ? 'You' : 'Computer';
  document.querySelector('[data-name="p2"]').textContent = me === 2 ? 'You' : 'Computer';
}
const svg = $('nm-board');
svg.setAttribute('viewBox', VIEW);
// Tab reaches one point; the arrow keys go to the nearest point in that direction, Enter or Space picks.
let cursor = 4;

// ---------- Page ----------
const DRAW_AFTER = 100;   // half-moves with no piece removed (50 moves each)
const REPEATS = 3;
let S, turn, sel, removing, over, busy, started, last;
// quiet: half-moves since a piece was last removed; seen: how often each position has come up since then
let quiet, seen;
// positions before each move, for Undo (vs the computer it takes back your move and its reply)
let history = [];
const snapshot = () => history.push({ b: S.b.slice(), hand: S.hand.slice(), turn, last, quiet, seen: { ...seen }, n: played.length });
// the move being made (online it's sent once any piece to remove has been picked): 'from-to', 'to' or with 'x<taken>'
let cur = null;
const token = (m, take) => (m.from != null ? m.from + '-' : '') + m.to + (take != null ? 'x' + take : '');
const undoBtn = $('undo'), resignBtn = $('resign');
// every move this game as its token, so a saved game can be played again from the start (Undo works after a refresh)
let played = [];
function render() {
  let h = LINES;
  const canTake = removing ? removable(S.b, turn) : [];
  const ms = !removing && humanTurn() ? moves(S, turn) : [];
  XY.forEach((_, i) => {
    const target = sel != null ? ms.some((m) => m.from === sel && m.to === i) : phase(S, turn) === 'place' && ms.some((m) => m.to === i);
    h += point(i, S.b[i], (target ? ' tgt' : '') + (canTake.includes(i) ? ' take' : '') + (sel === i ? ' sel' : '') + (last === i ? ' last' : ''),
      'tabindex="' + (i === cursor ? 0 : -1) + '" aria-label="' + pointName(i) + ', ' + colourName(S.b[i]) + (canTake.includes(i) ? ', can be removed' : target ? ', you can go here' : '') + '"');
  });
  const typing = svg.contains(document.activeElement);   // a redraw must not lose a keyboard player's place
  svg.innerHTML = h;
  if (typing) svg.querySelector('.pt[tabindex="0"]').focus({ preventScroll: true });
  $('hand1').textContent = S.hand[1] ? S.hand[1] + ' to place' : onBoard(S, 1) + ' on board';
  $('hand2').textContent = S.hand[2] ? S.hand[2] + ' to place' : onBoard(S, 2) + ' on board';
  // what each side has removed (both start with nine)
  showCaptures($('cap-you'), 9 - onBoard(S, 2) - S.hand[2], 'nm-white', 'Pieces black has removed');
  showCaptures($('cap-cpu'), 9 - onBoard(S, 1) - S.hand[1], 'nm-black', 'Pieces white has removed');
  $('row-you').classList.toggle('turn-you', turn === 1 && !over);
  $('row-cpu').classList.toggle('turn-cpu', turn === 2 && !over);
  resignBtn.disabled = over || !started || onlineOn;
  undoBtn.disabled = busy || over || onlineOn || !(vsCpu() ? history.some((h) => h.turn === me) : history.length);
}
// ---------- Showing moves ----------
const pieceAt = (i) => svg.querySelector('.pt[data-i="' + i + '"] :is(.pc1, .pc2)');
const spotAt = (i) => svg.querySelector('.pt[data-i="' + i + '"] .spot');
// Show a whole move by player p on the board as drawn: slide a moving or flying piece (further takes
// longer), or pop in a placed one, then fade the piece it removes. S is the same afterwards.
async function showMove(m, p, live) {
  if (m.from != null) {
    const [x1, y1] = XY[m.from], [x2, y2] = XY[m.to];
    await slide(pieceAt(m.from), [spotAt(m.to)], 150 + 45 * Math.hypot(x2 - x1, y2 - y1));
  }
  if (m.take == null || !live()) return;
  const keep = S;
  S = apply(S, p, m.from != null ? { from: m.from, to: m.to } : { to: m.to });
  render();
  if (m.from == null) popIn(pieceAt(m.to), 220);
  await fadeOut(pieceAt(m.take), 230, 160);
  S = keep;
}
const name = (p) => (onlineOn ? (p === ol.mySeat() + 1 ? 'You' : 'Your friend') : vsCpu() ? (p === me ? 'You' : 'The computer') : p === 1 ? 'Black' : 'White');
function prompt() {
  if (removing) return setStatus((vsCpu() && turn === me ? 'Mill! ' : '') + 'Pick a piece to remove', '');
  const ph = phase(S, turn);
  if (onlineOn && !ol.myTurn()) return setStatus('Waiting for your friend', 'cpu');
  const who = onlineOn ? 'Your turn' : vsCpu() ? (turn === me ? 'Your turn' : 'Computer’s turn') : name(turn) + '’s turn';
  setStatus(who + ': ' + (ph === 'place' ? 'place a piece' : ph === 'fly' ? 'three left, fly anywhere' : 'move a piece along a line'), (vsCpu() ? turn !== me : turn === 2) ? 'cpu' : '');
}

async function after(p, m, remote = false) {
  last = m.to;
  const millMade = MILLS.some((ml) => ml.includes(m.to) && ml.every((j) => S.b[j] === p));
  if (millMade && m.take == null) { removing = true; render(); prompt(); play('king'); return; }
  if (m.take != null) play('capture'); else play('place');
  removing = false;
  turn = 3 - p; sel = null;
  if (m.take != null) { quiet = 0; seen = {}; } else quiet++;
  if (cur) played.push(token(cur, m.take));
  const k = posKey(S, turn);
  seen[k] = (seen[k] || 0) + 1;
  const end = lost(S, turn) ? 'won' : seen[k] >= REPEATS ? 'repeat' : quiet >= DRAW_AFTER ? 'quiet' : null;
  if (onlineOn && !remote && cur) ol.send(token(cur, m.take), turn - 1, !!end);
  if (end === 'won') return finish(p);
  if (end === 'repeat') return finishDraw('The same position came up three times.');
  if (end === 'quiet') return finishDraw('50 moves each with no piece removed.');
  save();
  render(); prompt();
  if (cpuTurnNow()) cpuTurn();
}
async function cpuTurn() {
  const g = gameNo;
  busy = true; render(); setStatus('Computer is thinking…', 'cpu');
  const cpu = 3 - me;
  const cm = await think('morris', [S, cpu, getLevel(), seen]);   // in the background (think.js), at a natural pace
  if (g !== gameNo) return;
  Q.run((live) => showMove(cm, cpu, live), () => {
    busy = false;
    snapshot(); cur = cm;
    S = apply(S, cpu, cm);
    after(cpu, cm);
    if (cm.from == null && cm.take == null) popIn(pieceAt(cm.to), 220);
  });
}

function tap(i) {
  if (!humanTurn()) return;
  setCursor(i);
  const begin = () => { if (!started) { started = true; track('game_start', { game: 'nine-mens-morris', opponent: getOpp() }); } };
  if (removing) {
    if (!removable(S.b, turn).includes(i)) { shake(svg, play); setStatus(S.b[i] === 3 - turn ? 'Pieces in a mill are safe: take another one' : 'Take one of the other side’s pieces', 'neutral'); return; }
    return Q.run(() => fadeOut(pieceAt(i), 230), () => {
      S.b[i] = 0;
      after(turn, { to: last, take: i });
    });
  }
  const ms = moves(S, turn);
  if (phase(S, turn) === 'place') {
    if (S.b[i]) { shake(svg, play); setStatus('That point is taken', 'neutral'); return; }
    begin();
    snapshot(); cur = { to: i };
    S = apply(S, turn, { to: i });
    after(turn, { to: i });
    popIn(pieceAt(i), 220);
    return;
  }
  if (S.b[i] === turn) { sel = ms.some((m) => m.from === i) ? i : null; if (sel != null) { play('select'); return render(); } render(); shake(svg, play); return setStatus('That piece is blocked: it has no empty point next to it', 'neutral'); }
  if (sel != null && ms.some((m) => m.from === sel && m.to === i)) {
    const m = { from: sel, to: i }, p = turn;
    begin();
    sel = null;
    Q.run((live) => showMove(m, p, live), () => {
      snapshot(); cur = m; S = apply(S, p, m);
      after(p, m);
    });
    return;
  }
  if (sel != null && !S.b[i]) { shake(svg, play); setStatus('Move along a line to a point next to it', 'neutral'); }
}

function finish(w, resigned = false) {
  over = true; clear(); render();
  const why = resigned ? 'resigned' : onBoard(S, 3 - w) < 3 ? 'is down to two pieces' : 'has no moves left';
  if (onlineOn) {
    const won = w === ol.mySeat() + 1;
    showResult(won ? 'win' : 'lose', won ? 'You win!' : 'Your friend wins', (won ? 'Your friend ' + why : 'You ' + why.replace('is', 'are').replace('has', 'have')) + '.');
    setStatus(won ? 'You win!' : 'Your friend wins', won ? '' : 'cpu');
    play(won ? 'win' : 'lose', 0.1);
    track('game_end', { game: 'nine-mens-morris', result: won ? 'win' : 'lose', mode: 'online' });
    return;
  }
  if (vsCpu()) {
    const won = w === me;
    score.add(won ? 'win' : 'lose');
    showResult(won ? 'win' : 'lose', won ? 'You won!' : resigned ? 'You resigned' : 'The computer won', (won ? 'The computer ' : 'You ') + (won ? why : why.replace('is', 'are').replace('has', 'have')) + '.');
    play(won ? 'win' : 'lose', 0.1);
  } else { showResult('win', name(w) + ' wins!', name(3 - w) + ' ' + why + '.'); play('win', 0.1); }
  setStatus(name(w) + (w === me && vsCpu() ? ' win!' : ' wins!'), w !== me && vsCpu() ? 'cpu' : '');
  track('game_end', { game: 'nine-mens-morris', result: w === (vsCpu() ? me : 1) ? 'win' : 'lose' });
}

function finishDraw(why) {
  over = true; clear(); render();
  if (vsCpu()) score.add('draw');
  showResult('draw', 'It’s a draw', why);
  setStatus('It’s a draw', 'neutral');
  play('draw', 0.1);
  track('game_end', { game: 'nine-mens-morris', result: 'draw' });
}

const clear = () => store.set(SAVE, null);
const save = () => { if (started && !over && !onlineOn) store.set(SAVE, { mode: getOpp(), side: getSide(), me, moves: played }); };
// Pick up an unfinished game after a refresh or a return visit: its moves are played again from the start.
function resume() {
  const g = store.get(SAVE, null);
  if (!g || !Array.isArray(g.moves) || !g.moves.length || g.mode !== getOpp() || (vsCpu() && g.side !== getSide())) return false;
  fresh();
  me = g.me === 2 ? 2 : 1;
  for (const t of g.moves) {
    const x = /^(?:(\d+)-)?(\d+)(?:x(\d+))?$/.exec(t), m = x && fullMoves(S, turn).find((y) => String(y.from ?? '') === (x[1] || '') && y.to === Number(x[2]) && String(y.take ?? '') === (x[3] || ''));
    if (!m) { clear(); return false; }
    snapshot();
    S = apply(S, turn, m); last = m.to; played.push(t); turn = 3 - turn;
    if (m.take != null) { quiet = 0; seen = {}; } else quiet++;
    const k = posKey(S, turn);
    seen[k] = (seen[k] || 0) + 1;
  }
  started = true;
  $('result').hidden = true;
  paintSides();
  busy = true; render();   // the saved game shows behind the question
  askResume(modeName(!vsCpu(), getLevel(), vsCpu() ? 'you play ' + (me === 1 ? 'black' : 'white') : ''), { level: true }).then((ok) => {
    busy = false;
    if (!ok) return newGame();
    render(); prompt();
    if (cpuTurnNow()) cpuTurn();
  });
  return true;
}
function fresh() {
  S = { b: new Array(24).fill(0), hand: [0, 9, 9] }; turn = 1; sel = null; removing = false; over = false; busy = false; started = false; last = -1;
  quiet = 0; seen = {}; history = []; played = []; cur = null;
}
function newGame() {
  fresh();
  clear();
  gameNo++; stopThinking();
  Q.reset();
  hint.reset();
  me = movesFirst(getSide()) ? 1 : 2;
  $('result').hidden = true;
  paintSides();
  render(); prompt();
  if (cpuTurnNow()) cpuTurn();
}
svg.addEventListener('click', (e) => { const g = e.target.closest('.pt'); if (g) tap(Number(g.dataset.i)); });
function setCursor(i) { svg.querySelector('.pt[tabindex="0"]')?.setAttribute('tabindex', '-1'); cursor = i; svg.querySelector('.pt[data-i="' + i + '"]').setAttribute('tabindex', '0'); }
svg.addEventListener('keydown', (e) => {
  const g = e.target.closest('.pt');
  if (!g || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); return tap(Number(g.dataset.i)); }
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!way) return;
  e.preventDefault();
  const [x, y] = XY[cursor];
  let best = -1, near = Infinity;
  XY.forEach(([a, b], i) => {
    const along = (a - x) * way[0] + (b - y) * way[1], across = Math.abs((a - x) * way[1]) + Math.abs((b - y) * way[0]);
    if (along > 0 && along + across * 2 < near) { near = along + across * 2; best = i; }
  });
  if (best < 0) return;
  setCursor(best);
  svg.querySelector('.pt[data-i="' + best + '"]').focus();
});
$('new-game').addEventListener('click', async () => { if (!onlineOn && (await confirmNewGame())) newGame(); });
resignBtn.addEventListener('click', async () => {
  if (over || !started || onlineOn) return;
  const id = gameNo;
  if (!(await askCard({ title: 'Resign this game?', text: vsCpu() ? 'It will count as a loss.' : '', yes: 'Resign', no: 'Keep playing', focusNo: true })) || id !== gameNo || over) return;
  gameNo++; stopThinking(); Q.reset(); busy = false; removing = false; sel = null;
  finish(vsCpu() ? 3 - me : 3 - turn, true);
});
resignBtn.classList.add('online-hide');
$('again').addEventListener('click', () => { if (!onlineOn) newGame(); });
$('new-game').classList.add('online-hide');
$('again').classList.add('online-hide');
undoBtn.addEventListener('click', () => {
  if (busy || over || onlineOn || !history.length || Q.busy()) return;
  Q.reset();
  // vs the computer, take back your move and its reply
  let h = history.pop();
  while (vsCpu() && h.turn !== me && history.length) h = history.pop();
  if (vsCpu() && h.turn !== me) { history.push(h); return; }
  S = { b: h.b, hand: h.hand }; turn = h.turn; last = h.last; quiet = h.quiet; seen = h.seen;
  played.length = h.n;
  sel = null; removing = false; cur = null;
  play('card');
  // back to before your first move: no game to lose, so nothing to save or ask about
  started = vsCpu() ? history.some((x) => x.turn === me) : history.length > 0;
  if (started) save(); else clear();
  render(); prompt();
});
undoBtn.classList.add('online-hide');
// Online with a friend: moves travel as 'from-to' (or just 'to' while placing), plus 'x<point>' for a removed piece
ol = online('nine-mens-morris', {
  reset: () => newGame(),
  apply: (t) => {
    const m = /^(?:(\d+)-)?(\d+)(?:x(\d+))?$/.exec(t);
    if (!m || over) return;
    const mv = { from: m[1] != null ? Number(m[1]) : null, to: Number(m[2]), take: m[3] != null ? Number(m[3]) : null };
    if (mv.from == null) delete mv.from;
    if (mv.take == null) delete mv.take;
    // it waits for any move still animating
    let p;
    Q.run((live) => { p = turn; return showMove(mv, p, live); }, () => {
      snapshot(); cur = mv;
      S = apply(S, p, mv);
      after(p, mv, true);
      if (mv.from == null && mv.take == null) popIn(pieceAt(mv.to), 220);
    });
  },
  seatName: (s) => (s === 0 ? 'Black (first)' : 'White'),
  over: () => over,
  onlineChanged: (on) => { onlineOn = on; document.body.classList.toggle('online', on); render(); prompt(); }
});
if (roomInLink || !resume()) newGame();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
