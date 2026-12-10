// Hearts: avoid taking hearts (1 point each) and the Queen of spades (13). Or take them all to shoot the moon.
// You against three computer players; the game ends when someone reaches 100, and the lowest score wins.
import { setStatus, levelSwitch, record, showResult, confirmNewGame, gameInProgress, hintButton } from './game-ui.js';
import { store } from './site.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { deck, suit, rank, short, name } from './cards.js';
import { TrickTable, sortHand, trickWinner, rankHi, SEAT_NAMES } from './tricks.js';
import { wait } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const QS = 11; // queen of spades: suit 0, rank 12 → id 11
const TWO_C = 3 * 13 + 1;
const GOAL = 100;
const SAVE = 'bgs-hearts-game';
const score = record('hearts');
// a new level starts a new game (after asking, if one is under way), so a game is played at one level
const getLevel = levelSwitch('hearts', () => newGame());
const table = new TrickTable($('area'));
const PASS_DIR = ['left', 'right', 'across', 'none'];
// who gets your cards: play goes clockwise from you to West, so West is on your left
const PASS_TO = { left: 'West, on your left', right: 'East, on your right', across: 'North, across' };
const PASS_ARROW = { left: '←', right: '→', across: '↑' };

let hands, totals, roundPts, round, phase, trick, leader, turn, broken, picked, seen, busy, over, firstTrick, history;
let acted = false;   // the player has passed or played: leaving now counts as a loss
let received = new Set();   // the cards passed to you, marked until you play your first card
let lastWin = '';           // who took the last trick, said with your next turn
const hintEl = document.querySelector('.board-hint');
function setHint(text) { if (hintEl && hintEl.firstChild && hintEl.firstChild.nodeType === 3) hintEl.firstChild.nodeValue = text + ' Your record: '; }
// Only one chain of turns may run. Every pause checks `loop` when it wakes: a new round or game bumps it,
// so a step left over from before stops instead of playing a second set of moves.
let loop = 0;
const pause = async (ms) => { const id = loop; await wait(ms); return id === loop; };

const pts = (c) => (suit(c) === 1 ? 1 : c === QS ? 13 : 0);
function legal(seat) {
  const h = hands[seat];
  if (trick.length) {
    const led = suit(trick[0].card);
    const follow = h.filter((c) => suit(c) === led);
    if (follow.length) return follow;
    if (firstTrick) { const safe = h.filter((c) => !pts(c)); if (safe.length) return safe; }
    return h;
  }
  if (firstTrick) return h.includes(TWO_C) ? [TWO_C] : h;
  if (!broken) { const nh = h.filter((c) => suit(c) !== 1); if (nh.length) return nh; }
  return h;
}

function draw() {
  setHint(phase === 'pass' ? 'Tap three cards to pass, then tap Pass. Tap a picked card again to put it back.' : 'Tap a card to play it. Cards you can’t play right now are dimmed.');
  const lg = phase === 'play' && turn === 0 && !busy ? new Set(legal(0)) : phase === 'pass' ? new Set(hands[0]) : new Set();
  table.draw({
    hands, trick, legal: lg, picked: phase === 'pass' ? picked : null, fresh: received, active: (phase === 'play' && turn === 0 && !busy) || phase === 'pass',
    labels: SEAT_NAMES.map((n, s) => n + ' · ' + totals[s] + (roundPts[s] ? ' (+' + roundPts[s] + ')' : '')),
    turn: phase === 'play' ? turn : -1,
    winning: trick.length ? trickWinner(trick) : -1
  });
  // Pass, and the round's scores with Next round, sit in the middle of the table
  const dir = PASS_DIR[(round - 1) % 4];
  $('pass-box').hidden = $('pass-btn').hidden = phase !== 'pass';
  $('pass-btn').disabled = picked.size !== 3;
  $('pass-btn').textContent = picked.size === 3 ? 'Pass these 3 ' + (PASS_ARROW[dir] || '') : 'Picked ' + picked.size + ' of 3';
  $('pass-say').textContent = 'Pick 3 cards to pass to ' + (PASS_TO[dir] || '');
  $('round-sum').hidden = $('next-round').hidden = phase !== 'between';
  table.hold($('pass-box'), 0.33); table.hold($('round-sum'));
  const body = $('score-body');
  body.innerHTML = history.map((r, i) => '<tr><td>' + (i + 1) + '</td>' + r.map((v) => '<td>' + v + '</td>').join('') + '</tr>').join('');
  $('score-foot').innerHTML = '<td>Total</td>' + totals.map((v) => '<td>' + v + '</td>').join('');
  save();
}

