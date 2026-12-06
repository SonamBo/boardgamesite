// Snakes and Ladders: race from 1 to 100. Ladders take you up, snakes take you down.
import { store } from './site.js';
import { setStatus, record, showResult, animationSwitch, animSpeed, slide, pause, gameInProgress, confirmNewGame, stopAnimations, askResume } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { makeDie, paintDie, tumble, pace, gameGuard, d6 } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const score = record('snakes', { draws: false });
// Our own board: ladders go up, snakes go down.
export const LADDERS = { 3: 22, 8: 30, 21: 42, 28: 76, 36: 57, 50: 67, 71: 92, 80: 99 };
export const SNAKES = { 32: 10, 48: 26, 62: 18, 74: 53, 88: 24, 95: 56, 97: 78, 44: 23 };
// Four strong colours that stay apart for colour-blind players, each with a letter on the pawn
const COLOURS = ['#E2A82B', '#B3243B', '#1E8079', '#2B3F8C'];
const SNAKE_COLOURS = { 32: '#7B3FA0', 48: '#E07B1F', 62: '#2E8B3A', 74: '#17908A', 88: '#2F6FC0', 95: '#C8312F', 97: '#2E8B3A', 44: '#C8312F' };
const OPP_KEY = 'bgs-snakes-opp', N_KEY = 'bgs-snakes-n', SAVE = 'bgs-snakes-game';
const guard = gameGuard();

let opp = store.get(OPP_KEY, 'cpu') === 'friend' ? 'friend' : 'cpu';
let n = [2, 3, 4].includes(store.get(N_KEY, 2)) ? store.get(N_KEY, 2) : 2;
let pos, turn, over, busy, started;
const die = makeDie($('sl-die'));
const names = () => Array.from({ length: n }, (_, p) => (opp === 'cpu' ? (p ? 'Computer' + (n > 2 ? ' ' + p : '') : 'You') : 'Player ' + (p + 1)));
const letters = () => Array.from({ length: n }, (_, p) => (opp === 'cpu' ? (p ? (n > 2 ? 'C' + p : 'C') : 'Y') : 'P' + (p + 1)));
const human = (p) => opp === 'friend' || p === 0;
const tone = (p) => (opp === 'cpu' && p ? 'cpu' : '');

// square number (1–100) → x, y (centre) on a 10×10 grid, snaking back and forth from the bottom left
function xy(sq) {
  const i = sq - 1, row = Math.floor(i / 10), col = row % 2 ? 9 - (i % 10) : i % 10;
  return [col * 10 + 5, (9 - row) * 10 + 5];
}

