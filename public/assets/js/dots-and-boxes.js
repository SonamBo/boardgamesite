// Dots and Boxes: take turns drawing a line between two dots. Close a box to claim it and go again.
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, sideSwitch, movesFirst, animationSwitch, drawIn, fadeIn, animating, stopAnimations, hintButton, tapConfirm, gameInProgress, confirmNewGame, askResume, askCard, modeName } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { think, stopThinking, hintMove } from './think.js';
import { online, roomInLink } from './online.js';
import { allLines as linesOf } from './dots-ai.js';
import { dotsSvg } from './dots-board.js';

const $ = (id) => document.getElementById(id);
const SIZE_KEY = 'bgs-dots-size', SAVE = 'bgs-dots-game';
const score = record('dots');
const getLevel = levelSwitch('dots', () => newGame());   // a new level starts a new game (it asks first)
const getOpp = opponentSwitch('dots', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'Player 1', p2: 'Player 2' });
let onlineOn = roomInLink, ol = null;
const vsCpu = () => !onlineOn && getOpp() === 'cpu';
animationSwitch();
const tap2 = tapConfirm({ large: () => n >= 6 });   // on the 6×6 board: tap once to preview, again to draw
const humanTurn = () => !busy && !over && !animating() && (onlineOn ? ol.myTurn() : !(vsCpu() && turn === 2));
// Against the computer you draw the first line, the second, or either at random. You are always player 1.
const getSide = sideSwitch('dots', ['first', 'second', 'random'], () => newGame());
let gameNo = 0;   // a computer move still waiting when a new game starts is dropped
// Show hint: Easy and Medium, against the computer
const hint = hintButton({
  shown: () => vsCpu() && ['easy', 'medium'].includes(getLevel()),
  find: () => {
    if (!humanTurn()) return null;
    const at = lines.size, game = gameNo;   // worked out in the background; dropped if a line is drawn meanwhile
    return hintMove('dots', [[...lines], n, 'hint']).then((id) => (lines.size === at && game === gameNo ? [...svg.querySelectorAll('.hit')].filter((l) => l.dataset.id === id) : null));
  }
});
const undoBtn = $('undo'), resignBtn = $('resign');
const svg = $('db-board');

let n = [3, 4, 5, 6].includes(store.get(SIZE_KEY, 4)) ? store.get(SIZE_KEY, 4) : 4;
// lines: ids "h:r:c" (r 0..n, c 0..n-1) and "v:r:c" (r 0..n-1, c 0..n)
let lines, owner, turn, scores, over, busy, started, lastLine;
// positions before each line, for Undo (vs the computer it takes back your line and its replies)
let history = [];

const allLines = () => linesOf(n);
const sidesOf = (r, c) => ['h:' + r + ':' + c, 'h:' + (r + 1) + ':' + c, 'v:' + r + ':' + c, 'v:' + r + ':' + (c + 1)];
function boxesOf(id) {
  const [t, r, c] = [id[0], +id.split(':')[1], +id.split(':')[2]];
  const out = [];
  if (t === 'h') { if (r > 0) out.push([r - 1, c]); if (r < n) out.push([r, c]); }
  else { if (c > 0) out.push([r, c - 1]); if (c < n) out.push([r, c]); }
  return out;
}
const count = (L, r, c) => sidesOf(r, c).filter((s) => L.has(s)).length;

// play a line: returns how many boxes it closed
function draw(id, p) {
  lines.add(id); lastLine = id;
  let closed = 0;
  for (const [r, c] of boxesOf(id)) if (count(lines, r, c) === 4) { owner[r * n + c] = p; closed++; }
  return closed;
}