// ---------- Saved game: kept after every change, so a reload or a closed tab carries on where it was ----------
function save() {
  if (over || !hands) return store.set(SAVE, null);
  store.set(SAVE, { v: 1, hands, totals, roundPts, round, phase, trick, leader, turn, broken, picked: [...picked], received: [...received], seen: [...seen], firstTrick, history, acted });
}
function resume() {
  const g = store.get(SAVE, null);
  const ok = g && g.v === 1 && Array.isArray(g.hands) && g.hands.length === 4 && Array.isArray(g.totals) && Array.isArray(g.trick)
    && ['pass', 'passed', 'play', 'between'].includes(g.phase);
  if (!ok) return false;
  ({ hands, totals, roundPts, round, phase, trick, leader, turn, broken, firstTrick, history } = g);
  picked = new Set(g.picked || []); seen = new Set(g.seen || []); received = new Set(g.received || []); acted = !!g.acted; over = false; busy = false;
  loop++;
  $('result').hidden = true;
  setStatus('Your game is where you left it', 'neutral');
  if (phase === 'between') paintRound(history[history.length - 1] || [0, 0, 0, 0], -1);
  if (phase === 'passed') { startPlay(); return true; }
  draw();
  if (phase === 'play') { if (trick.length === 4) endTrick(); else next(); }
  return true;
}

function newRound() {
  loop++;
  const d = deck();
  hands = [0, 1, 2, 3].map((s) => sortHand(d.slice(s * 13, s * 13 + 13)));
  roundPts = [0, 0, 0, 0]; trick = []; broken = false; picked = new Set(); received = new Set(); seen = new Set(); firstTrick = true;
  const dir = PASS_DIR[(round - 1) % 4];
  if (dir === 'none') { phase = 'play'; lastWin = 'Round ' + round + ': no passing this round. '; startPlay(); }
  else { phase = 'pass'; setStatus('Round ' + round + ': pick 3 cards to pass ' + dir, ''); draw(); }
}

// computer passing: the dangerous spades, then high hearts, then high cards, emptying a short suit if it can
function aiPass(h) {
  const out = [];
  const spades = h.filter((c) => suit(c) === 0);
  for (const c of [QS, 0, 12]) if (h.includes(c) && spades.length < 5) out.push(c); // Q, A, K of spades
  const byHigh = h.slice().sort((a, b) => rankHi(b) - rankHi(a));
  for (const s of [3, 2]) { const cs = h.filter((c) => suit(c) === s); if (cs.length && cs.length <= 3 - out.length) cs.forEach((c) => out.includes(c) || out.push(c)); }
  for (const c of byHigh.filter((c) => suit(c) === 1)) if (out.length < 3 && !out.includes(c) && rankHi(c) >= 10) out.push(c);
  for (const c of byHigh) if (out.length < 3 && !out.includes(c)) out.push(c);
  return out.slice(0, 3);
}
function doPass() {
  const dir = PASS_DIR[(round - 1) % 4];
  const off = dir === 'left' ? 1 : dir === 'right' ? 3 : 2;
  const gives = [0, 1, 2, 3].map((s) => (s === 0 ? [...picked] : aiPass(hands[s])));
  gives.forEach((g, s) => { hands[s] = hands[s].filter((c) => !g.includes(c)); });
  gives.forEach((g, s) => { const to = (s + off) % 4; hands[to] = sortHand(hands[to].concat(g)); });
  const got = gives[(4 - off) % 4];
  picked = new Set(); received = new Set(got);
  play('shuffle');
  phase = 'passed'; acted = true;
  setStatus('You received ' + got.map(short).join(', '), 'neutral');
  draw();
  pause(1600).then((still) => { if (still) startPlay(); });
}

function startPlay() {
  phase = 'play';
  leader = hands.findIndex((h) => h.includes(TWO_C));
  turn = leader;
  draw();
  next();
}

