// Dice Poker: roll five dice, keep the ones you like, roll the rest once more. Best hand wins the round.
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, gameInProgress, confirmNewGame, animationSwitch, askResume, modeName } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { makeDie, paintDie, tumble, pace, gameGuard, d6 } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-poker-game';
const STARTER = 'bgs-poker-starter';
const TARGET = 'bgs-poker-target';
const score = record('poker', { draws: false });
const getLevel = levelSwitch('poker', () => newGame());
const getOpp = opponentSwitch('poker', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'Player 1', p2: 'Player 2' });
const vsCpu = () => getOpp() === 'cpu';
const names = () => (vsCpu() ? ['You', 'Computer'] : ['Player 1', 'Player 2']);
const cpuNow = () => vsCpu() && turn === 1 && !between;
// the status style: red only for the computer
const tone = (p) => (vsCpu() && p === 1 ? 'cpu' : '');
const guard = gameGuard();
export const RANKS = ['Nothing', 'One pair', 'Two pair', 'Three of a kind', 'Low straight', 'High straight', 'Full house', 'Four of a kind', 'Five of a kind'];

// A hand as [rank, tie-breakers...] that compares from the left.
export function handValue(d) {
  const c = [0, 0, 0, 0, 0, 0, 0];
  d.forEach((v) => c[v]++);
  const groups = [1, 2, 3, 4, 5, 6].filter((v) => c[v]).sort((a, b) => c[b] - c[a] || b - a);
  const shape = groups.map((v) => c[v]).join('');
  const sorted = d.slice().sort().join('');
  if (shape === '5') return [8, groups[0]];
  if (shape === '41') return [7, ...groups];
  if (shape === '32') return [6, ...groups];
  if (sorted === '23456') return [5];
  if (sorted === '12345') return [4];
  if (shape === '311') return [3, ...groups];
  if (shape === '221') return [2, ...groups];
  if (shape === '2111') return [1, ...groups];
  return [0, ...groups];
}
export const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0); return 0; };

// Hard: try all 32 ways to keep dice, averaging over every possible re-roll (7^5 hands in all), and pick the best.
// With the other hand known it counts the chance of beating it; otherwise it aims for the strongest hand on average.
export function bestKeep(d, rival) {
  const judge = rival ? (v) => { const r = cmp(v, rival); return r > 0 ? 1 : r === 0 ? 0.5 : 0; } : (v) => v[0] + (v[1] || 0) / 7;
  let top = null;
  for (let m = 0; m < 32; m++) {
    const free = [0, 1, 2, 3, 4].filter((j) => !(m & (1 << j)));
    let sum = 0, n = 0;
    const h = d.slice();
    const rec = (k) => {
      if (k === free.length) { sum += judge(handValue(h)); n++; return; }
      for (let v = 1; v <= 6; v++) { h[free[k]] = v; rec(k + 1); }
    };
    rec(0);
    const ev = sum / n;
    // on a tie prefer keeping more dice (standing when it's as good)
    if (!top || ev > top.ev + 1e-9 || (Math.abs(ev - top.ev) < 1e-9 && free.length < top.free)) top = { ev, keep: [0, 1, 2, 3, 4].map((j) => !!(m & (1 << j))), free: free.length };
  }
  return top;
}

const rows = [0, 1].map((p) => [0, 1, 2, 3, 4].map((j) => makeDie($('dp-dice' + p), { keep: true, onClick: () => toggle(p, j) })));
// stage per player: 0 = not rolled, 1 = rolled once (can keep and reroll), 2 = done. between: a round is over, waiting for Next round.
let wins, turn, dice, held, stage, over, busy, started, starter, firstStarter, between, roundWinner, target;

