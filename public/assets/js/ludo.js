// Ludo: race your four counters round the board and into your home. Roll a 6 to bring a counter out.
// Land on an opponent to send them back to base (not on the starred safe squares).
import { store } from './site.js';
import { setStatus, record, showResult, animationSwitch, slide, gameInProgress, confirmNewGame, levelSwitch, askResume, stopAnimations } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { makeDie, paintDie, tumble, pace, gameGuard, d6 } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const score = record('ludo', { draws: false });
const OPP_KEY = 'bgs-ludo-opp', N_KEY = 'bgs-ludo-n', SAVE = 'bgs-ludo-game';
const getLevel = levelSwitch('ludo', () => newGame());
const guard = gameGuard();
let opp = store.get(OPP_KEY, 'cpu') === 'friend' ? 'friend' : 'cpu';
let n = store.get(N_KEY, 4) === 2 ? 2 : 4;

// The 52-square track, clockwise, starting at red's first square.
const TRACK = [];
const run = (r, c, dr, dc, k) => { for (let i = 0; i < k; i++) TRACK.push([r + dr * i, c + dc * i]); };
run(6, 1, 0, 1, 5); run(5, 6, -1, 0, 6); run(0, 7, 0, 1, 2); run(1, 8, 1, 0, 5); run(6, 9, 0, 1, 6); run(7, 14, 1, 0, 2);
run(8, 13, 0, -1, 5); run(9, 8, 1, 0, 6); run(14, 7, 0, -1, 2); run(13, 6, -1, 0, 5); run(8, 5, 0, -1, 6); run(7, 0, -1, 0, 2);
// Classic bright colours: blue top left, green top right, yellow bottom right, red bottom left.
const COLOURS = [
  { name: 'Blue', fill: '#1F5FAE', dark: '#0E3770', light: '#7FB2EE', start: 0, home: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]], base: [1, 1] },
  { name: 'Green', fill: '#2E7D4F', dark: '#16492C', light: '#8DD1A6', start: 13, home: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]], base: [1, 10] },
  { name: 'Yellow', fill: '#E0A526', dark: '#94620C', light: '#FFE39A', start: 26, home: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]], base: [10, 10] },
  { name: 'Red', fill: '#B3243B', dark: '#6A0E1E', light: '#F0909E', start: 39, home: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]], base: [10, 1] }
];
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const END = 56; // 0–50 track, 51–55 home column, 56 home

let seats, tokens, turn, rolled, sixes, over, busy, started;
const die = makeDie($('lu-die'));
const human = (s) => opp === 'friend' || s === 0;
const label = (s) => (opp === 'cpu' ? (s === 0 ? 'You' : COLOURS[seats[s]].name) : COLOURS[seats[s]].name);
const tone = (s) => (opp === 'cpu' && s ? 'cpu' : '');

animationSwitch();
// ---------- Counters on the move ----------
const tokEl = (s, k) => document.querySelector('#lu-tokens .tok[data-s="' + s + '"][data-k="' + k + '"]');
// the screen point at the centre of the square a counter at position p is drawn on
function cellPt(c, p, k) {
  const [r, cc] = cellOf(c, p, k), m = $('lu-board').getScreenCTM();
  return { x: m.a * (cc * 10 + 5) + m.e, y: m.d * (r * 10 + 5) + m.f };
}

function cellOf(c, p, k) {
  const col = COLOURS[c];
  // the four places in the yard, centred on it (the yard's centre is half a square in from base + 1)
  if (p < 0) { const [r0, c0] = col.base; return [r0 + 0.5 + Math.floor(k / 2) * 2, c0 + 0.5 + (k % 2) * 2]; }
  if (p <= 50) return TRACK[(col.start + p) % 52];
  if (p <= 55) return col.home[p - 51];
  return [7, 7];
}