async function next() {
  if (over) return;
  if (turn === 0) { setStatus(lastWin + (trick.length ? 'Your turn: follow suit if you can' : firstTrick ? 'Lead the 2 of clubs' : 'Your lead'), ''); lastWin = ''; draw(); return; }
  busy = true; draw();
  if (!(await pause(550))) return;
  busy = false;
  playCard(turn, aiPlay(turn));
}

// The computer: duck under the winning card when it can, dump points when it can't follow. Easy slips (see below).
function aiPlay(seat, lvl = getLevel()) {
  const opts = legal(seat);
  const hi = (a) => a.slice().sort((x, y) => rankHi(y) - rankHi(x));
  const lo = (a) => hi(a).reverse();
  // Easy slips like a beginner about a third of the time: it plays its highest card without thinking
  // (fails to duck, leads high). Never a random card, and never the Q♠ by accident.
  if (lvl === 'easy' && Math.random() < 0.35) return hi(opts.filter((c) => c !== QS))[0] ?? opts[0];
  if (!trick.length) {
    // lead low from the suit where we're safest; avoid leading spades while the queen is out and we hold high spades
    const qOut = !seen.has(QS) && !hands[seat].includes(QS);
    const pool = opts.filter((c) => !(suit(c) === 0 && qOut && rankHi(c) >= 12) && c !== QS);
    return lo(pool.length ? pool : opts)[0];
  }
  const led = suit(trick[0].card);
  const following = suit(opts[0]) === led && opts.every((c) => suit(c) === led);
  const win = trick.reduce((b, p) => (suit(p.card) === led && rankHi(p.card) > rankHi(b) ? p.card : b), trick[0].card);
  const trickPts = trick.reduce((a, p) => a + pts(p.card), 0);
  if (following) {
    const under = opts.filter((c) => rankHi(c) < rankHi(win));
    if (under.length) return hi(under)[0];
    // must win: if last to play and nothing nasty, win big; else win as low as we can
    if (trick.length === 3 && trickPts === 0) return hi(opts.filter((c) => c !== QS))[0] ?? hi(opts)[0];
    return lo(opts.filter((c) => c !== QS))[0] ?? opts[0];
  }
  // can't follow: dump the queen, then high hearts, then the highest card
  if (opts.includes(QS)) return QS;
  const hearts = hi(opts.filter((c) => suit(c) === 1));
  if (hearts.length && lvl !== 'easy') return hearts[0];
  return hi(opts)[0];
}

async function playCard(seat, c) {
  if (seat === 0) { acted = true; received = new Set(); }
  else table.say(SEAT_NAMES[seat] + ' plays the ' + name(c));
  hands[seat] = hands[seat].filter((x) => x !== c);
  trick.push({ seat, card: c });
  seen.add(c);
  if (suit(c) === 1) broken = true;
  play(c === QS ? 'error' : 'card');
  draw();
  if (trick.length < 4) { turn = (turn + 1) % 4; return next(); }
  busy = true;
  if (!(await pause(900))) return;
  endTrick();
}
function endTrick() {
  const w = trickWinner(trick);
  const p = trick.reduce((a, x) => a + pts(x.card), 0);
  roundPts[w] += p;
  lastWin = (w === 0 ? 'You took the trick' : SEAT_NAMES[w] + ' took the trick') + (p ? ' (' + p + (p === 1 ? ' point' : ' points') + ')' : '') + '. ';
  table.say(lastWin);
  if (p) setStatus((w === 0 ? 'You take ' : SEAT_NAMES[w] + ' takes ') + p + (p === 1 ? ' point' : ' points'), w === 0 ? 'cpu' : 'neutral');
  trick = []; firstTrick = false; turn = w; busy = false;
  draw();
  if (!hands[0].length) return endRound();
  next();
}

function endRound() {
  let add = roundPts.slice();
  const moon = add.findIndex((v) => v === 26);
  if (moon >= 0) { add = add.map((v, s) => (s === moon ? 0 : 26)); setStatus((moon === 0 ? 'You shot' : SEAT_NAMES[moon] + ' shot') + ' the moon!', moon === 0 ? '' : 'cpu'); play('king'); }
  totals = totals.map((t, s) => t + add[s]);
  history.push(add);
  roundPts = [0, 0, 0, 0];
  paintRound(add, moon);
  draw();
  if (Math.max(...totals) >= GOAL) return finish();
  round++;
  phase = 'between';
  draw();
  if (moon < 0) setStatus('Round over. You took ' + add[0] + (add[0] === 1 ? ' point' : ' points'), add[0] ? 'neutral' : '');
}

