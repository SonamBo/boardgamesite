// Five Dice page: roll up to three times a turn, keep the dice you want, then pick a box to score.
// Play solo for a high score, against the computer, or with a friend on one device.
import * as E from './dice5-engine.js';
import { store } from './site.js';
import { setStatus, MASCOT, levelSwitch, gameInProgress, confirmNewGame, animationSwitch } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { soloRecord, shake } from './solo.js';
import { makeDie, paintDie, tumble, pace, gameGuard, d6 } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-dice5-game';
const MODE_KEY = 'bgs-dice5-mode';
const SOLO_BEST = 'bgs-dice5-solo-best';
let mode = ['solo', 'cpu', 'friend'].includes(store.get(MODE_KEY, 'cpu')) ? store.get(MODE_KEY, 'cpu') : 'cpu';
// the record is against the computer only: played, won, drawn (the rest are losses), and the best score
const rec = soloRecord('bgs-dice5-stats', { onPaint: paintRecord });
const getLevel = levelSwitch('dice5', () => newGame());
// Solo bests used to be kept with the computer record; carry an old one over
if (store.get(SOLO_BEST, null) == null && rec.best.solo) store.set(SOLO_BEST, rec.best.solo);
const guard = gameGuard();

// undo: the state before your last score, until the next roll (Solo and 2 players). zeroAsk: a box tapped once to score 0.
let cards, turn, dice, held, rollsLeft, over, busy, started, lastScored, undo, zeroAsk, lastMove;
const names = () => (mode === 'friend' ? ['Player 1', 'Player 2'] : mode === 'cpu' ? ['You', 'Computer'] : ['You']);
const players = () => (mode === 'solo' ? 1 : 2);
const isCpu = () => mode === 'cpu' && turn === 1;
const tone = () => (isCpu() ? 'cpu' : '');
const boxName = (id) => E.CATS.find((x) => x.id === id).name;

// ---------- Dice ----------
const tray = $('tray');
const dieEls = [0, 1, 2, 3, 4].map((i) => makeDie(tray, { keep: true, onClick: () => toggleHold(i) }));

function paintDice() {
  const fresh = rollsLeft === 3;
  dieEls.forEach((b, i) => {
    const v = dice[i];
    // between turns the last player's dice stay on the tray, dimmed, until the next roll
    paintDie(b, v, { held: !!held[i] && !fresh, p2: turn === 1 && mode !== 'solo', dim: fresh && !!v, disabled: !v || fresh || over || busy || isCpu() });
    b.setAttribute('aria-label', v ? 'Die ' + (i + 1) + ' showing ' + v + (held[i] && !fresh ? ', kept' : '') : 'Die ' + (i + 1) + ', not rolled yet');
  });
  const rb = $('roll');
  const allKept = !fresh && held.every(Boolean);
  rb.disabled = over;
  rb.setAttribute('aria-disabled', String(rollsLeft === 0 || busy || isCpu() || allKept));
  rb.querySelector('span').textContent = rollsLeft === 0 || allKept ? 'Pick a box' : fresh ? 'Roll' : 'Roll again';
  $('rolls-left').textContent = fresh ? '3 rolls this turn' : rollsLeft + (rollsLeft === 1 ? ' roll left' : ' rolls left');
  $('undo').hidden = mode === 'cpu';
  $('undo').disabled = !undo || busy || over;
}

function toggleHold(i) {
  if (!dice[i] || rollsLeft === 3 || over || busy || isCpu()) return;
  held[i] = !held[i];
  zeroAsk = null;
  play('select');
  paintDice();
  paintCard();
}

// Roll the dice not kept. Resolves false if the game changed while they tumbled.
async function roll() {
  if (rollsLeft === 0 || over || busy) return false;
  const g = guard.now();
  const fresh = rollsLeft === 3;
  if (fresh) { held = [false, false, false, false, false]; dice = [0, 0, 0, 0, 0]; }
  const moving = [0, 1, 2, 3, 4].filter((i) => !held[i]);
  if (!moving.length) {
    shake(tray, play);
    setStatus('You’re keeping all five dice: pick a box, or tap a die to roll it again', 'neutral');
    return false;
  }
  if (!started) {
    started = true;
    if (mode === 'cpu') { rec.stats.drawn = rec.stats.drawn || 0; rec.played(); }
    track('game_start', { game: 'five-dice', mode });
    watchProgress();
  }
  busy = true; undo = null; zeroAsk = null;
  rollsLeft--;
  // the scorecard is blank and locked while the dice tumble
  paintCard();
  const vals = moving.map(d6);
  await tumble((vv) => { vv.forEach((v, k) => { dice[moving[k]] = v; }); paintDice(); }, moving, vals);
  if (!guard.live(g)) return false;
  vals.forEach((v, k) => { dice[moving[k]] = v; });
  busy = false;
  paintDice();
  paintCard();
  if (!isCpu()) {
    const who = mode === 'friend' ? names()[turn] + ': ' : '';
    const joker = E.isJoker(dice, cards[turn]) ? 'Five of a kind again! ' + (E.earnsBonus(dice, cards[turn]) ? '+100 bonus. ' : '') : '';
    setStatus(who + joker + (rollsLeft ? 'Keep dice and roll again, or score' : 'Pick a box to score'), '');
  }
  save();
  return true;
}