// ---------- Drawing ----------
// Tab reaches one line; the arrow keys go to the nearest line that can still be drawn in that direction.
let cursor = 'h:0:0';
const middle = (id) => { const [t, r, c] = id.split(':'); return t === 'h' ? [Number(c) + 0.5, Number(r)] : [Number(c), Number(r) + 0.5]; };
const nearest = (id, way = null) => {
  const [x, y] = middle(id);
  let best = null, near = Infinity;
  for (const l of allLines()) {
    if (lines.has(l) || l === id) continue;
    const [a, b] = middle(l), along = way ? (a - x) * way[0] + (b - y) * way[1] : 0, across = way ? Math.abs((a - x) * way[1]) + Math.abs((b - y) * way[0]) : Math.hypot(a - x, b - y);
    if (way && along <= 0) continue;
    if (along + across * 2 < near) { near = along + across * 2; best = l; }
  }
  return best;
};
function render() {
  if (lines.has(cursor) || !allLines().includes(cursor)) cursor = nearest(allLines().includes(cursor) ? cursor : 'h:0:0') || (lines.has('h:0:0') ? cursor : 'h:0:0');
  const typing = svg.contains(document.activeElement);   // a redraw must not lose a keyboard player's place
  svg.innerHTML = dotsSvg({ n, lines, owner, last: lastLine, tab: (id) => (id === cursor ? 0 : -1) });
  if (typing) svg.querySelector('.hit[tabindex="0"]')?.focus({ preventScroll: true });
  svg.classList.toggle('wait', !humanTurn());
  resignBtn.disabled = over || !started || onlineOn;
  undoBtn.disabled = busy || over || onlineOn || !(vsCpu() ? history.some((h) => h.turn === 1) : history.length);
  $('score-you').textContent = String(scores[1]);
  $('score-cpu').textContent = String(scores[2]);
  $('row-you').classList.toggle('turn-you', turn === 1 && !over);
  $('row-cpu').classList.toggle('turn-cpu', turn === 2 && !over);
}

async function move(id, p, remote = false) {
  tap2.clear();
  history.push({ lines: new Set(lines), owner: owner.slice(), turn, scores: scores.slice(), lastLine });
  cursor = id;
  if (!started && (!vsCpu() || p === 1)) { started = true; track('game_start', { game: 'dots-and-boxes', opponent: getOpp(), size: n }); }
  const before = owner.slice();
  const closed = draw(id, p);
  scores[p] += closed;
  play(closed ? 'found' : 'place');
  if (onlineOn && !remote) ol.send(id, (closed ? p : 3 - p) - 1, lines.size === allLines().length);
  // draw the new line in, then colour any boxes it closed
  const show = () => {
    drawIn(svg.querySelector('.ln.last'), 200);
    owner.forEach((o, k) => { if (o && !before[k]) fadeIn(svg.querySelector('.bx[data-b="' + k + '"]'), 260); });
  };
  if (lines.size === allLines().length) { render(); show(); return finish(); }
  if (!closed) turn = 3 - p;
  save();
  render();
  show();
  if (onlineOn) { setStatus(ol.myTurn() ? (closed && p === ol.mySeat() + 1 ? 'You closed a box: go again' : 'Your turn') : 'Waiting for your friend', ol.myTurn() ? '' : 'cpu'); return; }
  const who = vsCpu() ? (turn === 1 ? 'Your turn' : 'Computer is thinking…') : (turn === 1 ? 'Player 1’s turn' : 'Player 2’s turn');
  setStatus(closed ? (p === 1 && vsCpu() ? 'You closed ' : (vsCpu() ? 'The computer closed ' : 'Player ' + p + ' closed ')) + (closed === 1 ? 'a box' : 'two boxes') + ': go again' : who, turn === 2 ? 'cpu' : '');
  if (vsCpu() && turn === 2) cpuTurn();
}
async function cpuTurn() {
  const g = gameNo;
  busy = true; render();
  // in the background (think.js), at a natural pace; a line after closing a box comes a little sooner
  const id = await think('dots', [[...lines], n, getLevel()], { minMs: lastLine && history.length && history[history.length - 1].turn === 2 ? 500 : 700 });
  if (g !== gameNo) return;
  busy = false; move(id, 2);
}

