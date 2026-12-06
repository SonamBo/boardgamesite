// Hot Dice (Farkle rules): roll six dice, set aside scoring dice, and roll on or bank.
// Roll nothing that scores (a Farkle) and you lose the turn's points. When someone reaches 4,000,
// the other player gets one last turn and must score more to win.
import { store } from './site.js';
import { setStatus, levelSwitch, opponentSwitch, record, showResult, gameInProgress, confirmNewGame, animationSwitch, askResume, modeName } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { makeDie, paintDie, tumble, pace, gameGuard, d6 } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const GOAL = 4000;
const SAVE = 'bgs-hotdice-game';
const STARTER = 'bgs-hotdice-starter';
const score = record('hotdice', { draws: false });
const getLevel = levelSwitch('hotdice', () => newGame());
const getOpp = opponentSwitch('hotdice', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'Player 1', p2: 'Player 2' });
const vsCpu = () => getOpp() === 'cpu';
const names = () => (vsCpu() ? ['You', 'Computer'] : ['Player 1', 'Player 2']);
const cpuNow = () => vsCpu() && turn === 1;
// the status style: red only for the computer
const tone = (p) => (vsCpu() && p === 1 ? 'cpu' : '');
const fmt = (n) => n.toLocaleString('en-US');
const guard = gameGuard();

// Score a set of dice where every die must count. Returns 0 if any die doesn't score.
export function scoreSet(d) {
  if (!d.length) return 0;
  const c = [0, 0, 0, 0, 0, 0, 0];
  d.forEach((v) => c[v]++);
  if (d.length === 6 && [1, 2, 3, 4, 5, 6].every((v) => c[v] === 1)) return 1500;
  if (d.length === 6 && [1, 2, 3, 4, 5, 6].filter((v) => c[v] === 2).length === 3) return 750;
  let s = 0;
  for (let v = 1; v <= 6; v++) {
    let n = c[v];
    if (n >= 3) { s += (v === 1 ? 1000 : v * 100) * (n - 2); n = 0; }
    if (v === 1) s += n * 100;
    else if (v === 5) s += n * 50;
    else if (n) return 0;
  }
  return s;
}
// Every way to set aside scoring dice from a roll: [{ score, keep: [indexes] }].
export function options(d) {
  const out = [];
  for (let m = 1; m < 1 << d.length; m++) {
    const idx = d.map((_, i) => i).filter((i) => m & (1 << i));
    const s = scoreSet(idx.map((i) => d[i]));
    if (s) out.push({ score: s, keep: idx });
  }
  return out;
}
// The highest-scoring choice from a roll (more dice on a tie): { score, keep }.
export function best(d) {
  let top = { score: 0, keep: [] };
  for (const o of options(d)) if (o.score > top.score || (o.score === top.score && o.keep.length > top.keep.length)) top = o;
  return top;
}
// One roll of n dice: the average score of its best choice, and the chance of a Farkle (worked out over every roll).
const MEAN = [0, 25, 50, 87, 144, 225, 380];
const FARKLE = [1, 0.667, 0.444, 0.278, 0.157, 0.077, 0.023];
// What a choice is worth: its score, plus what rolling the dice left is expected to add when that's worth the risk.
export function worth(o, n, pot) {
  const left = n - o.keep.length || 6;
  return o.score + Math.max(0, MEAN[left] - (pot + o.score) * FARKLE[left]);
}
// Medium and Hard weigh keeping fewer dice to roll more (a lone 1 rather than 1 and 5); Easy keeps everything.
export function choose(d, pot, level) {
  if (level === 'easy') return best(d);
  let top = null, tv = -1;
  for (const o of options(d)) { const v = worth(o, d.length, pot); if (v > tv) { tv = v; top = o; } }
  return top || { score: 0, keep: [] };
}
// The dice in a roll that can be part of a score: 1s, 5s, triples, or all six for a straight or three pairs.
function scoring(vals) {
  if (sixer(vals)) return new Set(vals.map((_, i) => i));
  const c = [0, 0, 0, 0, 0, 0, 0];
  vals.forEach((v) => c[v]++);
  return new Set(vals.map((v, i) => (v === 1 || v === 5 || c[v] >= 3 ? i : -1)).filter((i) => i >= 0));
}
// "straight" or "three pairs" when the roll is one of those
function sixer(vals) {
  if (vals.length !== 6) return '';
  const c = [0, 0, 0, 0, 0, 0, 0];
  vals.forEach((v) => c[v]++);
  if ([1, 2, 3, 4, 5, 6].every((v) => c[v] === 1)) return 'A straight! Tap all six for 1,500';
  if (c.filter((n) => n === 2).length === 3) return 'Three pairs! Tap all six for 750';
  return '';
}