// a glossy pawn centred on (x, y): its shape is symmetric about that point, so sliding it lines up with squares
const pawn = (x, y, ci) => '<ellipse class="pw-sh" cx="' + x + '" cy="' + (y + 3.5) + '" rx="2.9" ry=".7"/>' +
  '<path d="M' + (x - 3) + ' ' + (y + 3.4) + 'Q' + (x - 3) + ' ' + (y + 1.4) + ' ' + (x - 1.3) + ' ' + (y + .2) + 'L' + (x - 1.1) + ' ' + (y - 1.2) + 'L' + (x + 1.1) + ' ' + (y - 1.2) +
  'L' + (x + 1.3) + ' ' + (y + .2) + 'Q' + (x + 3) + ' ' + (y + 1.4) + ' ' + (x + 3) + ' ' + (y + 3.4) + 'Z" fill="url(#lu-g' + ci + ')" stroke="' + COLOURS[ci].dark + '" stroke-width=".3"/>' +
  '<circle cx="' + x + '" cy="' + (y - 2.3) + '" r="1.9" fill="url(#lu-g' + ci + ')" stroke="' + COLOURS[ci].dark + '" stroke-width=".3"/>' +
  '<ellipse cx="' + (x - .6) + '" cy="' + (y - 2.9) + '" rx=".7" ry=".5" fill="#fff" opacity=".8"/>' +
  '<ellipse cx="' + (x - 1.2) + '" cy="' + (y + 2) + '" rx=".5" ry="1" fill="#fff" opacity=".45"/>';

// counters waiting in the yard are drawn larger, like pieces standing in their box
const big = (x, y, svg) => '<g transform="translate(' + x + ' ' + y + ') scale(1.55) translate(' + -x + ' ' + -y + ')">' + svg + '</g>';

function drawBoard() {
  let h = '<defs>' + COLOURS.map((col, ci) => '<radialGradient id="lu-g' + ci + '" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="' + col.light + '"/><stop offset=".55" stop-color="' + col.fill + '"/><stop offset="1" stop-color="' + col.dark + '"/></radialGradient>').join('') + '</defs>';
  const cell = (r, c, fill, cls = 'trk') => { h += '<rect x="' + c * 10 + '" y="' + r * 10 + '" width="10" height="10" fill="' + fill + '" class="' + cls + '"/>'; };
  for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) if ((r >= 6 && r <= 8) || (c >= 6 && c <= 8)) cell(r, c, '#FBF3E0');
  COLOURS.forEach((col, ci) => {
    const [r0, c0] = col.base;
    const x = (c0 - 1) * 10, y = (r0 - 1) * 10;
    h += '<rect x="' + x + '" y="' + y + '" width="60" height="60" fill="' + col.fill + '" class="base" data-c="' + ci + '"/>';
    h += '<rect x="' + (x + 9) + '" y="' + (y + 9) + '" width="42" height="42" rx="7" fill="#FBF3E0" class="yard"/>';
    for (let k = 0; k < 4; k++) { const [rr, cc] = cellOf(ci, -1, k); h += '<circle cx="' + (cc * 10 + 5) + '" cy="' + (rr * 10 + 5) + '" r="6.6" fill="' + col.fill + '" opacity=".12"/>'; }
    col.home.forEach(([r, c]) => cell(r, c, col.fill));
    const [sr, sc] = TRACK[col.start];
    cell(sr, sc, col.fill);
  });
  // the other safe squares are grey; every safe square carries a star (white on colour, white on grey)
  for (const i of SAFE) {
    const [r, c] = TRACK[i];
    if (!COLOURS.some((col) => col.start === i)) cell(r, c, '#E8D3A2');
    h += '<path class="star" transform="translate(' + (c * 10 + 5) + ' ' + (r * 10 + 5.3) + ')" d="M0-3.6L1.06-1.2L3.4-1.1L1.6.5L2.2 2.9L0 1.6L-2.2 2.9L-1.6.5L-3.4-1.1L-1.06-1.2Z"/>';
  }
  // an arrow on the square where each colour turns off the track towards home
  [[7, 0, 0], [0, 7, 90], [7, 14, 180], [14, 7, 270]].forEach(([r, c, deg], ci) => {
    h += '<path transform="translate(' + (c * 10 + 5) + ' ' + (r * 10 + 5) + ') rotate(' + deg + ')" d="M-1.2-2.4L1.4 0L-1.2 2.4" fill="none" stroke="' + COLOURS[ci].fill + '" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>';
  });
  // centre home triangles
  h += '<polygon points="60,60 75,75 60,90" fill="' + COLOURS[0].fill + '"/><polygon points="60,60 75,75 90,60" fill="' + COLOURS[1].fill + '"/>';
  h += '<polygon points="90,60 75,75 90,90" fill="' + COLOURS[2].fill + '"/><polygon points="60,90 75,75 90,90" fill="' + COLOURS[3].fill + '"/>';
  h += '<polygon points="60,60 90,60 90,90 60,90" class="centre-line"/>';
  h += '<g id="lu-tokens"></g>';
  $('lu-board').innerHTML = h;
}