// ---------- Scorecard ----------
const cardBody = $('card-body');
// little dice for the top six, and the pattern each lower box needs
const mini = (v) => '<i class="md" data-v="' + v + '"></i>';
const chip = (t, c) => '<i class="ml ' + c + '">' + t + '</i>';
const PATTERN = {
  three: chip('X', 'x').repeat(3) + chip('?', 'q').repeat(2),
  four: chip('X', 'x').repeat(4) + chip('?', 'q'),
  full: chip('X', 'x').repeat(3) + chip('Y', 'y').repeat(2),
  small: ['X', 'X+1', 'X+2', 'X+3'].map((t) => chip(t, 'r')).join('') + chip('?', 'q'),
  large: ['X', 'X+1', 'X+2', 'X+3', 'X+4'].map((t) => chip(t, 'r')).join(''),
  five: chip('X', 'x').repeat(5),
  chance: chip('?', 'q').repeat(5)
};
function buildCard() {
  const n = players();
  $('card-head').innerHTML = '<th scope="col" abbr="Box"><span class="fd-plain">Box</span><button id="fd-open-only" type="button" class="fd-view"><span>Box</span><span class="fd-seg" aria-hidden="true"><i>All</i><i id="fd-open-n"></i></span></button></th><th class="fd-pat-h" aria-hidden="true"></th>' + names().map((nm, p) => '<th scope="col" class="pcol p' + p + '">' + nm + '</th>').join('');
  cardBody.textContent = '';
  const row = (label, help, icon, cls, cells, pat = '') => {
    const tr = document.createElement('tr');
    if (cls) tr.className = cls;
    tr.innerHTML = '<th scope="row"><span class="fd-name">' + (icon ? '<span class="fd-ico" aria-hidden="true">' + icon + '</span>' : '') + '<span>' + label + (help ? '<small>' + help + '</small>' : '') + '</span></span></th><td class="fd-pat" aria-hidden="true">' + pat + '</td>' + cells;
    cardBody.appendChild(tr);
    return tr;
  };
  E.CATS.forEach((k, idx) => {
    let cells = '';
    for (let p = 0; p < n; p++) cells += '<td><button type="button" class="box" data-box="' + k.id + '" data-p="' + p + '"></button></td>';
    row(k.name, k.help, k.upper ? mini(k.upper) : '', idx === 6 ? 'gap' : '', cells, PATTERN[k.id] || '');
    if (idx === 5) {
      let b = '';
      for (let p = 0; p < n; p++) b += '<td class="sum" data-bonus="' + p + '"></td>';
      row('Bonus', '35 if the top six reach 63', '<i class="fd-star">★</i>', 'bonus', b);
    }
  });
  let x = '';
  for (let p = 0; p < n; p++) x += '<td class="sum" data-extra="' + p + '"></td>';
  row('Five of a kind bonus', '100 for each extra one', '<i class="fd-star">★</i>', 'bonus extra', x);
  let t = '';
  for (let p = 0; p < n; p++) t += '<td class="sum" data-total="' + p + '"></td>';
  row('Total', '', '', 'total', t);
  cardBody.querySelectorAll('.md').forEach((m) => {
    const on = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[m.dataset.v];
    m.innerHTML = [...Array(9)].map((_, k) => (on.includes(k) ? '<b></b>' : '<span></span>')).join('');
  });
}

