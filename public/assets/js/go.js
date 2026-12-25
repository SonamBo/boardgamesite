// Go (9×9): place stones to surround territory and capture. Two passes in a row end the game.
import * as G from './go-engine.js';
import { think, stopThinking, hintMove } from './think.js';
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, sideSwitch, animationSwitch, moveQueue, popIn, fadeOut, settle, hintButton, moveHistory, askResume, askCard, confirmNewGame, modeName, gameInProgress } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { pointLabels, GO_LETTERS } from './board-labels.js';
import { online, roomInLink } from './online.js';

const $ = (id) => document.getElementById(id);
const N = G.N, SAVE = 'bgs-go-game';
const score = record('go', { draws: false });
const getLevel = levelSwitch('go', () => newGame());   // a new level starts a new game (it asks first)
const getOpp = opponentSwitch('go', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'Black', p2: 'White' });
const vsCpu = () => getOpp() === 'cpu';
// Against the computer you play black (moves first) or white.
const getSide = sideSwitch('go', ['black', 'white'], () => newGame());
let me = 1;   // your colour against the computer in this game: 1 black, 2 white
const cpuTurnNow = () => vsCpu() && !onlineOn && turn !== me;
animationSwitch();
const Q = moveQueue();   // moves animate one at a time
// Show hint: Easy and Medium, against the computer
const hint = hintButton({
  shown: () => vsCpu() && !onlineOn && ['easy', 'medium'].includes(getLevel()),
  find: () => {
    if (over || busy || marking || Q.busy() || cpuTurnNow()) return null;
    const pos = B;   // worked out in the background; dropped if a stone was played meanwhile
    return hintMove('go', [pos, me, prev, 'hint']).then((m) => (B !== pos ? null : m.pass || m.winrate < 0.02 ? 'Nothing useful is left to play: pass' : [pts[m.i]]));
  }
});
const boardEl = $('go-board');