function movable(s, v) {
  return tokens[s].map((p, k) => {
    if (p === END) return -1;
    if (p < 0) return v === 6 ? k : -1;
    return p + v <= END ? k : -1;
  }).filter((k) => k >= 0);
}
// where a counter is, in words
function where(s, k) {
  const p = tokens[s][k];
  if (p < 0) return 'in base';
  if (p === END) return 'home';
  return (END - p) + ' squares from home' + (p > 50 ? ', in the home column' : '');
}

function drawTokens() {
  const g = document.getElementById('lu-tokens');
  const can = rolled && human(turn) && !busy && !over ? movable(turn, rolled) : [];
  // group counters that share a square
  const at = new Map();
  seats.forEach((c, s) => tokens[s].forEach((p, k) => {
    const [r, cc] = cellOf(c, p, k);
    const key = r + ',' + cc;
    if (!at.has(key)) at.set(key, []);
    at.get(key).push([s, k]);
  }));
  let h = '';
  for (const [key, list] of at) {
    const [r, c] = key.split(',').map(Number);
    list.forEach(([s, k], idx) => {
      const off = list.length > 1 ? (idx - (list.length - 1) / 2) * 2.6 : 0;
      const live = s === turn && can.includes(k);
      // a lit counter's whole square is its tap area
      h += '<g class="tok' + (live ? ' can' : '') + '" data-s="' + s + '" data-k="' + k + '"' + (live ? ' role="button" tabindex="0"' : '') + ' aria-label="' + COLOURS[seats[s]].name + ' counter ' + (k + 1) + ', ' + where(s, k) + (live ? ', can move' : '') + '">' +
        (live ? '<rect class="hit" x="' + (c * 10) + '" y="' + (r * 10) + '" width="10" height="10"/>' : '') +
        '<g class="pw">' + (tokens[s][k] < 0 ? big(c * 10 + 5, r * 10 + 5, pawn(c * 10 + 5, r * 10 + 5, seats[s])) : pawn(c * 10 + 5 + off, r * 10 + 5, seats[s])) + '</g></g>';
    });
  }
  g.innerHTML = h;
  // whose turn: their base glows and the die takes their colour
  document.querySelectorAll('#lu-board .base').forEach((b) => b.classList.toggle('now', !over && Number(b.dataset.c) === seats[turn]));
  die.style.setProperty('--lu', COLOURS[seats[turn]].fill);
  die.classList.add('lu-die');
  $('roll').disabled = over;
  $('roll').setAttribute('aria-disabled', String(busy || !human(turn) || !!rolled));
  $('lu-players').innerHTML = seats.map((c, s) => '<p class="' + (s === turn && !over ? 'now' : '') + '"><i style="background:' + COLOURS[c].fill + '"></i><b>' + label(s) + '</b><span>' + tokens[s].filter((p) => p === END).length + ' / 4 home</span></p>').join('');
  paintDie(die, rolled || 0);
}