const dieEls = [0, 1, 2, 3, 4, 5].map((j) => makeDie($('hd-dice'), { keep: true, onClick: () => toggle(j) }));
// live[j]: die j is still in play this turn (not yet set aside). last: who gets the final turn, once someone reaches 4,000.
let totals, turn, dice, live, pick, pot, over, busy, started, rolled, starter, last;

const liveIdx = () => live.map((l, j) => (l ? j : -1)).filter((j) => j >= 0);
function picked() { return [...pick].map((j) => dice[j]); }

function render() {
  const human = !cpuNow();
  const idx = liveIdx();
  const can = rolled && !busy ? new Set([...scoring(idx.map((j) => dice[j]))].map((k) => idx[k])) : new Set();
  dieEls.forEach((el, j) => {
    const v = dice[j];
    const aside = rolled && !live[j];
    paintDie(el, v, {
      held: pick.has(j), p2: turn === 1, dim: aside || (!rolled && !!v),
      keepLabel: aside ? 'Kept' : can.has(j) ? 'Score' : ' ', keptLabel: 'Picked',
      disabled: over || busy || !rolled || !live[j] || !human
    });
    el.classList.toggle('can-score', human && can.has(j) && !pick.has(j));
    if (v) {
      const s = !rolled ? '' : aside ? ', set aside' : pick.has(j) ? ', picked to score' : can.has(j) ? ', can score' : ', doesn’t score';
      el.setAttribute('aria-label', 'Die ' + (j + 1) + ' showing ' + v + s);
    }
  });
  const sel = scoreSet(picked());
  $('pot').textContent = fmt(pot + sel);
  $('roll').disabled = over;
  $('roll').setAttribute('aria-disabled', String(busy || !human || (rolled && !sel)));
  const left = live.filter(Boolean).length - pick.size;
  $('roll-text').textContent = !rolled ? 'Roll' : left === 0 ? 'Hot dice! Roll 6' : 'Roll ' + left + (left === 1 ? ' die' : ' dice');
  $('bank').disabled = over || busy || !human || !(pot + sel) || (rolled && !sel);
  $('bank-text').textContent = 'Bank ' + fmt(pot + sel);
  [0, 1].forEach((p) => {
    $('bar' + p).style.setProperty('--v', String(Math.min(100, totals[p] / GOAL * 100)));
    $('num' + p).textContent = fmt(totals[p]);
    $('name' + p).textContent = names()[p];
    $('race' + p).classList.toggle('now', turn === p && !over);
  });
  const f = $('final');
  f.hidden = last == null || over;
  if (last != null) f.textContent = 'Last turn: ' + names()[last] + ' needs more than ' + fmt(totals[1 - last]);
  $('score-you').textContent = fmt(totals[0]);
  $('score-cpu').textContent = fmt(totals[1]);
  $('row-you').classList.toggle('turn-you', turn === 0 && !over);
  $('row-cpu').classList.toggle('turn-cpu', turn === 1 && !over);
}

function toggle(j) {
  if (over || busy || !rolled || !live[j] || cpuNow()) return;
  pick.has(j) ? pick.delete(j) : pick.add(j);
  play('select');
  const s = scoreSet(picked());
  const six = sixer(liveIdx().map((k) => dice[k]));
  if (!pick.size) setStatus(six || 'Pick scoring dice: 1s, 5s or triples', '');
  else if (s) setStatus('These score ' + fmt(s), '');
  // part-way through a straight or three pairs isn't a mistake
  else if (six) setStatus(six.replace(/^.*! /, 'Keep going: ') + ' (' + pick.size + ' of 6)', '');
  else setStatus('Every die you pick must score', 'neutral');
  render();
}

