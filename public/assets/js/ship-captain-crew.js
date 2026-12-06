// Ship, Captain and Crew: in three rolls, find a 6 (ship), then a 5 (captain), then a 4 (crew).
// Your other two dice are the cargo. Highest cargo wins the round; first to 3 rounds (or 5 or 7) wins.
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, gameInProgress, confirmNewGame, animationSwitch, askResume, modeName } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { makeDie, paintDie, tumble, pace, gameGuard, d6 } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-scc-game';
const STARTER = 'bgs-scc-starter';
const TARGET = 'bgs-scc-target';
const score = record('scc', { draws: false });
const getLevel = levelSwitch('scc', () => newGame());
const getOpp = opponentSwitch('scc', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'Player 1', p2: 'Player 2' });
const vsCpu = () => getOpp() === 'cpu';
const names = () => (vsCpu() ? ['You', 'Computer'] : ['Player 1', 'Player 2']);
const isYou = (p) => p === 0 && vsCpu();
const cpuNow = () => vsCpu() && turn === 1 && !between;
const tone = (p) => (vsCpu() && p === 1 ? 'cpu' : '');
const guard = gameGuard();
const dieEls = [0, 1, 2, 3, 4].map(() => makeDie($('scc-dice')));
const ROLE = ['Ship', 'Captain', 'Crew'];
const NEED = [6, 5, 4];

let wins, turn, dice, locked, rollsLeft, results, over, busy, started, starter, between, target;

// Lock in 6, then 5, then 4, in that order, from the dice just rolled.
function lockInOrder() {
  for (const [k, need] of [[0, 6], [1, 5], [2, 4]]) {
    if (locked[k] != null) continue;
    const i = dice.findIndex((v, j) => v === need && !locked.includes(j));
    if (i < 0) break;
    locked[k] = i;
  }
}
const crewDone = () => locked.every((x) => x != null);
const cargo = () => (crewDone() ? dice.filter((_, j) => !locked.includes(j)).reduce((a, b) => a + b, 0) : 0);
const resultText = (r) => (r ? 'cargo ' + r : 'no crew');

// When the computer keeps its cargo. Second to play, Medium and Hard know what they must beat and roll on until ahead
// (a tie replays the round, so they keep a tie only when rolling again is more likely to lose than win).
export function cpuStops(c, rollsLeft, rival, level) {
  if (rollsLeft === 0) return true;
  if (level === 'easy') return c >= 6;
  if (rival != null) return c > rival || (c === rival && rival >= 7);
  return level === 'hard' ? c >= (rollsLeft >= 2 ? 10 : 8) : c >= 9;
}