async function roll() {
  if (over || busy || rolled) return;
  const g = guard.now();
  if (!started) { started = true; track('game_start', { game: 'ludo', players: n, opponent: opp }); watchProgress(); }
  busy = true;
  const fromRoll = document.activeElement === $('roll');
  const v = d6();
  await tumble((vv) => paintDie(die, vv[0]), [0], [v]);
  if (!guard.live(g)) return;
  rolled = v;
  busy = false;
  sixes = v === 6 ? sixes + 1 : 0;
  const can = movable(turn, v);
  if (sixes === 3) { setStatus(label(turn) + ' rolled three 6s in a row: turn over', 'neutral'); drawTokens(); await pace(1200); if (!guard.live(g)) return; return endTurn(true); }
  if (!can.length) {
    setStatus(label(turn) + ' rolled ' + v + (tokens[turn].every((p) => p < 0 || p === END) ? '. Need a 6 to start' : '. No move'), human(turn) ? 'neutral' : 'cpu');
    drawTokens();
    await pace(1200);
    if (!guard.live(g)) return;
    return endTurn(true);
  }
  if (!human(turn)) { drawTokens(); await pace(450); if (!guard.live(g)) return; return move(cpuPick(can, v)); }
  // no real choice (every counter that can move is in base, or they all share a square): move straight away
  const spots = new Set(can.map((k) => tokens[turn][k] < 0 ? 'base' : tokens[turn][k]));
  if (spots.size === 1) { drawTokens(); await pace(250); if (!guard.live(g)) return; return move(can[0]); }
  setStatus(label(turn) + ' rolled ' + v + ': pick a counter to move', '');
  drawTokens();
  // keyboard players carry on from the first counter they can move
  if (fromRoll) document.querySelector('#lu-tokens .tok.can')?.focus({ preventScroll: true });
}

async function move(k) {
  const g = guard.now();
  const s = turn, v = rolled, c = seats[s];
  busy = true;
  drawTokens();
  const from = tokens[s][k];
  // the counter hops square by square, as one smooth slide (and onto the start square when it leaves base)
  const path = from < 0 ? [cellPt(c, 0, k)] : Array.from({ length: v }, (_, i) => cellPt(c, from + i + 1, k));
  play(from < 0 ? 'place' : 'select');
  await slide(tokEl(s, k), path, from < 0 ? 220 : 130);
  if (!guard.live(g)) return;
  tokens[s][k] = from < 0 ? 0 : from + v;
  const p = tokens[s][k];
  const sent = [];
  if (p <= 50) {
    const sq = (COLOURS[c].start + p) % 52;
    if (!SAFE.has(sq)) {
      seats.forEach((oc, os) => {
        if (os === s) return;
        tokens[os].forEach((op, ok) => { if (op >= 0 && op <= 50 && (COLOURS[oc].start + op) % 52 === sq) sent.push([os, ok]); });
      });
    }
  }
  drawTokens();
  // a captured counter slides back to its base
  await Promise.all(sent.map(([os, ok]) => { const el = tokEl(os, ok); return el ? slide(el, [cellPt(seats[os], -1, ok)], 360) : null; }));
  if (!guard.live(g)) return;
  sent.forEach(([os, ok]) => { tokens[os][ok] = -1; });
  const captured = sent.length > 0;
  let msg = label(s) + ' rolled ' + v + ': ' + (from < 0 ? 'a new counter came out' : 'moved a counter ' + v + ' squares');
  if (captured) { play('capture'); msg += ' and sent ' + sent.map(([os]) => (opp === 'cpu' && os === 0 ? 'your' : COLOURS[seats[os]].name + '’s')).join(' and ') + ' counter back to base!'; }
  if (p === END) { play('king'); msg = label(s) + ' got a counter home!'; }
  setStatus(msg, tone(s));
  busy = false;
  drawTokens();
  if (tokens[s].every((x) => x === END)) return finish(s);
  save();
  await pace(captured || p === END ? 800 : 300);
  if (!guard.live(g)) return;
  endTurn(v !== 6 && !captured && p !== END);
}