// On phones the "Box" heading is a switch, All or Open: with Open, the boxes already filled fold away.
// The choice is remembered (Open by default). It goes by your own boxes against the computer, so the list
// stays still during its turn, and by the player whose turn it is with two players. A finished card shows all.
const OPEN_KEY = 'bgs-fd-open-only';
const viewer = () => (mode === 'cpu' ? 0 : turn);
function paintOpenOnly() {
  const on = store.get(OPEN_KEY, true) !== false, left = E.CATS.filter((k) => cards[viewer()][k.id] == null).length;
  const wrap = document.querySelector('.dice-wrap'), b = $('fd-open-only');
  wrap.classList.toggle('open-only', on && !over);
  wrap.classList.toggle('fd-over', over);
  if (!b) return;
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', 'Box: show only the open boxes (' + left + ' open)');
  $('fd-open-n').textContent = 'Open ' + left;
}
$('card-head').addEventListener('click', (e) => {
  if (!e.target.closest('#fd-open-only')) return;
  store.set(OPEN_KEY, store.get(OPEN_KEY, true) === false);
  paintOpenOnly();
});

function paintCard() {
  paintOpenOnly();
  const showing = dice.every(Boolean) && rollsLeft < 3 && !over && !busy;
  cardBody.querySelectorAll('.box').forEach((b) => {
    const p = Number(b.dataset.p), id = b.dataset.box;
    const v = cards[p][id];
    const mine = p === turn && showing && !isCpu();
    const s = E.scoreFor(id, dice, cards[p]);
    b.classList.toggle('done', v != null);
    b.classList.toggle('maybe', v == null && mine);
    b.classList.toggle('zero', v == null && mine && s === 0);
    b.classList.toggle('ask', zeroAsk === id && mine);
    b.classList.toggle('fresh', v != null && lastScored && lastScored.p === p && lastScored.id === id);
    b.textContent = v != null ? String(v) : mine ? (zeroAsk === id ? '0?' : String(s)) : '';
    b.disabled = !(v == null && mine);
    if (p === viewer()) b.closest('tr').classList.toggle('fd-filled', v != null);
    b.setAttribute('aria-label', boxName(id) + ' for ' + names()[p] + ': ' + (v != null ? v + ' scored' : mine ? (zeroAsk === id ? 'tap again to score 0' : 'score ' + s + ' here') : 'empty'));
  });
  for (let p = 0; p < players(); p++) {
    const up = E.upperTotal(cards[p]);
    const bonusCell = cardBody.querySelector('[data-bonus="' + p + '"]');
    bonusCell.textContent = E.bonus(cards[p]) ? '35' : up + '/63';
    bonusCell.classList.toggle('got', !!E.bonus(cards[p]));
    const ex = E.extraFives(cards[p]);
    const exCell = cardBody.querySelector('[data-extra="' + p + '"]');
    exCell.textContent = ex ? String(ex * E.FIVE_BONUS) : '–';
    exCell.classList.toggle('got', ex > 0);
    cardBody.querySelector('[data-total="' + p + '"]').textContent = String(E.total(cards[p]));
  }
  document.querySelectorAll('.pcol').forEach((th) => th.classList.toggle('now', Number(th.className.match(/p(\d)/)[1]) === turn && !over));
  paintPlayers();
}

function scoreBox(id) {
  if (over || busy || cards[turn][id] != null || rollsLeft === 3) return;
  const s = E.scoreFor(id, dice, cards[turn]);
  // a 0 takes a second tap, so a slip can't waste a box
  if (s === 0 && !isCpu() && zeroAsk !== id) {
    zeroAsk = id;
    play('select');
    setStatus('Tap ' + boxName(id) + ' again to score 0 there', 'neutral');
    paintCard();
    cardBody.querySelector('.box[data-box="' + id + '"][data-p="' + turn + '"]')?.focus({ preventScroll: true });
    return;
  }
  zeroAsk = null;
  if (mode !== 'cpu' && !isCpu()) undo = { cards: JSON.parse(JSON.stringify(cards)), turn, dice: dice.slice(), held: held.slice(), rollsLeft, lastScored, id };
  const extra = E.earnsBonus(dice, cards[turn]);
  cards[turn][id] = s;
  if (extra) cards[turn].extra = (cards[turn].extra | 0) + 1;
  lastScored = { p: turn, id };
  lastMove = names()[turn] + ': ' + boxName(id) + ', ' + s + (extra ? ' + 100 bonus' : '');
  play(s ? (s >= 25 ? 'king' : 'place') : 'flip');
  // keyboard players carry on from Roll (FD23)
  if (cardBody.contains(document.activeElement)) $('roll').focus({ preventScroll: true });
  nextTurn();
}
cardBody.addEventListener('click', (e) => {
  const b = e.target.closest('.box');
  if (b && !b.disabled && !isCpu()) scoreBox(b.dataset.box);
});

function undoScore() {
  if (!undo || busy || over) return;
  const u = undo;
  undo = null;
  guard.start();
  cards = u.cards; turn = u.turn; dice = u.dice; held = u.held; rollsLeft = u.rollsLeft; lastScored = u.lastScored; lastMove = '';
  play('flip');
  paintAll();
  setStatus('Took back ' + boxName(u.id) + '. Pick a box' + (rollsLeft ? ', or roll again' : ''), '');
  save();
}