function finish(resigned = 0) {
  over = true;
  clear();
  render();
  const [a, b] = [scores[1], scores[2]];
  const res = resigned ? (resigned === 1 ? 'lose' : 'win') : a > b ? 'win' : a < b ? 'lose' : 'draw';
  if (onlineOn) {
    const me = ol.mySeat() + 1, [mine, theirs] = [scores[me], scores[3 - me]];
    const r = mine > theirs ? 'win' : mine < theirs ? 'lose' : 'draw';
    showResult(r, r === 'win' ? 'You win!' : r === 'lose' ? 'Your friend wins' : 'It’s a draw', 'Boxes: you ' + mine + ', your friend ' + theirs + '.');
    setStatus('Game over: ' + mine + ' to ' + theirs, r === 'lose' ? 'cpu' : '');
    play(r === 'lose' ? 'lose' : 'win', 0.1);
    track('game_end', { game: 'dots-and-boxes', result: r, mode: 'online' });
    return;
  }
  if (vsCpu()) { score.add(res); showResult(res, res === 'win' ? 'You won!' : resigned ? 'You resigned' : res === 'lose' ? 'The computer won' : 'It’s a draw', 'Boxes: you ' + a + ', computer ' + b + '.'); }
  else showResult(res === 'draw' ? 'draw' : 'win', res === 'draw' ? 'It’s a draw' : (res === 'win' ? 'Player 1' : 'Player 2') + ' wins!', 'Boxes: ' + a + ' to ' + b + '.');
  setStatus('Game over: ' + a + ' to ' + b, res === 'lose' && vsCpu() ? 'cpu' : '');
  play(res === 'lose' && vsCpu() ? 'lose' : 'win', 0.1);
  track('game_end', { game: 'dots-and-boxes', result: res });
}