// ---------- The board ----------
// a wavy snake from head (a) to tail (b): the spine points, its width tapering to the tail
function snakeSpine(a, b) {
  const [x1, y1] = xy(a), [x2, y2] = xy(b);
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
  const waves = Math.max(1.5, Math.round(len / 18) + 0.5), amp = Math.min(3, 1.2 + len / 30);
  const pts = [];
  for (let k = 0; k <= 40; k++) {
    const t = k / 40, w = Math.sin(t * Math.PI * waves) * amp * Math.sin(Math.PI * Math.min(1, t * 1.6 + 0.1));
    pts.push([x1 + dx * t + nx * w, y1 + dy * t + ny * w]);
  }
  return pts;
}
const f = (v) => v.toFixed(2);
function snakeSvg(a, b, colour) {
  const pts = snakeSpine(a, b);
  // the body as a filled outline: wide at the head, thin at the tail
  const left = [], right = [];
  pts.forEach(([x, y], k) => {
    const [px, py] = pts[Math.max(0, k - 1)], [qx, qy] = pts[Math.min(pts.length - 1, k + 1)];
    const tx = qx - px, ty = qy - py, tl = Math.hypot(tx, ty) || 1, w = 1.75 * (1 - (k / pts.length) * 0.8);
    left.push(f(x - ty / tl * w) + ' ' + f(y + tx / tl * w));
    right.push(f(x + ty / tl * w) + ' ' + f(y - tx / tl * w));
  });
  const body = 'M' + left.join(' L') + ' L' + right.reverse().join(' L') + 'Z';
  const spots = pts.filter((_, k) => k > 2 && k < 36 && k % 4 === 0).map(([x, y], k) => '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(0.55 - k * 0.03) + '"/>').join('');
  const [hx, hy] = pts[0], [nx2, ny2] = pts[2];
  const ang = Math.atan2(hy - ny2, hx - nx2) * 180 / Math.PI;
  return '<g class="snake" style="--c:' + colour + '"><path class="body" d="' + body + '"/><g class="spots">' + spots + '</g>' +
    '<g transform="translate(' + f(hx) + ' ' + f(hy) + ') rotate(' + f(ang) + ')"><path class="tongue" d="M1.9 0 L3.1 0 M3.1 0 L3.6 -.45 M3.1 0 L3.6 .45"/>' +
    '<ellipse class="head" rx="2.1" ry="1.6"/><circle class="eye" cx=".7" cy="-.75" r=".42"/><circle class="eye" cx=".7" cy=".75" r=".42"/>' +
    '<circle class="pupil" cx=".85" cy="-.75" r=".2"/><circle class="pupil" cx=".85" cy=".75" r=".2"/></g></g>';
}
function ladderSvg(a, b) {
  const [x1, y1] = xy(a), [x2, y2] = xy(b);
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), ox = -dy / len * 1.7, oy = dx / len * 1.7;
  const line = (ax, ay, bx, by, c) => '<line class="' + c + '" x1="' + f(ax) + '" y1="' + f(ay) + '" x2="' + f(bx) + '" y2="' + f(by) + '"/>';
  // start and end a little beyond the square centres
  const s = -0.04, e = 1.04;
  let rails = '', rungs = '';
  for (const sgn of [1, -1]) {
    const ax = x1 + dx * s + ox * sgn, ay = y1 + dy * s + oy * sgn, bx = x1 + dx * e + ox * sgn, by = y1 + dy * e + oy * sgn;
    rails += line(ax, ay, bx, by, 'edge') + line(ax, ay, bx, by, 'wood');
  }
  const count = Math.max(3, Math.round(len / 3.2));
  for (let k = 1; k < count; k++) {
    const t = k / count, cx = x1 + dx * t, cy = y1 + dy * t;
    rungs += line(cx + ox, cy + oy, cx - ox, cy - oy, 'edge rung') + line(cx + ox, cy + oy, cx - ox, cy - oy, 'wood rung');
  }
  return '<g class="ladder">' + rungs + rails + '</g>';
}
function drawBoard() {
  const svg = $('sl-board');
  let h = '<rect class="frame" x="0" y="0" width="100" height="100" rx="1.5"/>';
  for (let sq = 1; sq <= 100; sq++) {
    const [x, y] = xy(sq);
    // a true checkerboard, from the square's drawn column and row
    const dark = ((x - 5) / 10 + (y - 5) / 10) % 2;
    h += '<rect x="' + (x - 5) + '" y="' + (y - 5) + '" width="10" height="10" class="' + (sq === 100 ? 'goal' : sq === 1 ? 'start' : dark ? 'sq2' : 'sq1') + '"/>';
  }
  h += '<path class="grid" d="' + Array.from({ length: 9 }, (_, k) => 'M' + (k + 1) * 10 + ' 0V100M0 ' + (k + 1) * 10 + 'H100').join('') + '"/>';
  // the finish and start marks
  const [gx, gy] = xy(100), [sx, sy] = xy(1);
  h += '<g class="trophy" transform="translate(' + gx + ' ' + (gy + 0.8) + ')"><path d="M-2 -2.6h4v1.3a2 2 0 0 1-4 0zM-.45 .6h.9v1.2h1.1v.8h-3.1v-.8h1.1zM-2 -2.2h-.9a1 1 0 0 0 1 1.6M2 -2.2h.9a1 1 0 0 1-1 1.6"/></g>';
  h += '<text class="mark" x="' + gx + '" y="' + (gy + 4.2) + '">FINISH</text>';
  h += '<g class="flag" transform="translate(' + (sx + 1.2) + ' ' + (sy - 0.5) + ')"><path class="pole" d="M-1.6 -2.6V2.6"/><path class="cloth" d="M-1.6 -2.6l3.2 1.1-3.2 1.1z"/></g>';
  h += '<text class="mark start" x="' + sx + '" y="' + (sy + 4.2) + '">START</text>';
  for (const [a, b] of Object.entries(LADDERS)) h += ladderSvg(+a, b);
  for (const [a, b] of Object.entries(SNAKES)) h += snakeSvg(+a, b, SNAKE_COLOURS[a]);
  // numbers last, with a cream halo, so a snake or ladder never hides one
  for (let sq = 1; sq <= 100; sq++) {
    const [x, y] = xy(sq);
    h += '<text x="' + (x - 4.3) + '" y="' + (y - 1.6) + '" class="num">' + sq + '</text>';
  }
  h += '<g id="sl-tokens"></g>';
  svg.innerHTML = h;
  // for screen readers: where every ladder and snake goes
  $('sl-layout').textContent = 'Ladders: ' + Object.entries(LADDERS).map(([a, b]) => a + ' to ' + b).join(', ') + '. Snakes: ' + Object.entries(SNAKES).sort((p, q) => q[0] - p[0]).map(([a, b]) => a + ' to ' + b).join(', ') + '.';
}