function nextTurn() {
  held = [false, false, false, false, false]; rollsLeft = 3;
  if (cards.every(E.full)) return finish();
  turn = (turn + 1) % players();
  paintAll();
  save();
  if (isCpu()) cpuTurn();
}

function paintAll() {
  paintDice();
  paintCard();
  if (over) return;
  if (isCpu()) setStatus('Computer’s turn', 'cpu');
  else if (mode === 'friend') setStatus(names()[turn] + '’s turn' + (rollsLeft === 3 ? ': roll the dice' : ''), '');
  else setStatus(rollsLeft === 3 ? 'Your turn: roll the dice' : 'Keep dice and roll, or pick a box');
}

function paintPlayers() {
  const n = players();
  $('row-cpu').hidden = n < 2;
  $('score-you').textContent = String(E.total(cards[0]));
  if (n > 1) $('score-cpu').textContent = String(E.total(cards[1]));
  $('row-you').classList.toggle('turn-you', turn === 0 && !over);
  $('row-cpu').classList.toggle('turn-cpu', turn === 1 && !over);
  $('name-you').textContent = names()[0];
  $('name-cpu').textContent = names()[1] || '';
  const left = E.CATS.filter((k) => cards[turn] && cards[turn][k.id] == null).length;
  $('turns-left').textContent = over ? 'Game over' : left + (left === 1 ? ' box left' : ' boxes left') + (n > 1 ? ' for ' + (turn === 0 && mode === 'cpu' ? 'you' : names()[turn]) : '');
  $('last-move').textContent = lastMove || '';
  $('last-move').hidden = !lastMove;
}

// ---------- Computer ----------
// Easy keeps the most common number and takes the best box; Medium plans with fewer samples; Hard plans fully.
// It carries on from where it was (a reload mid-turn keeps its dice and rolls left).
async function cpuTurn() {
  const g = guard.now();
  const lvl = getLevel();
  setStatus('Computer’s turn', 'cpu');
  await pace(500);
  if (!guard.live(g)) return;
  if (rollsLeft === 3 && !(await roll())) return;
  while (rollsLeft > 0 && !over) {
    setStatus('Computer rolled ' + dice.join(' '), 'cpu');
    await pace(700);
    if (!guard.live(g)) return;
    let mask;
    if (lvl === 'easy') mask = E.quickHold(dice);
    else {
      // one frame first, so the board paints before it thinks
      await new Promise((r) => requestAnimationFrame(() => r()));
      mask = E.chooseHolds(dice, cards[1], rollsLeft, Math.random, lvl === 'medium' ? 50 : 160);
      if (!guard.live(g)) return;
    }
    if (mask === 31) break;
    held = [0, 1, 2, 3, 4].map((i) => !!(mask & (1 << i)));
    const kept = dice.filter((_, i) => held[i]);
    setStatus('Computer ' + (kept.length ? 'keeps ' + kept.join(' ') : 'keeps none') + ' and rolls ' + (5 - kept.length), 'cpu');
    paintDice();
    play('select');
    await pace(700);
    if (!guard.live(g)) return;
    if (!(await roll())) return;
  }
  await pace(600);
  if (!guard.live(g)) return;
  const { id } = E.bestBox(dice, cards[1]);
  setStatus('Computer scores ' + E.scoreFor(id, dice, cards[1]) + ' for ' + boxName(id) + (E.earnsBonus(dice, cards[1]) ? ' and a 100 bonus' : ''), 'cpu');
  await pace(900);
  if (!guard.live(g)) return;
  scoreBox(id);
}