// the round's points for each player, then the running totals (lowest is best)
function paintRound(add, moon) {
  const low = Math.min(...totals);
  $('round-lines').innerHTML = '<thead><tr><th></th><th>This round</th><th>Total</th></tr></thead><tbody>' +
    SEAT_NAMES.map((n, s) => '<tr class="hs-pts"><td>' + n + (totals[s] === low ? ' ★' : '') + '</td><td>' + (add[s] ? '+' + add[s] : '0') + '</td><td>' + totals[s] + '</td></tr>').join('') + '</tbody>';
  $('round-note').textContent = moon >= 0 ? (moon === 0 ? 'You' : SEAT_NAMES[moon]) + ' shot the moon: everyone else takes 26.' : 'Lowest total leads (★). The game ends when someone reaches ' + GOAL + '.';
}

function finish() {
  over = true;
  const low = Math.min(...totals);
  // sharing the lowest score is a draw, not a win
  const tied = totals[0] === low && totals.filter((t) => t === low).length > 1;
  const won = totals[0] === low && !tied;
  score.add(won ? 'win' : tied ? 'draw' : 'lose');
  save();
  const order = [0, 1, 2, 3].sort((a, b) => totals[a] - totals[b]);
  showResult(won ? 'win' : tied ? 'draw' : 'lose', won ? 'You won!' : tied ? 'A shared win' : SEAT_NAMES[order[0]] + ' won', 'Final scores: ' + order.map((s) => SEAT_NAMES[s] + ' ' + totals[s]).join(', ') + '.');
  $('round-sum').hidden = $('next-round').hidden = true;
  setStatus(won ? 'You won with ' + totals[0] + '!' : tied ? 'You share the lowest score' : 'Game over', won || tied ? '' : 'cpu');
  play(won ? 'win' : tied ? 'found' : 'lose', 0.1);
  track('game_end', { game: 'hearts', result: won ? 'win' : tied ? 'draw' : 'lose' });
}

function newGame() {
  totals = [0, 0, 0, 0]; round = 1; over = false; busy = false; history = []; acted = false;
  $('result').hidden = true;
  hint.reset();
  track('game_start', { game: 'hearts' });
  newRound();
}

$('area').addEventListener('click', (e) => {
  if (e.target.closest('.table-act')) return;
  const c = table.idFrom(e);
  if (c == null || !hands[0].includes(c)) return;
  if (phase === 'pass') {
    if (picked.has(c)) picked.delete(c);
    else if (picked.size < 3) picked.add(c);
    else { setStatus('You’ve picked 3. Tap one of them to put it back', 'neutral'); return shake(table.els().get(c), play); }
    play('select'); return draw();
  }
  if (phase !== 'play' || turn !== 0 || busy || over) return;
  if (!legal(0).includes(c)) {
    shake(table.els().get(c), play);
    setStatus(firstTrick && !trick.length ? 'The 2 of clubs leads the first trick' : trick.length ? 'You must follow suit' : 'Hearts aren’t broken yet', 'neutral');
    return;
  }
  playCard(0, c);
});
$('area').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.pc')) { e.preventDefault(); e.target.click(); } });
$('pass-btn').addEventListener('click', () => { if (picked.size === 3 && phase === 'pass') doPass(); });
$('next-round').addEventListener('click', () => { if (phase === 'between') newRound(); });
// Hint: the three cards the computer would pass, or the card the Hard computer would play for you
const hint = hintButton({
  after: $('new-game'),
  shown: () => true,
  find: () => {
    if (!hands || over) return null;
    if (phase === 'pass') return aiPass(hands[0]).map((c) => table.els().get(c));
    if (phase !== 'play' || turn !== 0 || busy) return null;
    return [table.els().get(aiPlay(0, 'hard'))];
  }
});
// safe at any time: newRound() stops any turn still pending
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
window.addEventListener('pagehide', save);
let raf = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { table.measure(); draw(); }); });
if (!resume()) newGame();
// leaving a game you've played in counts as a loss, so the record can't be kept clean by starting again
gameInProgress(() => acted && !over, { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); acted = false; } });