const clear = () => store.set(SAVE, null);
const save = () => { if (started && !over && !onlineOn) store.set(SAVE, { n, mode: getOpp(), side: getSide(), first: history[0].turn, lines: [...lines] }); };
// Pick up an unfinished game after a refresh or a return visit: its lines are drawn again from the start.
function resume() {
  const g = store.get(SAVE, null);
  if (!g || !Array.isArray(g.lines) || !g.lines.length || g.n !== n || g.mode !== getOpp() || (vsCpu() && g.side !== getSide())) return false;
  fresh();
  turn = g.first === 2 ? 2 : 1;
  const all = new Set(allLines());
  for (const id of g.lines) {
    if (!all.has(id) || lines.has(id)) { clear(); return false; }
    history.push({ lines: new Set(lines), owner: owner.slice(), turn, scores: scores.slice(), lastLine });
    const closed = draw(id, turn);
    scores[turn] += closed;
    if (!closed) turn = 3 - turn;
  }
  if (lines.size === all.size) { clear(); return false; }
  started = true;
  $('result').hidden = true;
  busy = true; render();   // the saved game shows behind the question
  askResume(modeName(!vsCpu(), getLevel(), n + '×' + n), { level: true }).then((ok) => {
    busy = false;
    if (!ok) return newGame();
    render();
    if (vsCpu() && turn === 2) { setStatus('Computer is thinking…', 'cpu'); return cpuTurn(); }
    setStatus((vsCpu() ? 'Your' : turn === 1 ? 'Player 1’s' : 'Player 2’s') + ' turn: draw a line', !vsCpu() && turn === 2 ? 'cpu' : '');
  });
  return true;
}
function fresh() {
  lines = new Set(); owner = new Array(n * n).fill(0); turn = 1; history = []; scores = [0, 0, 0]; over = false; busy = false; started = false; lastLine = null; cursor = 'h:0:0';
}
function newGame() {
  gameNo++;
  stopThinking();
  clear();
  stopAnimations();
  hint.reset();
  fresh();
  if (vsCpu() && !movesFirst(getSide())) turn = 2;   // the computer draws first
  $('result').hidden = true;
  render();
  if (onlineOn) setStatus(ol.myTurn() ? 'Your turn: draw a line' : 'Waiting for your friend', ol.myTurn() ? '' : 'cpu');
  else if (turn === 2) { setStatus('Computer is thinking…', 'cpu'); cpuTurn(); }
  else setStatus((vsCpu() ? 'Your' : 'Player 1’s') + ' turn: draw a line', '');
}
svg.addEventListener('click', (e) => {
  const l = e.target.closest('.hit');
  if (!l || !humanTurn()) return;
  // a click from the keyboard (detail 0) draws straight away; a tap may ask for a second tap first
  if (e.detail === 0 || tap2.ok(l.dataset.id, l, turn)) move(l.dataset.id, turn);
});
svg.addEventListener('keydown', (e) => {
  const l = e.target.closest('.hit');
  if (!l || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); l.dispatchEvent(new MouseEvent('click', { bubbles: true })); return; }
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!way) return;
  e.preventDefault();
  const to = nearest(l.dataset.id, way);
  if (!to) return;
  l.setAttribute('tabindex', '-1');
  cursor = to;
  const el = svg.querySelector('.hit[data-id="' + to + '"]');
  el.setAttribute('tabindex', '0'); el.focus();
});
document.querySelectorAll('[data-dsize]').forEach((b) => {
  b.setAttribute('aria-pressed', String(Number(b.dataset.dsize) === n));
  b.addEventListener('click', async () => {
    if (Number(b.dataset.dsize) === n || !(await confirmNewGame())) return;
    n = Number(b.dataset.dsize); store.set(SIZE_KEY, n);
    document.querySelectorAll('[data-dsize]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.dsize) === n)));
    newGame();
  });
});
$('new-game').addEventListener('click', async () => { if (!onlineOn && (await confirmNewGame())) newGame(); });
resignBtn.addEventListener('click', async () => {
  if (over || !started || onlineOn) return;
  const id = gameNo;
  if (!(await askCard({ title: 'Resign this game?', text: vsCpu() ? 'It will count as a loss.' : '', yes: 'Resign', no: 'Keep playing', focusNo: true })) || id !== gameNo || over) return;
  gameNo++; stopThinking(); stopAnimations(); busy = false;
  finish(vsCpu() ? 1 : turn);
});
resignBtn.classList.add('online-hide');
$('again').addEventListener('click', () => { if (!onlineOn) newGame(); });
$('new-game').classList.add('online-hide');
$('again').classList.add('online-hide');
undoBtn.addEventListener('click', () => {
  if (busy || over || onlineOn || !history.length) return;
  // vs the computer, take back your line and the computer's replies
  let h = history.pop();
  while (vsCpu() && h.turn !== 1 && history.length) h = history.pop();
  if (vsCpu() && h.turn !== 1) { history.push(h); return; }
  ({ lines, owner, turn, scores, lastLine } = h);
  // back to before your first line: no game to lose, so nothing to save or ask about
  started = vsCpu() ? history.some((x) => x.turn === 1) : history.length > 0;
  if (started) save(); else clear();
  play('card');
  render();
  setStatus((vsCpu() ? 'Your' : turn === 1 ? 'Player 1’s' : 'Player 2’s') + ' turn: draw a line', !vsCpu() && turn === 2 ? 'cpu' : '');
});
undoBtn.classList.add('online-hide');
// the board size can't change during an online game: it's set by whoever made the link
document.querySelector('[data-dsize]').parentElement.classList.add('online-hide');
document.querySelector('[data-dsize]').parentElement.previousElementSibling?.classList.add('online-hide');
ol = online('dots-and-boxes', {
  reset: () => newGame(),
  apply: (t) => { if (/^[hv]:\d+:\d+$/.test(t) && !lines.has(t)) move(t, turn, true); },
  seatName: (s) => (s === 0 ? 'Player 1 (first)' : 'Player 2'),
  variant: (v) => {
    if (v && [3, 4, 5, 6].includes(Number(v))) { n = Number(v); document.querySelectorAll('[data-dsize]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.dsize) === n))); }
    return String(n);
  },
  over: () => over,
  onlineChanged: (on) => { onlineOn = on; document.body.classList.toggle('online', on); render(); }
});
if (roomInLink || !resume()) newGame();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
