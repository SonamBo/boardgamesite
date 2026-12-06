// Pig: roll one die as often as you like. A 1 loses everything you rolled this turn. Hold to bank it. First to 100 wins.
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, gameInProgress, confirmNewGame, animationSwitch, askResume, modeName } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { makeDie, paintDie, tumble, pace, gameGuard, d6 } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const GOAL = 100;
const SAVE = 'bgs-pig-game';
const STARTER = 'bgs-pig-starter';
const score = record('pig', { draws: false });
const getLevel = levelSwitch('pig', () => newGame());
const getOpp = opponentSwitch('pig', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'Player 1', p2: 'Player 2' });
const vsCpu = () => getOpp() === 'cpu';
const names = () => (vsCpu() ? ['You', 'Computer'] : ['Player 1', 'Player 2']);
// "You rolled" but "Computer rolled": the subject of a message
const who = (p) => names()[p];
// the status style: red only for the computer
const tone = (p) => (vsCpu() && p === 1 ? 'cpu' : '');
const guard = gameGuard();

const die = makeDie($('pig-die'));
let totals, turn, pot, value, over, busy, started, starter;

function render() {
  paintDie(die, value, { p2: turn === 1 });
  $('pot').textContent = String(pot);
  const cpuTurn = vsCpu() && turn === 1;
  // Roll stays focusable through the computer's turn (aria-disabled), so a keyboard player doesn't lose their place
  $('roll').disabled = over;
  $('roll').setAttribute('aria-disabled', String(busy || cpuTurn));
  $('hold').disabled = over || cpuTurn || pot === 0;
  [0, 1].forEach((p) => {
    $('bar' + p).style.setProperty('--v', String(Math.min(100, totals[p])));
    $('num' + p).textContent = String(totals[p]);
    $('name' + p).textContent = names()[p];
    $('race' + p).classList.toggle('now', turn === p && !over);
  });
  $('score-you').textContent = String(totals[0]);
  $('score-cpu').textContent = String(totals[1]);
  $('row-you').classList.toggle('turn-you', turn === 0 && !over);
  $('row-cpu').classList.toggle('turn-cpu', turn === 1 && !over);
}

async function roll() {
  if (over || busy) return;
  const g = guard.now();
  if (!started) { started = true; track('game_start', { game: 'pig', opponent: getOpp() }); }
  busy = true;
  const p = turn;
  const v = d6();
  await tumble((vals) => { value = vals[0]; render(); }, [0], [v]);
  if (!guard.live(g)) return;
  value = v;
  busy = false;
  if (v === 1) {
    const lost = pot;
    pot = 0;
    play('error');
    setStatus(who(p) + ' rolled a 1' + (lost ? ' and lost ' + lost : '') + '. Turn over!', vsCpu() && p === 1 ? 'cpu' : 'neutral');
    render();
    await pace(1500);
    if (!guard.live(g)) return;
    return switchTurn();
  }
  pot += v;
  setStatus(p === 0 || !vsCpu() ? who(p) + ': ' + pot + ' this turn. Roll again or hold?' : 'Computer rolled ' + v + ': ' + pot + ' this turn', tone(p));
  render();
  if (totals[p] + pot >= GOAL) return hold();
}

async function hold() {
  if (over || pot === 0 || busy) return;
  const g = guard.now();
  const p = turn;
  totals[p] += pot;
  play('place');
  setStatus(who(p) + ' banked ' + pot + ', now on ' + totals[p], tone(p));
  pot = 0;
  if (document.activeElement === $('hold')) $('roll').focus({ preventScroll: true });
  render();
  if (totals[p] >= GOAL) return finish(p);
  save(1 - p);
  busy = true;
  await pace(500);
  if (!guard.live(g)) return;
  busy = false;
  switchTurn();
}

function switchTurn() {
  turn = 1 - turn; pot = 0;
  save(turn);
  render();
  if (vsCpu() && turn === 1) cpuTurn();
  else promptTurn();
}
function promptTurn() {
  setStatus(vsCpu() ? 'Your turn: roll the die' : names()[turn] + '’s turn: roll the die', '');
}