function render() {
  [0, 1].forEach((p) => {
    rows[p].forEach((el, j) => {
      const v = dice[p][j];
      paintDie(el, v, { held: held[p][j], p2: p === 1, disabled: over || busy || between || turn !== p || stage[p] !== 1 || (vsCpu() && p === 1) });
      el.setAttribute('aria-label', (p === 0 && vsCpu() ? 'Your' : names()[p] + '’s') + ' die ' + (j + 1) + (v ? ': ' + v + (held[p][j] ? ', kept' : '') : ', not rolled'));
    });
    $('hand' + p).textContent = stage[p] ? RANKS[handValue(dice[p])[0]] : ' ';
    $('dp-name' + p).textContent = names()[p];
    $('dp-row' + p).classList.toggle('now', turn === p && !over && !between);
    $('dp-row' + p).classList.toggle('won', between && roundWinner === p);
    $('dp-row' + p).classList.toggle('lost', between && roundWinner === 1 - p);
  });
  const human = !cpuNow();
  // Roll keeps its place and its focus: it's never hidden, and only aria-disabled while it can't be used
  $('roll').disabled = over;
  $('roll').setAttribute('aria-disabled', String(busy || (!between && (!human || stage[turn] === 2))));
  $('roll-text').textContent = between ? 'Next round' : stage[turn] === 1 ? 'Roll again' : 'Roll';
  $('stand').disabled = over || busy || between || !human || stage[turn] !== 1;
  $('score-you').textContent = String(wins[0]);
  $('score-cpu').textContent = String(wins[1]);
  $('row-you').classList.toggle('turn-you', turn === 0 && !over);
  $('row-cpu').classList.toggle('turn-cpu', turn === 1 && !over);
  $('dp-target-note').textContent = 'Rounds won. First to ' + target + ' wins the game.';
  document.querySelectorAll('[data-target]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.target === target)));
}
function toggle(p, j) {
  if (over || busy || between || turn !== p || stage[p] !== 1 || (vsCpu() && p === 1)) return;
  held[p][j] = !held[p][j];
  play('select');
  render();
}

async function roll() {
  if (between) return nextRound();
  const p = turn;
  if (over || busy || stage[p] === 2) return;
  const g = guard.now();
  if (!started) { started = true; track('game_start', { game: 'dice-poker', opponent: getOpp() }); }
  busy = true;
  const idx = [0, 1, 2, 3, 4].filter((j) => stage[p] === 0 || !held[p][j]);
  const vals = idx.map(d6);
  await tumble((vv) => { vv.forEach((v, k) => { dice[p][idx[k]] = v; }); render(); }, idx, vals);
  if (!guard.live(g)) return;
  vals.forEach((v, k) => { dice[p][idx[k]] = v; });
  busy = false;
  stage[p]++;
  const hand = RANKS[handValue(dice[p])[0]];
  if (vsCpu() && p === 1) setStatus('Computer ' + (stage[p] === 1 ? 'rolled ' : 'ends with ') + hand.toLowerCase(), 'cpu');
  else setStatus((p === 0 && vsCpu() ? 'You' : names()[p]) + ': ' + hand + (stage[p] === 1 ? '. Keep dice and roll again, or stand' : ''), tone(p));
  render();
  if (stage[p] === 2) {
    busy = true;
    await pace(900);
    if (!guard.live(g)) return;
    busy = false;
    next();
  }
}
function stand() {
  if (over || busy || between || stage[turn] !== 1) return;
  stage[turn] = 2;
  play('place');
  if (document.activeElement === $('stand')) $('roll').focus({ preventScroll: true });
  next();
}

function next() {
  if (stage[0] === 2 && stage[1] === 2) return scoreRound();
  turn = 1 - turn;
  render();
  if (cpuNow()) cpuTurn();
  else promptTurn();
}
function promptTurn() {
  const other = 1 - turn;
  const beat = stage[other] === 2 ? ' Beat ' + RANKS[handValue(dice[other])[0]].toLowerCase() + '.' : '';
  setStatus((vsCpu() ? 'Your' : names()[turn] + '’s') + ' turn: roll.' + beat, '');
}

// The computer: Easy keeps its pairs and always rolls again; Medium also chases straights and stands once it's ahead;
// Hard works out the best keep (or stand) exactly, against your hand when it has seen it.
async function cpuTurn() {
  const g = guard.now();
  setStatus('Computer’s turn', 'cpu');
  await pace(700);
  if (!guard.live(g)) return;
  await roll();
  if (!guard.live(g) || turn !== 1 || stage[1] !== 1) return;
  await pace(800);
  if (!guard.live(g)) return;
  const d = dice[1], v = handValue(d), lvl = getLevel();
  const rival = stage[0] === 2 ? handValue(dice[0]) : null;
  let keep;
  if (lvl === 'hard') keep = bestKeep(d, rival).keep;
  else {
    const beat = rival && cmp(v, rival) > 0;
    if (v[0] >= 4 || (lvl === 'medium' && beat)) keep = [true, true, true, true, true];
    else {
      const c = [0, 0, 0, 0, 0, 0, 0];
      d.forEach((x) => c[x]++);
      const uniq = new Set(d);
      const draw = [[2, 3, 4, 5], [1, 2, 3, 4], [3, 4, 5, 6]].find((s) => s.every((x) => uniq.has(x)));
      if (lvl === 'medium' && draw && v[0] <= 1) { const used = new Set(); keep = d.map((x) => (draw.includes(x) && !used.has(x) ? (used.add(x), true) : false)); }
      else keep = d.map((x) => c[x] >= 2);
    }
  }
  if (keep.every(Boolean)) {
    setStatus('Computer stands with ' + RANKS[v[0]].toLowerCase(), 'cpu');
    await pace(900);
    if (!guard.live(g)) return;
    stand();
    return;
  }
  held[1] = keep;
  const kept = d.filter((_, j) => keep[j]);
  const n = 5 - kept.length;
  setStatus('Computer ' + (kept.length ? 'keeps ' + kept.join(', ') + ' and rolls ' + n + (n === 1 ? ' die' : ' dice') : 'rolls all five again'), 'cpu');
  render();
  await pace(1000);
  if (!guard.live(g)) return;
  await roll();
}

function scoreRound() {
  const a = handValue(dice[0]), b = handValue(dice[1]);
  const r = cmp(a, b);
  between = true;
  roundWinner = r === 0 ? null : r > 0 ? 0 : 1;
  if (r === 0) setStatus('Tied hands: ' + RANKS[a[0]].toLowerCase() + '. No point', 'neutral');
  else {
    const w = roundWinner;
    wins[w]++;
    setStatus((w === 0 && vsCpu() ? 'You win' : names()[w] + ' wins') + ' the round with ' + RANKS[(w ? b : a)[0]].toLowerCase() + ' · ' + wins[0] + '–' + wins[1], tone(w));
    play(w === 0 || !vsCpu() ? 'found' : 'move');
  }
  starter = 1 - starter;
  if (wins[0] >= target || wins[1] >= target) { render(); return finish(); }
  save();
  render();
}
// Both hands stay on the board until Next round is pressed
function nextRound() {
  if (!between || over) return;
  between = false; roundWinner = null;
  turn = starter; resetRound(); render();
  if (cpuNow()) cpuTurn(); else promptTurn();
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
    track('game_end', { game: 'dice-poker', result: res });
  } else {
    showResult('win', (a > b ? 'Player 1' : 'Player 2') + ' wins!', 'Rounds: ' + a + ' to ' + b + '.');
    play('win', 0.1);
  }
}