function endTurn(pass) {
  rolled = 0;
  if (pass) { turn = (turn + 1) % seats.length; sixes = 0; }
  drawTokens();
  save();
  if (over) return;
  if (!human(turn)) {
    const g = guard.now();
    setStatus(label(turn) + '’s turn', 'cpu');
    pace(600).then(() => { if (guard.live(g)) roll(); });
  } else {
    setStatus((opp === 'cpu' ? 'Your' : label(turn) + '’s') + (pass ? ' turn: roll' : ' extra roll!'), '');
    if (document.activeElement === document.body || document.activeElement?.closest?.('#lu-board')) $('roll').focus({ preventScroll: true });
  }
}

// The computer: Easy moves any counter it can; Medium captures, gets home, comes out, stays safe, moves the leader;
// Hard also avoids danger more strongly and chases the opponent nearest home.
function cpuPick(can, v) {
  if (getLevel() === 'easy') return can[Math.floor(Math.random() * can.length)];
  const hard = getLevel() === 'hard';
  const s = turn, c = seats[s];
  let best = can[0], bestV = -Infinity;
  for (const k of can) {
    const p = tokens[s][k], q = p < 0 ? 0 : p + v;
    let val = q;
    if (q === END) val += 60;
    if (p < 0) val += 40;
    if (q <= 50) {
      const sq = (COLOURS[c].start + q) % 52;
      let hit = false, hitLead = 0;
      seats.forEach((oc, os) => { if (os === s) return; tokens[os].forEach((op) => { if (op >= 0 && op <= 50 && (COLOURS[oc].start + op) % 52 === sq) { hit = true; hitLead = Math.max(hitLead, op); } }); });
      if (hit && !SAFE.has(sq)) val += 80 + (hard ? hitLead : 0);
      if (SAFE.has(sq)) val += hard ? 25 : 15;
      // danger: an opponent within six squares behind
      const danger = seats.some((oc, os) => os !== s && tokens[os].some((op) => op >= 0 && op <= 50 && ((sq - (COLOURS[oc].start + op) % 52 + 52) % 52) <= 6 && ((sq - (COLOURS[oc].start + op) % 52 + 52) % 52) > 0));
      if (danger && !SAFE.has(sq)) val -= hard ? 45 : 25;
    } else val += 20;
    if (val > bestV) { bestV = val; best = k; }
  }
  return best;
}

function finish(s) {
  over = true;
  store.set(SAVE, null);
  drawTokens();
  // the final standings: counters home, then how far along the rest are
  const order = seats.map((_, q) => q).sort((a, b) => tokens[b].reduce((t, p) => t + Math.max(0, p), 0) - tokens[a].reduce((t, p) => t + Math.max(0, p), 0));
  const standings = order.map((q, i) => (i + 1) + '. ' + label(q) + ' (' + tokens[q].filter((p) => p === END).length + ' home)').join(' · ');
  if (opp === 'cpu') {
    const res = s === 0 ? 'win' : 'lose';
    score.add(res);
    showResult(res, s === 0 ? 'You won!' : label(s) + ' won', standings);
    play(res === 'win' ? 'win' : 'lose', 0.1);
    track('game_end', { game: 'ludo', result: res });
  } else { showResult('win', label(s) + ' wins!', standings); play('win', 0.1); }
  setStatus(label(s) + (s === 0 && opp === 'cpu' ? ' win!' : ' wins!'));
}