// counters sharing a square fan out into its corners
const FAN = [[[0, 0]], [[-2.1, 0], [2.1, 0]], [[-2.1, -1.6], [2.1, -1.6], [0, 2]], [[-2.1, -1.8], [2.1, -1.8], [-2.1, 2], [2.1, 2]]];
function tokenAt(p) {
  const sq = pos[p], [x, y] = xy(sq);
  const same = pos.map((s, q) => (s === sq ? q : -1)).filter((q) => q >= 0);
  const [ox, oy] = same.length > 1 ? FAN[same.length - 1][same.indexOf(p)] : [0, 0.6];
  return [x + ox, y + oy];
}
// the outer group is the one that slides (a CSS transform), the inner one holds the position
const pawn = (p, cx, cy, now) => '<g class="tok' + (now ? ' now' : '') + '" data-p="' + p + '" style="--c:' + COLOURS[p] + '"><g transform="translate(' + f(cx) + ' ' + f(cy) + ')">' +
  '<path class="pb" d="M-2 2.4 Q-2 1 -0.9 0.4 Q-1.5 -0.3 -1.5 -1.1 A1.5 1.5 0 1 1 1.5 -1.1 Q1.5 -0.3 0.9 0.4 Q2 1 2 2.4Z"/>' +
  '<text class="pl" y="1.85">' + letters()[p] + '</text></g></g>';
function drawTokens() {
  const g = document.getElementById('sl-tokens');
  // whoever's turn it is is drawn last, on top
  const order = pos.map((_, p) => p).sort((a, b) => (a === turn) - (b === turn));
  g.innerHTML = order.map((p) => { const [cx, cy] = tokenAt(p); return pawn(p, cx, cy, p === turn && !over); }).join('');
  $('sl-players').innerHTML = names().map((nm, p) => '<p class="' + (p === turn && !over ? 'now' : '') + '"><i style="background:' + COLOURS[p] + '">' + letters()[p] + '</i><b>' + nm + '</b><span>' + 'Square ' + pos[p] + '</span></p>').join('');
  $('roll').disabled = over;
  $('roll').setAttribute('aria-disabled', String(busy || !human(turn)));
}
const tokEl = (p) => $('sl-tokens').querySelector('[data-p="' + p + '"]');
// the screen point of board coordinates (x, y)
function pt(x, y) { const m = $('sl-board').getScreenCTM(); return { x: m.a * x + m.e, y: m.d * y + m.f }; }
const sqPt = (sq) => { const [x, y] = xy(sq); return pt(x, y + 0.6); };