// Rolls the live dice. Resolves true when the roll scores and it's still the same game and turn.
async function roll() {
  if (over || busy) return false;
  const g = guard.now();
  const p = turn;
  if (rolled) {
    const s = scoreSet(picked());
    if (!s) { shake($('hd-dice'), play); setStatus('Pick at least one scoring die first', 'neutral'); return false; }
    pot += s;
    pick.forEach((j) => { live[j] = false; });
    pick = new Set();
    if (!live.some(Boolean)) { live = live.map(() => true); setStatus('Hot dice! All six back in play', tone(p)); play('king'); }
  }
  if (!started) { started = true; track('game_start', { game: 'hot-dice', opponent: getOpp() }); }
  busy = true;
  const idx = liveIdx();
  const vals = idx.map(d6);
  rolled = true;
  await tumble((vv) => { vv.forEach((v, k) => { dice[idx[k]] = v; }); render(); }, idx, vals);
  if (!guard.live(g)) return false;
  vals.forEach((v, k) => { dice[idx[k]] = v; });
  busy = false;
  if (!best(vals).score) {
    play('error');
    const who = names()[p];
    setStatus('Farkle! ' + (pot ? who + (p === 0 && vsCpu() ? ' lose ' : ' loses ') + fmt(pot) + ' points' : 'No scoring dice for ' + (p === 0 && vsCpu() ? 'you' : who)), vsCpu() && p === 1 ? 'cpu' : 'neutral');
    pot = 0;
    render();
    busy = true;
    await pace(2200);
    if (!guard.live(g)) return false;
    busy = false;
    endTurn(p);
    return false;
  }
  render();
  if (!cpuNow()) {
    setStatus(sixer(vals) || 'Pick scoring dice: 1s, 5s or triples', '');
    // keyboard players carry on from the dice, not from a Roll button that's waiting
    if (document.activeElement === $('roll')) dieEls[idx[[...scoring(vals)][0] ?? 0]].focus({ preventScroll: true });
  }
  return true;
}

async function bank() {
  const s = rolled ? scoreSet(picked()) : 0;
  if (over || busy || (rolled && !s) || !(pot + s)) return;
  const g = guard.now();
  const p = turn;
  pot += s;
  totals[p] += pot;
  play('place');
  setStatus((p === 0 && vsCpu() ? 'You banked ' : names()[p] + ' banked ') + fmt(pot) + ', now on ' + fmt(totals[p]), tone(p));
  pot = 0; pick = new Set();
  live = live.map(() => false);
  if (document.activeElement === $('bank') || dieEls.includes(document.activeElement)) $('roll').focus({ preventScroll: true });
  render();
  busy = true;
  await pace(900);
  if (!guard.live(g)) return;
  busy = false;
  endTurn(p);
}

// A turn is over (banked or farkled): start the final round, end the game, or pass the dice.
function endTurn(p) {
  if (last === p) return finish(totals[p] > totals[1 - p] ? p : 1 - p);
  if (last == null && totals[p] >= GOAL) {
    last = 1 - p;
    play('king');
  }
  turn = 1 - p;
  reset(true);
  save();
  render();
  if (cpuNow()) cpuTurn();
  else promptTurn();
}
function promptTurn() {
  const you = vsCpu() ? 'Your' : names()[turn] + '’s';
  if (last === turn) setStatus(names()[1 - turn] + ' reached ' + fmt(totals[1 - turn]) + '. ' + you + ' last turn: beat it!', '');
  else setStatus(you + ' turn: roll', '');
}

// The computer picks its dice, says what it kept, then rolls on or banks.
async function cpuTurn() {
  const g = guard.now();
  setStatus(last === 1 ? 'You reached ' + fmt(totals[0]) + '. Computer’s last turn' : 'Computer’s turn', 'cpu');
  await pace(800);
  if (!guard.live(g)) return;
  if (!(await roll())) return;
  while (guard.live(g) && !over && turn === 1 && rolled) {
    const lvl = getLevel();
    const idx = liveIdx();
    const vals = idx.map((j) => dice[j]);
    setStatus('Computer rolled ' + vals.join(', '), 'cpu');
    await pace(700);
    if (!guard.live(g)) return;
    const c = choose(vals, pot, lvl);
    pick = new Set(c.keep.map((k) => idx[k]));
    const s = c.score;
    setStatus('Computer keeps ' + c.keep.map((k) => vals[k]).join(', ') + ' (' + fmt(s) + '): ' + fmt(pot + s) + ' this turn', 'cpu');
    render();
    await pace(1100);
    if (!guard.live(g)) return;
    const left = idx.length - pick.size;
    const total = totals[1] + pot + s;
    let stop;
    if (left === 0) stop = false;                                    // hot dice: always roll on
    else if (last === 1) stop = total > totals[0];                  // last turn: bank only once ahead
    else if (total >= GOAL) stop = true;
    else if (lvl === 'easy') stop = pot + s >= 250;
    else if (lvl === 'medium') stop = pot + s >= (left >= 3 ? 600 : 300);
    else {
      // Hard: roll on while the next roll is worth more than the risk, bolder when well behind
      const behind = totals[0] - totals[1] > 1000 ? 1.3 : 1;
      stop = MEAN[left] * behind < (pot + s) * FARKLE[left];
    }
    if (stop) { await bank(); return; }
    if (!(await roll())) return;
  }
}