// ---------- End ----------
function finish() {
  over = true; undo = null;
  const t = cards.map(E.total);
  paintAll();
  let kind = 'win', text, sub = '';
  if (mode === 'solo') {
    const old = store.get(SOLO_BEST, null);
    const record = old == null || t[0] > old;
    if (record) store.set(SOLO_BEST, t[0]);
    text = 'You scored ' + t[0];
    sub = record && old != null ? 'A new best score!' : 'Your best: ' + Math.max(t[0], old || 0) + '.';
    setStatus('Final score: ' + t[0]);
    paintRecord(rec.stats);
  } else if (mode === 'cpu') {
    rec.score(t[0]);
    if (t[0] > t[1]) { rec.won(); text = 'You won!'; }
    else if (t[0] === t[1]) { rec.stats.drawn = (rec.stats.drawn || 0) + 1; rec.lost(); kind = 'draw'; text = 'It’s a tie'; }
    else { rec.lost(); kind = 'lose'; text = 'The computer won'; }
    sub = 'You ' + t[0] + ', computer ' + t[1] + '.';
    setStatus(text, kind === 'lose' ? 'cpu' : '');
  } else {
    kind = t[0] === t[1] ? 'draw' : 'win';
    text = t[0] === t[1] ? 'It’s a tie' : (t[0] > t[1] ? 'Player 1' : 'Player 2') + ' wins!';
    sub = 'Player 1 ' + t[0] + ', Player 2 ' + t[1] + '.';
    setStatus(text);
  }
  $('result-img').src = MASCOT[kind];
  $('result-text').textContent = text;
  $('result-sub').textContent = sub;
  $('result').hidden = false;
  play(kind === 'lose' ? 'lose' : 'win', 0.1);
  store.set(SAVE, null);
  track('game_end', { game: 'five-dice', mode, result: kind, score: t[0] });
}

// The record shown is the one for the mode being played
function paintRecord(stats) {
  const el = $('record');
  if (!el) return;
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  if (mode === 'solo') {
    const b = store.get(SOLO_BEST, null);
    el.textContent = b != null ? 'best Solo score ' + b : 'no Solo games yet';
  } else if (mode === 'cpu') {
    const w = stats.won || 0, d = stats.drawn || 0, l = Math.max(0, (stats.played || 0) - w - d);
    el.textContent = plural(w, 'win', 'wins') + ' · ' + plural(l, 'loss', 'losses') + ' · ' + plural(d, 'draw', 'draws') + (stats.top ? ' · best ' + stats.top : '');
  } else el.textContent = '2-player games aren’t recorded';
  $('record-label').textContent = mode === 'cpu' ? 'Your record against the computer:' : mode === 'solo' ? 'Your record:' : '';
}

// ---------- New game, save and resume ----------
function newGame() {
  guard.start();
  cards = Array.from({ length: players() }, () => ({}));
  turn = 0; dice = [0, 0, 0, 0, 0]; held = [false, false, false, false, false]; rollsLeft = 3;
  over = false; busy = false; started = false; lastScored = null; undo = null; zeroAsk = null; lastMove = '';
  $('result').hidden = true;
  store.set(SAVE, null);
  buildCard();
  paintRecord(rec.stats);
  paintAll();
}
function save() {
  if (over || !started) return;
  store.set(SAVE, { mode, cards, turn, dice, held, rollsLeft });
}
function resume() {
  const g = store.get(SAVE, null);
  if (!g || g.mode !== mode || !Array.isArray(g.cards) || g.cards.length !== players() || !Array.isArray(g.dice)) return false;
  guard.start();
  cards = g.cards; turn = g.turn | 0; dice = g.dice.map((v) => v | 0); held = (g.held || []).map(Boolean);
  rollsLeft = Math.max(0, Math.min(3, g.rollsLeft | 0));
  over = false; busy = false; started = true; lastScored = null; undo = null; zeroAsk = null; lastMove = '';
  buildCard();
  paintRecord(rec.stats);
  paintAll();
  watchProgress();
  // the computer carries on with the dice it had
  if (isCpu()) cpuTurn();
  else setStatus('Your game is where you left it');
  return true;
}

function watchProgress() {
  gameInProgress(() => started && !over, mode === 'cpu' ? { note: 'It will count as a loss.', onAbandon: () => { rec.lost(); store.set(SAVE, null); } } : {});
}
function paintMode() {
  document.querySelectorAll('[data-dmode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.dmode === mode)));
  document.querySelectorAll('[data-cpu-only]').forEach((el) => { el.hidden = mode !== 'cpu'; });
}
document.querySelectorAll('[data-dmode]').forEach((b) => b.addEventListener('click', async () => {
  if (b.dataset.dmode === mode) return;
  if (!(await confirmNewGame())) return;
  mode = b.dataset.dmode;
  store.set(MODE_KEY, mode);
  paintMode();
  newGame();
}));
$('roll').addEventListener('click', () => { if (!isCpu()) roll(); });
$('undo').addEventListener('click', undoScore);
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, .resume-card')) return;
  // the computer's dice are its own (FD1)
  if (isCpu() || over) return;
  const k = e.key.toLowerCase();
  if (k === 'r') { e.preventDefault(); roll(); }
  else if (k === 'u') { e.preventDefault(); undoScore(); }
  else if (/^[1-5]$/.test(k)) { e.preventDefault(); toggleHold(Number(k) - 1); }
});

animationSwitch();
paintMode();
if (!resume()) newGame();