function render() {
  dieEls.forEach((el, j) => {
    const role = locked.indexOf(j);
    const label = role >= 0 ? ROLE[role] : crewDone() && dice[j] ? 'Cargo' : '';
    paintDie(el, dice[j], { p2: turn === 1, dim: crewDone() ? false : role < 0 && rollsLeft < 3 && !between });
    el.dataset.role = label;
    el.setAttribute('aria-label', dice[j] ? 'Die showing ' + dice[j] + (label ? ', ' + label.toLowerCase() : '') : 'Die, not rolled');
  });
  $('scc-slots').querySelectorAll('[data-slot]').forEach((s, k) => {
    s.classList.toggle('got', locked[k] != null);
    s.setAttribute('aria-label', ROLE[k] + ' (' + NEED[k] + '): ' + (locked[k] != null ? 'found' : 'still needed'));
  });
  const human = !cpuNow();
  $('roll').disabled = over;
  $('roll').setAttribute('aria-disabled', String(busy || (!between && (!human || rollsLeft === 0 || results[turn] != null))));
  $('roll-text').textContent = between ? 'Next round' : rollsLeft === 3 ? 'Roll' : crewDone() ? 'Roll the cargo' : 'Roll again';
  $('stop').disabled = over || busy || between || !human || !crewDone() || rollsLeft === 0 || results[turn] != null;
  $('rolls').textContent = between ? 'Round over' : rollsLeft + (rollsLeft === 1 ? ' roll left' : ' rolls left');
  $('cargo').textContent = crewDone() ? String(cargo()) : '–';
  $('score-you').textContent = String(wins[0]);
  $('score-cpu').textContent = String(wins[1]);
  $('row-you').classList.toggle('turn-you', turn === 0 && !over);
  $('row-cpu').classList.toggle('turn-cpu', turn === 1 && !over);
  [0, 1].forEach((p) => {
    const el = $('res' + p);
    el.querySelector('b').textContent = names()[p];
    el.querySelector('span').textContent = results[p] == null ? (turn === p && !between ? 'rolling…' : '–') : resultText(results[p]);
    el.classList.toggle('won', between && results[p] != null && results[p] > results[1 - p]);
  });
  $('scc-target-note').textContent = 'Rounds won. First to ' + target + ' wins the game.';
  document.querySelectorAll('[data-target]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.target === target)));
}

async function roll() {
  if (between) return nextRound();
  if (over || busy || rollsLeft === 0 || results[turn] != null) return;
  const g = guard.now();
  const p = turn;
  if (!started) { started = true; track('game_start', { game: 'ship-captain-crew', opponent: getOpp() }); }
  busy = true;
  const idx = [0, 1, 2, 3, 4].filter((j) => !locked.includes(j));
  const vals = idx.map(d6);
  await tumble((vv) => { vv.forEach((v, k) => { dice[idx[k]] = v; }); render(); }, idx, vals);
  if (!guard.live(g)) return;
  vals.forEach((v, k) => { dice[idx[k]] = v; });
  rollsLeft--;
  const had = locked.filter((x) => x != null).length;
  lockInOrder();
  const now = locked.filter((x) => x != null).length;
  if (now > had) play(now === 3 ? 'king' : 'place');
  busy = false;
  const who = isYou(p) ? 'You' : names()[p];
  if (crewDone()) setStatus(who + (isYou(p) ? ' have' : ' has') + ' ship, captain and crew! Cargo: ' + cargo() + (rollsLeft && !(vsCpu() && p === 1) ? '. Keep it or roll the cargo' : ''), tone(p));
  else if (rollsLeft) setStatus(who + (isYou(p) ? ' need' : ' needs') + ' a ' + NEED[now] + ' for the ' + ROLE[now].toLowerCase(), tone(p));
  else setStatus(who + ' found no crew', tone(p));
  render();
  if (rollsLeft === 0) {
    busy = true;
    await pace(900);
    if (!guard.live(g)) return;
    busy = false;
    endTurn();
  }
}

function endTurn() {
  if (over || between || results[turn] != null) return;
  const p = turn;
  results[p] = cargo();
  if (document.activeElement === $('stop')) $('roll').focus({ preventScroll: true });
  if (results[1 - p] == null) {
    turn = 1 - p;
    resetDice();
    render();
    if (cpuNow()) cpuTurn();
    else setStatus((isYou(turn) ? 'Your' : names()[turn] + '’s') + ' turn: ' + (results[p] ? 'beat a cargo of ' + results[p] : names()[p] + (isYou(p) ? ' have' : ' has') + ' no crew, so any crew wins'), '');
    return;
  }
  // both have played: score the round, and leave it on the board until Next round
  const [a, b] = results;
  between = true;
  if (a === b) setStatus('Round tied' + (a ? ' on ' + a : ': no crew either side') + '. It will be played again', 'neutral');
  else {
    const w = a > b ? 0 : 1;
    wins[w]++;
    setStatus((isYou(w) ? 'You win' : names()[w] + ' wins') + ' the round, ' + resultText(results[w]) + ' to ' + resultText(results[1 - w]) + ' · ' + wins[0] + '–' + wins[1], tone(w));
    play(w === 0 || !vsCpu() ? 'found' : 'move');
    starter = 1 - starter;
  }
  if (wins[0] >= target || wins[1] >= target) { render(); return finish(); }
  save();
  render();
}
function nextRound() {
  if (!between || over) return;
  between = false;
  turn = starter; results = [null, null]; resetDice(); render();
  if (cpuNow()) cpuTurn(); else setStatus((isYou(turn) ? 'Your' : names()[turn] + '’s') + ' turn: roll', '');
}

async function cpuTurn() {
  const g = guard.now();
  setStatus('Computer’s turn', 'cpu');
  await pace(700);
  while (guard.live(g) && !over && turn === 1 && rollsLeft > 0 && results[1] == null) {
    await roll();
    if (!guard.live(g) || results[1] != null || turn !== 1) return;
    await pace(800);
    if (!guard.live(g)) return;
    if (crewDone() && cpuStops(cargo(), rollsLeft, results[0], getLevel())) {
      setStatus('Computer keeps a cargo of ' + cargo(), 'cpu');
      await pace(700);
      if (!guard.live(g)) return;
      endTurn();
      return;
    }
    if (crewDone()) setStatus('Computer rolls the cargo again', 'cpu');
  }
}

function finish() {
  over = true; between = false;
  store.set(SAVE, null);
  render();
  const [a, b] = wins;
  if (vsCpu()) {
    const res = a > b ? 'win' : 'lose';
    score.add(res);
    showResult(res, res === 'win' ? 'You won!' : 'The computer won', 'Rounds: you ' + a + ', computer ' + b + '.');
    play(res === 'win' ? 'win' : 'lose', 0.1);
    track('game_end', { game: 'ship-captain-crew', result: res });
  } else {
    showResult('win', (a > b ? 'Player 1' : 'Player 2') + ' wins!', 'Rounds: ' + a + ' to ' + b + '.');
    play('win', 0.1);
  }
}

function resetDice() { dice = [0, 0, 0, 0, 0]; locked = [null, null, null]; rollsLeft = 3; }

// ---------- New game, save and resume ----------
function newGame() {
  guard.start();
  target = [3, 5, 7].includes(store.get(TARGET, 3)) ? store.get(TARGET, 3) : 3;
  starter = 1 - (store.get(STARTER, 1) ? 1 : 0);
  store.set(STARTER, starter);
  wins = [0, 0]; turn = starter; results = [null, null]; over = false; busy = false; started = false; between = false;
  resetDice();
  $('result').hidden = true;
  store.set(SAVE, null);
  render();
  watchProgress();
  if (cpuNow()) cpuTurn();
  else setStatus(vsCpu() ? 'Your turn: roll' : names()[turn] + ' starts: roll', '');
}
// saved between rounds only, so a reload can't buy a fresh set of rolls
function save() {
  if (over || !started) return;
  store.set(SAVE, { opp: getOpp(), wins, starter, target });
}
function resume() {
  const g = store.get(SAVE, null);
  if (!g || g.opp !== getOpp() || !Array.isArray(g.wins) || g.wins.length !== 2 || ![3, 5, 7].includes(g.target)) return false;
  guard.start();
  target = g.target;
  wins = g.wins.map((n) => Math.max(0, Math.min(target - 1, n | 0))); starter = g.starter ? 1 : 0; turn = starter;
  results = [null, null]; over = false; busy = true; started = true; between = false;
  resetDice();
  $('result').hidden = true;
  render();
  askResume(modeName(!vsCpu(), getLevel()) + ' · rounds ' + wins[0] + ' to ' + wins[1]).then((ok) => {
    busy = false;
    if (!ok) { store.set(SAVE, null); return newGame(); }
    watchProgress();
    render();
    if (cpuNow()) cpuTurn(); else setStatus((isYou(turn) ? 'Your' : names()[turn] + '’s') + ' turn: roll', '');
  });
  return true;
}

$('roll').addEventListener('click', () => { if (!cpuNow()) roll(); });
$('stop').addEventListener('click', () => { if (!cpuNow() && !busy && crewDone()) endTurn(); });
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, .resume-card')) return;
  if (cpuNow() || over) return;
  const k = e.key.toLowerCase();
  if (k === 'r' || (k === 'n' && between)) { e.preventDefault(); roll(); }
  else if (k === 'k' && !busy && !between && crewDone() && rollsLeft > 0) { e.preventDefault(); endTurn(); }
});
document.querySelectorAll('[data-target]').forEach((b) => b.addEventListener('click', async () => {
  const t = +b.dataset.target;
  if (t === target) return;
  if (!(await confirmNewGame())) return;
  store.set(TARGET, t);
  newGame();
}));
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
function watchProgress() {
  gameInProgress(() => started && !over, vsCpu() ? { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); store.set(SAVE, null); } } : {});
}
animationSwitch();
if (!resume()) newGame();