let marking = false;   // both have passed: the players check which stones are dead before the score counts
let gameId = 0, earlier = false;   // earlier: resumed from an old save whose first moves aren't known
let B, prev, turn, caps, passes, over, busy, started, last, history, final, onlineOn = roomInLink, ol = null;
const pts = [];
for (let i = 0; i < N * N; i++) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'gp';
  const r = Math.floor(i / N), c = i % N;
  if ([2, 4, 6].includes(r) && [2, 4, 6].includes(c) && (r === 4) === (c === 4)) b.classList.add('star');
  b.addEventListener('click', () => tap(i));
  boardEl.appendChild(b);
  pts.push(b);
}
pointLabels(boardEl, N, GO_LETTERS);
// Tab reaches one point; the arrow keys move between points, Enter or Space plays there.
let cursor = 40;
pts.forEach((b, i) => { b.tabIndex = i === cursor ? 0 : -1; });
function setCursor(i) { pts[cursor].tabIndex = -1; cursor = i; pts[i].tabIndex = 0; }
boardEl.addEventListener('keydown', (e) => {
  const way = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
  if (!way || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  const r = Math.min(N - 1, Math.max(0, Math.floor(cursor / N) + way[0])), c = Math.min(N - 1, Math.max(0, (cursor % N) + way[1]));
  setCursor(r * N + c);
  pts[cursor].focus();
});
const name = (c) => (vsCpu() ? (c === me ? 'You' : 'The computer') : c === 1 ? 'Black' : 'White');
const colour = (c) => (c === 1 ? 'Black' : 'White');
const pointName = (i) => GO_LETTERS[i % N] + (N - Math.floor(i / N));
// Moves so far, and a replay at the end: history holds the position before each move (or pass), so the
// position after k moves is history[k] (or the board itself). view: the position being replayed (null: the game).
let view = null;
const hist = moveHistory({ show: (k) => { view = k == null ? null : { B: history[k].B, last: history[k].last }; render(); } });
// the players card: the black row and the white row, named for this game
function paintSides() {
  if (!vsCpu() || onlineOn) return;
  document.querySelector('[data-name="p1"]').textContent = me === 1 ? 'You' : 'Computer';
  document.querySelector('[data-name="p2"]').textContent = me === 2 ? 'You' : 'Computer';
}

function render() {
  const shown = view ? view.B : B, shownLast = view ? view.last : last;
  pts.forEach((b, i) => {
    const v = shown[i];
    let cls = 'gp' + (b.classList.contains('star') ? ' star' : '');
    if (v) cls += v === 1 ? ' bk' : ' wh';
    if (i === shownLast) cls += ' last';
    if (final && !view) { if (final.dead.includes(i)) cls += ' dead'; else if (!v && final.owner[i]) cls += final.owner[i] === 1 ? ' tb' : ' tw'; }
    b.className = cls;
    // not disabled, so a keyboard player keeps their place
    b.setAttribute('aria-disabled', String(marking ? !v : over || !!v));
    b.setAttribute('aria-label', pointName(i) + (v ? (v === 1 ? ', black' : ', white') : ', empty') + (final && v && final.dead.includes(i) ? ', counted as captured' : ''));
  });
  hist.set(history.map((h, k) => { const at = k + 1 < history.length ? history[k + 1].last : last; return at < 0 ? 'pass' : pointName(at); }));
  $('caps-b').textContent = 'Captures ' + caps[1];
  $('caps-w').textContent = 'Captures ' + caps[2] + ' · komi 6.5';
  $('row-you').classList.toggle('turn-you', turn === 1 && !over);
  $('row-cpu').classList.toggle('turn-cpu', turn === 2 && !over);
  $('count-box').hidden = !marking;
  $('pass').disabled = over || busy || marking || (onlineOn ? !ol.myTurn() : cpuTurnNow());
  $('resign').disabled = over || !started || marking || onlineOn;
  $('undo').disabled = over || busy || marking || onlineOn || !(vsCpu() ? history.some((h) => h.turn === me) : history.length);
}

function tap(i) {
  setCursor(i);
  if (marking) return toggleDead(i);
  if (over || busy || Q.busy() || (onlineOn ? !ol.myTurn() : cpuTurnNow())) return;
  const r = G.play(B, i, turn, prev);
  if (!r) {
    shake(pts[i], play);
    // ko if it would be allowed without the position before; otherwise the stone would have no liberties
    setStatus(B[i] ? 'That point is taken' : G.play(B, i, turn, null) ? 'Ko: play somewhere else first, then you can take back' : 'Not allowed: your stone would have no liberties', 'neutral');
    return;
  }
  move(i, r);
}
// Show the stone arriving, then any stones it captures fading away; then make the move.
function move(i, r, remote = false) {
  Q.run(async (live) => {
    const col = turn;
    r = r || G.play(B, i, col, prev);   // an online move is checked against the board as it is by now
    if (!r) return false;
    const gone = [];
    B.forEach((v, k) => { if (v && !r.b[k]) gone.push(k); });
    const keep = B;
    B = B.slice(); B[i] = col;   // drawn with the new stone, before the captures come off
    render();
    B = keep;
    await popIn(pts[i], 200);
    if (gone.length && live()) await Promise.all(gone.map((k) => fadeOut(pts[k], 240)));
    return gone;
  }, (gone) => { settle(gone.map((k) => pts[k])); makeMove(i, r, remote); });
}
// every move this game ('p' for a pass), so a saved game can be played again from the start
let played = [];
const noteMove = (t) => { played.length = history.length; played.push(t); };
function makeMove(i, r, remote) {
  noteMove(String(i));
  if (!started && (onlineOn || !vsCpu() || turn === me)) { started = true; track('game_start', { game: 'go', opponent: getOpp() }); }
  history.push({ B, prev, turn, caps: caps.slice(), last, passes });
  prev = B; B = r.b; caps[turn] += r.captured; last = i; passes = 0;
  play(r.captured ? 'capture' : 'place');
  turn = 3 - turn;
  if (onlineOn && !remote) ol.send(String(i), turn - 1, false);
  render(); save();
  if (onlineOn) { setStatus(r.captured ? name(3 - turn) + ' captured ' + r.captured : ol.myTurn() ? 'Your turn' : 'Waiting for your friend', ol.myTurn() ? '' : 'cpu'); return; }
  if (r.captured) setStatus(name(3 - turn) + ' captured ' + r.captured + (r.captured === 1 ? ' stone' : ' stones'), '');
  else setStatus(turnText(), cpuTurnNow() ? 'cpu' : '');
  if (cpuTurnNow()) cpuTurn();
}
function pass(remote = false) {
  noteMove('p');
  history.push({ B, prev, turn, caps: caps.slice(), last, passes });
  passes++;
  setStatus(name(turn) + (turn === me && vsCpu() ? ' pass' : ' passes'), 'neutral');
  play('flip');
  prev = B; last = -1;
  turn = 3 - turn;
  if (onlineOn && !remote) ol.send('p', turn - 1, passes >= 2);
  if (passes >= 2) return finish();
  render(); save();
  if (cpuTurnNow()) cpuTurn();
}
const turnText = () => (vsCpu() ? (turn === me ? 'Your turn (' + colour(me) + ')' : 'Computer is thinking…') : name(turn) + '’s turn');

function cpuTurn() {
  busy = true; render();
  setStatus('Computer is thinking…', 'cpu');
  // thinks in the background (think.js), and never replies sooner than a natural pause
  const cpu = 3 - me;
  const id = gameId;
  think('go', [B, cpu, prev, getLevel()]).then((m) => {
    if (id !== gameId || over) return;
    busy = false;
    // pass when nothing useful is left, or when you passed and the computer is clearly ahead
    const ahead = cpu === 2 ? G.score(B).diff < 0 : G.score(B).diff > 0;
    if (m.pass || m.winrate < 0.02 || (passes === 1 && ahead && m.winrate > 0.9)) return pass();
    move(m.i, G.play(B, m.i, cpu, prev));
  });
}

// Two passes: work out the dead stones (in the background), then, except online, let the players check them.
function finish() {
  busy = true;
  setStatus('Counting the score…', 'neutral');
  render();
  const id = gameId, board = B;
  hintMove('go', [board, 0, null, 'dead']).then((dead) => {
    if (id !== gameId || B !== board) return;
    busy = false;
    final = { dead, owner: G.score(B, dead).owner };
    if (onlineOn) return settleScore();   // both devices work out the same stones
    marking = true;
    render(); sayCount();
  });
}
function sayCount() {
  const d = G.score(B, final.dead).diff;
  $('count-now').textContent = (d > 0 ? 'Black' : 'White') + ' is ahead by ' + Math.abs(d) + '.';
  setStatus('Check the faded stones, then count the score', 'neutral');
}
function toggleDead(i) {
  if (!B[i]) return;
  const group = G.sameArea(B, i), dead = new Set(final.dead), kill = !dead.has(i);
  group.forEach((k) => { if (kill) dead.add(k); else dead.delete(k); });
  final = { dead: [...dead], owner: G.score(B, [...dead]).owner };
  play('select');
  render(); sayCount();
}
$('count-ok').addEventListener('click', () => { if (marking) settleScore(); });
// not finished after all: the game goes on with the player who would have moved next
$('count-back').addEventListener('click', () => {
  if (!marking) return;
  marking = false; final = null; passes = 0;
  render(); save();
  setStatus(turnText(), cpuTurnNow() ? 'cpu' : '');
  if (cpuTurnNow()) cpuTurn();
});
function settleScore() {
    marking = false; over = true;
    const sc = G.score(B, final.dead);
    render(); hist.end();
    const blackWins = sc.diff > 0;
    const margin = Math.abs(sc.diff);
    const sub = 'Black ' + sc.black + ', White ' + sc.white + ' (with komi). Faded stones were counted as captured.';
    store.set(SAVE, null);
    if (onlineOn) {
      const won = (blackWins ? 0 : 1) === ol.mySeat();
      showResult(won ? 'win' : 'lose', won ? 'You won by ' + margin : 'Your friend won by ' + margin, sub);
      play(won ? 'win' : 'lose', 0.1);
    } else if (vsCpu()) {
      const won = blackWins === (me === 1);
      score.add(won ? 'win' : 'lose');
      showResult(won ? 'win' : 'lose', won ? 'You won by ' + margin : 'The computer won by ' + margin, sub);
      play(won ? 'win' : 'lose', 0.1);
    } else { showResult('win', (blackWins ? 'Black' : 'White') + ' wins by ' + margin, sub); play('win', 0.1); }
    setStatus((blackWins ? 'Black' : 'White') + ' wins by ' + margin, !vsCpu() || blackWins === (me === 1) ? '' : 'cpu');
    track('game_end', { game: 'go', result: blackWins ? 'win' : 'lose', margin });
}

function save() { if (started && !over && !marking && !onlineOn && passes < 2) store.set(SAVE, { opp: getOpp(), me, B, prev, turn, caps, last, passes, moves: earlier ? null : played }); }
// play the saved moves again, for Undo, the move list and the replay (an older save has none)
function replay(g) {
  if (!Array.isArray(g.moves)) return;
  let b = new Array(N * N).fill(0), before = null, c = 1, at = -1, p = 0;
  const cap = [0, 0, 0], past = [];
  for (const t of g.moves) {
    past.push({ B: b, prev: before, turn: c, caps: cap.slice(), last: at, passes: p });
    if (t === 'p') { before = b; at = -1; p++; } else {
      const x = G.play(b, Number(t), c, before);
      if (!x) return;
      before = b; b = x.b; cap[c] += x.captured; at = Number(t); p = 0;
    }
    c = 3 - c;
  }
  if (b.join() === g.B.join() && c === g.turn) { history = past; played = g.moves.slice(); prev = before; }
}
function resume() {
  Q.reset();
  const g = store.get(SAVE, null);
  if (!g || g.opp !== getOpp() || !Array.isArray(g.B) || g.B.length !== N * N) return false;
  // a game against the computer reopens only with the colour it was played with
  if (vsCpu() && (g.me === 2 ? 'white' : 'black') !== getSide()) return false;
  me = g.me === 2 ? 2 : 1;
  ({ B, prev, turn, caps, last, passes } = g); history = []; played = []; view = null; hist.reset(); over = false; busy = false; marking = false; started = true; final = null;
  replay(g);
  earlier = !history.length;
  paintSides();
  busy = true; render();   // the saved game shows behind the question
  askResume(modeName(!vsCpu(), getLevel(), vsCpu() ? 'you play ' + colour(me).toLowerCase() : ''), { level: true }).then((ok) => {
    busy = false;
    if (!ok) return newGame();
    render(); setStatus(turnText(), '');
    if (cpuTurnNow()) cpuTurn();
  });
  return true;
}
function newGame() {
  gameId++; earlier = false; marking = false; played = [];
  stopThinking();
  Q.reset();
  hint.reset();
  B = new Array(N * N).fill(0); prev = null; turn = 1; caps = [0, 0, 0]; passes = 0; over = false; busy = false; started = false; last = -1; history = []; final = null;
  view = null; hist.reset();
  me = getSide() === 'white' ? 2 : 1;
  $('result').hidden = true;
  store.set(SAVE, null);
  paintSides();
  render();
  if (cpuTurnNow()) return cpuTurn();
  setStatus(turnText() + ': place a stone on any point', '');
}
$('pass').addEventListener('click', () => { if (!over && !busy && !Q.busy() && (onlineOn ? ol.myTurn() : !cpuTurnNow())) pass(); });
$('undo').addEventListener('click', () => {
  if (!history.length || busy || over || marking || onlineOn || Q.busy()) return;
  // vs the computer, take back your move and its reply
  let h = history.pop();
  while (vsCpu() && h.turn !== me && history.length) h = history.pop();
  if (vsCpu() && h.turn !== me) { history.push(h); return; }
  ({ B, prev, turn, caps, last, passes } = h);
  played.length = history.length;
  // back to before your first move: no game to lose, so nothing to save or ask about
  started = earlier || (vsCpu() ? history.some((x) => x.turn === me) : history.length > 0);
  if (started) save(); else store.set(SAVE, null);
  play('card'); render(); setStatus(turnText(), '');
});
$('resign').addEventListener('click', async () => {
  if (over || !started || marking || onlineOn) return;
  const id = gameId;
  if (!(await askCard({ title: 'Resign this game?', text: vsCpu() ? 'It will count as a loss.' : '', yes: 'Resign', no: 'Keep playing', focusNo: true })) || id !== gameId || over || marking) return;
  gameId++; stopThinking(); busy = false;
  Q.reset();
  if (vsCpu()) turn = me;   // you resign, even while the computer is thinking
  over = true; store.set(SAVE, null); render(); hist.end();
  if (vsCpu()) { score.add('lose'); showResult('lose', 'You resigned', 'The computer wins this one.'); }
  else showResult('win', (turn === 1 ? 'White' : 'Black') + ' wins', name(turn) + ' resigned.');
  setStatus(name(turn) + (turn === me && vsCpu() ? ' resigned' : ' resigns'), 'neutral');
});
$('new-game').addEventListener('click', async () => { if (!onlineOn && (await confirmNewGame())) newGame(); });
['new-game', 'undo', 'resign'].forEach((id) => $(id).classList.add('online-hide'));
ol = online('go', {
  reset: () => newGame(),
  apply: (t) => {
    if (t === 'p') return Q.run(() => true, () => pass(true));
    move(Number(t), null, true);
  },
  seatName: (s) => (s === 0 ? 'Black (first)' : 'White'),
  over: () => over,
  onlineChanged: (on) => { onlineOn = on; document.body.classList.toggle('online', on); render(); }
});
$('again').addEventListener('click', newGame);
window.addEventListener('pagehide', save);
if (roomInLink || !resume()) newGame();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