function finish(p) {
  over = true; busy = false;
  store.set(SAVE, null);
  render();
  const [a, b] = totals;
  if (vsCpu()) {
    const res = p === 0 ? 'win' : 'lose';
    score.add(res);
    showResult(res, res === 'win' ? 'You won!' : 'The computer won', 'You ' + fmt(a) + ', computer ' + fmt(b) + '.');
    setStatus(res === 'win' ? 'You won ' + fmt(a) + ' to ' + fmt(b) + '!' : 'The computer won ' + fmt(b) + ' to ' + fmt(a), res === 'win' ? '' : 'cpu');
    play(res === 'win' ? 'win' : 'lose', 0.1);
    track('game_end', { game: 'hot-dice', result: res });
  } else {
    showResult('win', names()[p] + ' wins!', 'Player 1 ' + fmt(a) + ', Player 2 ' + fmt(b) + '.');
    setStatus(names()[p] + ' wins!');
    play('win', 0.1);
  }
}

// keepFaces: the last roll stays on show (dimmed) until the next player rolls, so a Farkle can be seen
function reset(keepFaces) {
  if (!keepFaces) dice = [0, 0, 0, 0, 0, 0];
  live = [true, true, true, true, true, true]; pick = new Set(); pot = 0; rolled = false;
}

// ---------- New game, save and resume ----------
// Who starts takes turns from one game to the next.
function newGame() {
  guard.start();
  starter = 1 - (store.get(STARTER, 1) ? 1 : 0);
  store.set(STARTER, starter);
  totals = [0, 0]; turn = starter; over = false; busy = false; started = false; last = null;
  reset();
  $('result').hidden = true;
  store.set(SAVE, null);
  render();
  watchProgress();
  if (cpuNow()) cpuTurn();
  else setStatus(vsCpu() ? 'Your turn: roll' : names()[turn] + ' starts this game: roll', '');
}
// saved between turns only: the dice of a turn in progress are never saved, so a reload can't undo a Farkle
function save() {
  if (over || !started) return;
  store.set(SAVE, { opp: getOpp(), totals, turn, starter, last });
}
function resume() {
  const g = store.get(SAVE, null);
  if (!g || g.opp !== getOpp() || !Array.isArray(g.totals) || g.totals.length !== 2) return false;
  guard.start();
  totals = g.totals.map((n) => Math.max(0, Math.min(99999, n | 0))); turn = g.turn ? 1 : 0; starter = g.starter ? 1 : 0;
  last = g.last === 0 || g.last === 1 ? g.last : null;
  over = false; busy = true; started = true;
  reset();
  $('result').hidden = true;
  render();
  askResume(modeName(!vsCpu(), getLevel()) + ' · ' + fmt(totals[0]) + ' to ' + fmt(totals[1])).then((ok) => {
    busy = false;
    if (!ok) { store.set(SAVE, null); return newGame(); }
    watchProgress();
    render();
    if (cpuNow()) cpuTurn(); else promptTurn();
  });
  return true;
}

$('roll').addEventListener('click', () => { if (!cpuNow()) roll(); });
$('bank').addEventListener('click', () => { if (!cpuNow()) bank(); });
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, [role="dialog"], .resume-card')) return;
  if (cpuNow() || over) return;
  const k = e.key.toLowerCase();
  if (k === 'r') { e.preventDefault(); roll(); }
  else if (k === 'b') { e.preventDefault(); bank(); }
  else if (/^[1-6]$/.test(k)) { e.preventDefault(); toggle(+k - 1); }
});
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
// a game under way (a roll made, not finished): New game and the settings ask first; against the computer it counts as a loss
function watchProgress() {
  gameInProgress(() => started && !over, vsCpu() ? { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); store.set(SAVE, null); } } : {});
}
// the scoring table's little dice
document.querySelectorAll('.hd-score .md').forEach((m) => {
  const on = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[m.dataset.v];
  m.innerHTML = [...Array(9)].map((_, k) => (on.includes(k) ? '<b></b>' : '<span></span>')).join('');
});
animationSwitch();
if (!resume()) newGame();