// hop square by square (on Fast, a computer's counter goes straight there)
async function step(p, to, g) {
  const from = pos[p];
  if (from === to) return;
  if (!human(p) && animSpeed() === 'fast') {
    await slide(tokEl(p), [sqPt(to)], 260);
    if (!guard.live(g)) return;
    pos[p] = to; drawTokens(); play('select');
    return;
  }
  const dir = to > from ? 1 : -1;
  for (let s = from + dir; dir > 0 ? s <= to : s >= to; s += dir) {
    await slide(tokEl(p), [sqPt(s)], 150);
    if (!guard.live(g)) return;
    pos[p] = s; drawTokens(); play('select');
  }
}

async function roll() {
  if (over || busy) return;
  const g = guard.now();
  if (!started) { started = true; track('game_start', { game: 'snakes-and-ladders', players: n, opponent: opp }); watchProgress(); }
  busy = true;
  drawTokens();
  const fromRoll = document.activeElement === $('roll');
  const p = turn, v = d6();
  await tumble((vv) => paintDie(die, vv[0]), [0], [v]);
  if (!guard.live(g)) return;
  paintDie(die, v);
  const nm = names()[p], you = p === 0 && opp === 'cpu';
  let target = pos[p] + v, bounced = false;
  if (target > 100) {
    // need the exact number to finish: bounce back off 100
    await step(p, 100, g);
    if (!guard.live(g)) return;
    target = 200 - target; bounced = true;
  }
  await step(p, target, g);
  if (!guard.live(g)) return;
  let msg = nm + ' rolled ' + v + ': square ' + pos[p] + (bounced ? ' (bounced back off 100)' : '');
  if (LADDERS[pos[p]]) {
    const a = pos[p], b = LADDERS[a];
    msg = nm + ' rolled ' + v + ' and climbed a ladder from ' + a + ' to ' + b + '!';
    setStatus(msg, tone(p));
    play('king'); await pause(250);
    if (!guard.live(g)) return;
    await slide(tokEl(p), [sqPt(b)], 560);   // up the ladder
    if (!guard.live(g)) return;
    pos[p] = b; drawTokens(); await pause(250);
  } else if (SNAKES[pos[p]]) {
    const a = pos[p], b = SNAKES[a];
    msg = 'Oh no! ' + nm + ' rolled ' + v + ' and slid down a snake from ' + a + ' to ' + b;
    setStatus(msg, opp === 'cpu' && p ? 'cpu' : 'neutral');
    play('error'); await pause(250);
    if (!guard.live(g)) return;
    // down the snake's own curves, head to tail
    const spine = snakeSpine(a, b).filter((_, k) => k % 5 === 0 || k === 40).map(([x, y]) => pt(x, y + 0.6));
    await slide(tokEl(p), spine.slice(1), 620 / spine.length);
    if (!guard.live(g)) return;
    pos[p] = b; drawTokens(); await pause(250);
  } else setStatus(msg, tone(p));
  if (!guard.live(g)) return;
  if (pos[p] === 100) { busy = false; return finish(p); }
  // a 6 earns another roll
  if (v !== 6) turn = (turn + 1) % n;
  else setStatus(msg + '. A 6: ' + (you ? 'roll again!' : nm + ' rolls again'), tone(p));
  busy = false;
  save();
  drawTokens();
  if (fromRoll && human(turn)) $('roll').focus({ preventScroll: true });
  if (!human(turn)) {
    await pace(650);
    if (!guard.live(g)) return;
    roll();
  } else if (opp === 'friend' || v !== 6) setStatus(msg + '. ' + (opp === 'cpu' ? 'Your' : names()[turn] + '’s') + ' turn', '');
}