// The computer: Easy holds early, Medium holds at about 20, Hard adjusts to the score.
async function cpuTurn() {
  const g = guard.now();
  setStatus('Computer’s turn', 'cpu');
  await pace(600);
  while (guard.live(g) && !over && turn === 1) {
    const lvl = getLevel();
    const me = totals[1], you = totals[0];
    let target = lvl === 'easy' ? 12 + Math.floor(Math.random() * 6) : 20;
    if (lvl === 'hard') target = you >= 71 ? 100 - me : Math.max(15, Math.min(30, 21 + Math.round((you - me) / 8)));
    if (pot > 0 && (pot >= target || me + pot >= GOAL)) { await hold(); return; }
    await roll();
    if (!guard.live(g) || turn !== 1 || over) return;
    await pace(650);
  }
}

function finish(p) {
  over = true;
  store.set(SAVE, null);
  render();
  const [a, b] = totals;
  if (vsCpu()) {
    const res = p === 0 ? 'win' : 'lose';
    score.add(res);
    showResult(res, res === 'win' ? 'You won!' : 'The computer won', 'You ' + a + ', computer ' + b + '.');
    setStatus(res === 'win' ? 'You reached 100!' : 'The computer reached 100', res === 'win' ? '' : 'cpu');
    play(res === 'win' ? 'win' : 'lose', 0.1);
    track('game_end', { game: 'pig', result: res });
  } else {
    showResult('win', names()[p] + ' wins!', 'Player 1 ' + a + ', Player 2 ' + b + '.');
    setStatus(names()[p] + ' wins!');
    play('win', 0.1);
  }
}

// ---------- New game, save and resume ----------
// Who starts takes turns from one game to the next, so neither side always has the first roll.
function newGame() {
  guard.start();
  starter = 1 - (store.get(STARTER, 1) ? 1 : 0);
  store.set(STARTER, starter);
  totals = [0, 0]; turn = starter; pot = 0; value = 0; over = false; busy = false; started = false;
  $('result').hidden = true;
  store.set(SAVE, null);
  render();
  watchProgress();
  if (vsCpu() && turn === 1) cpuTurn();
  else setStatus(vsCpu() ? 'Your turn: roll the die' : names()[turn] + ' starts this game: roll the die', '');
}
// saved between turns only: a turn in progress is never saved, so a reload can't undo a 1
function save(next) {
  if (over || !started) return;
  store.set(SAVE, { opp: getOpp(), totals, turn: next, starter });
}
function resume() {
  const g = store.get(SAVE, null);
  if (!g || g.opp !== getOpp() || !Array.isArray(g.totals) || g.totals.length !== 2) return false;
  guard.start();
  totals = g.totals.map((n) => Math.max(0, Math.min(GOAL - 1, n | 0))); turn = g.turn ? 1 : 0; starter = g.starter ? 1 : 0;
  pot = 0; value = 0; over = false; busy = true; started = true;
  $('result').hidden = true;
  render();
  askResume(modeName(!vsCpu(), getLevel()) + ' · ' + totals[0] + ' to ' + totals[1]).then((ok) => {
    busy = false;
    if (!ok) { store.set(SAVE, null); return newGame(); }
    watchProgress();
    render();
    if (vsCpu() && turn === 1) cpuTurn(); else promptTurn();
  });
  return true;
}
addEventListener('pagehide', () => { if (!busy && pot === 0) save(turn); });

$('roll').addEventListener('click', () => { if (!(vsCpu() && turn === 1)) roll(); });
$('hold').addEventListener('click', () => { if (!(vsCpu() && turn === 1)) hold(); });
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
  const k = e.key.toLowerCase();
  // Space on a focused button presses that button, as usual
  if (k === 'r' || (k === ' ' && !e.target.closest?.('button'))) { e.preventDefault(); if (!(vsCpu() && turn === 1)) roll(); }
  if (k === 'h') { if (!(vsCpu() && turn === 1)) hold(); }
});
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
// a game under way (a roll made, not finished): New game and the settings ask first; against the computer it counts as a loss
function watchProgress() {
  gameInProgress(() => started && !over, vsCpu() ? { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); store.set(SAVE, null); } } : {});
}
animationSwitch();
if (!resume()) newGame();