// ---------- New game, save and resume ----------
function newGame() {
  guard.start();
  stopAnimations();
  seats = n === 2 ? [0, 2] : [0, 1, 2, 3];
  tokens = seats.map(() => [-1, -1, -1, -1]);
  turn = 0; rolled = 0; sixes = 0; over = false; busy = false; started = false;
  $('result').hidden = true;
  store.set(SAVE, null);
  drawTokens();
  setStatus((opp === 'cpu' ? 'Your' : label(0) + '’s') + ' turn: roll. A 6 brings a counter out', '');
}
// saved between moves (never with a roll waiting), so a reload can't buy a different roll
function save() {
  if (over || !started || rolled) return;
  store.set(SAVE, { opp, n, tokens, turn, sixes });
}
function resume() {
  const g = store.get(SAVE, null);
  const seatsFor = n === 2 ? [0, 2] : [0, 1, 2, 3];
  if (!g || g.opp !== opp || g.n !== n || !Array.isArray(g.tokens) || g.tokens.length !== seatsFor.length ||
    !g.tokens.every((t) => Array.isArray(t) && t.length === 4 && t.every((p) => Number.isInteger(p) && p >= -1 && p <= END))) return false;
  guard.start();
  seats = seatsFor; tokens = g.tokens; turn = (g.turn | 0) % seats.length; sixes = g.sixes | 0; rolled = 0; over = false; busy = true; started = true;
  $('result').hidden = true;
  drawTokens();
  askResume((opp === 'cpu' ? 'Against ' + (n - 1) + (n === 2 ? ' computer' : ' computers') : n + ' players') + ' · ' + seats.map((_, s) => label(s) + ' ' + tokens[s].filter((p) => p === END).length + '/4 home').join(', ')).then((ok) => {
    busy = false;
    if (!ok) { store.set(SAVE, null); return newGame(); }
    watchProgress();
    drawTokens();
    if (!human(turn)) roll();
    else setStatus((opp === 'cpu' ? 'Your' : label(turn) + '’s') + ' turn: roll', '');
  });
  return true;
}
addEventListener('pagehide', () => { if (!busy) save(); });

$('lu-board').addEventListener('click', (e) => {
  const t = e.target.closest('.tok.can');
  if (!t || busy) return;
  move(Number(t.dataset.k));
});
$('lu-board').addEventListener('keydown', (e) => {
  const t = e.target.closest('.tok.can');
  if (!t) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); move(Number(t.dataset.k)); }
  // arrows move between the counters you can move
  if (/^Arrow/.test(e.key)) {
    const all = [...document.querySelectorAll('#lu-tokens .tok.can')];
    const i = all.indexOf(t), j = (i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + all.length) % all.length;
    e.preventDefault(); all[j].focus();
  }
});
function paintSegs() {
  document.querySelectorAll('[data-lopp]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lopp === opp)));
  document.querySelectorAll('[data-ln]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.ln) === n)));
  document.querySelectorAll('[data-cpu-only]').forEach((el) => { el.hidden = opp !== 'cpu'; });
}
document.querySelectorAll('[data-lopp]').forEach((b) => b.addEventListener('click', async () => { if (b.dataset.lopp === opp || !(await confirmNewGame())) return; opp = b.dataset.lopp; store.set(OPP_KEY, opp); paintSegs(); newGame(); }));
document.querySelectorAll('[data-ln]').forEach((b) => b.addEventListener('click', async () => { if (Number(b.dataset.ln) === n || !(await confirmNewGame())) return; n = Number(b.dataset.ln); store.set(N_KEY, n); paintSegs(); newGame(); }));
$('roll').addEventListener('click', () => { if (human(turn)) roll(); });
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, .resume-card')) return;
  if (e.key.toLowerCase() === 'r' && human(turn)) { e.preventDefault(); roll(); }
});
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
// a game under way: New game and the settings ask first; against the computers quitting counts as a loss
function watchProgress() {
  gameInProgress(() => started && !over, opp === 'cpu' ? { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); store.set(SAVE, null); } } : {});
}
drawBoard();
paintSegs();
if (!resume()) newGame();