function resetRound() { dice = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]; held = [[], []].map(() => [false, false, false, false, false]); stage = [0, 0]; }

// ---------- New game, save and resume ----------
// Who starts the first round takes turns from one game to the next; within a game the starter alternates by round.
function newGame() {
  guard.start();
  target = [3, 5, 7].includes(store.get(TARGET, 3)) ? store.get(TARGET, 3) : 3;
  firstStarter = 1 - (store.get(STARTER, 1) ? 1 : 0);
  store.set(STARTER, firstStarter);
  wins = [0, 0]; starter = firstStarter; turn = starter; over = false; busy = false; started = false; between = false; roundWinner = null;
  resetRound();
  $('result').hidden = true;
  store.set(SAVE, null);
  render();
  watchProgress();
  if (cpuNow()) cpuTurn();
  else setStatus(vsCpu() ? 'Your turn: roll' : names()[turn] + ' starts: roll', '');
}
// saved between rounds only, so a reload can't re-roll a hand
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
  over = false; busy = true; started = true; between = false; roundWinner = null;
  resetRound();
  $('result').hidden = true;
  render();
  askResume(modeName(!vsCpu(), getLevel()) + ' · rounds ' + wins[0] + ' to ' + wins[1]).then((ok) => {
    busy = false;
    if (!ok) { store.set(SAVE, null); return newGame(); }
    watchProgress();
    render();
    if (cpuNow()) cpuTurn(); else promptTurn();
  });
  return true;
}

$('roll').addEventListener('click', () => { if (!cpuNow()) roll(); });
$('stand').addEventListener('click', () => { if (!cpuNow()) stand(); });
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, .resume-card')) return;
  if (cpuNow() || over) return;
  const k = e.key.toLowerCase();
  if (k === 'r' || (k === 'n' && between)) { e.preventDefault(); roll(); }
  else if (k === 's') { e.preventDefault(); stand(); }
  else if (/^[1-5]$/.test(k)) { e.preventDefault(); toggle(turn, +k - 1); }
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
// a game under way (a roll made, not finished): New game and the settings ask first; against the computer it counts as a loss
function watchProgress() {
  gameInProgress(() => started && !over, vsCpu() ? { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); store.set(SAVE, null); } } : {});
}
animationSwitch();
if (!resume()) newGame();