function finish(p) {
  over = true;
  store.set(SAVE, null);
  drawTokens();
  const nm = names()[p];
  if (opp === 'cpu') {
    const res = p === 0 ? 'win' : 'lose';
    score.add(res);
    showResult(res, p === 0 ? 'You won!' : nm + ' won', p === 0 ? 'First to square 100.' : 'You reached square ' + pos[0] + '.');
    play(p === 0 ? 'win' : 'lose', 0.1);
    track('game_end', { game: 'snakes-and-ladders', result: res });
  } else {
    showResult('win', nm + ' wins!', 'First to square 100.');
    play('win', 0.1);
  }
  setStatus(nm + (p === 0 && opp === 'cpu' ? ' win!' : ' wins!'));
}

// ---------- New game, save and resume ----------
function newGame() {
  guard.start();
  stopAnimations();
  pos = new Array(n).fill(1); turn = 0; over = false; busy = false; started = false;
  $('result').hidden = true;
  store.set(SAVE, null);
  paintDie(die, 0);
  drawTokens();
  setStatus((opp === 'cpu' ? 'Your' : 'Player 1’s') + ' turn: roll', '');
}
function save() {
  if (over || !started) return;
  store.set(SAVE, { opp, n, pos, turn });
}
function resume() {
  const g = store.get(SAVE, null);
  if (!g || g.opp !== opp || g.n !== n || !Array.isArray(g.pos) || g.pos.length !== n || !g.pos.every((s) => Number.isInteger(s) && s >= 1 && s < 100)) return false;
  guard.start();
  pos = g.pos; turn = (g.turn | 0) % n; over = false; busy = true; started = true;
  $('result').hidden = true;
  paintDie(die, 0);
  drawTokens();
  askResume((opp === 'cpu' ? 'Against ' + (n - 1) + (n === 2 ? ' computer' : ' computers') : n + ' players') + ' · ' + names().map((nm, p) => nm + ' on ' + pos[p]).join(', ')).then((ok) => {
    busy = false;
    if (!ok) { store.set(SAVE, null); return newGame(); }
    watchProgress();
    drawTokens();
    if (!human(turn)) roll();
    else setStatus((opp === 'cpu' ? 'Your' : names()[turn] + '’s') + ' turn: roll', '');
  });
  return true;
}
addEventListener('pagehide', () => { if (!busy) save(); });

function paintSegs() {
  document.querySelectorAll('[data-sopp]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sopp === opp)));
  document.querySelectorAll('[data-sn]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.sn) === n)));
}
document.querySelectorAll('[data-sopp]').forEach((b) => b.addEventListener('click', async () => { if (b.dataset.sopp === opp || !(await confirmNewGame())) return; opp = b.dataset.sopp; store.set(OPP_KEY, opp); paintSegs(); newGame(); }));
document.querySelectorAll('[data-sn]').forEach((b) => b.addEventListener('click', async () => { if (Number(b.dataset.sn) === n || !(await confirmNewGame())) return; n = Number(b.dataset.sn); store.set(N_KEY, n); paintSegs(); newGame(); }));
$('roll').addEventListener('click', () => { if (human(turn)) roll(); });
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, .resume-card')) return;
  const k = e.key.toLowerCase();
  // Space on a focused button presses that button, as usual
  if (k === 'r' || (k === ' ' && !e.target.closest?.('button'))) { e.preventDefault(); if (human(turn)) roll(); }
});
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
// a game under way: New game and the settings ask first; against the computers quitting counts as a loss
function watchProgress() {
  gameInProgress(() => started && !over, opp === 'cpu' ? { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); store.set(SAVE, null); } } : {});
}
animationSwitch();
drawBoard();
paintSegs();
if (!resume()) newGame();
