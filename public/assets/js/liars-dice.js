// Liar's Dice: everyone rolls in secret, then bids on how many of a number are on the whole table.
// Ones are wild. Call "Liar!" on a bid you don't believe. Lose a challenge, lose a die. Last player with dice wins.
import { store } from './site.js';
import { setStatus, levelSwitch, record, showResult, gameInProgress, confirmNewGame, animationSwitch, askResume } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { makeDie, paintDie, pace, d6 } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const score = record('liars', { draws: false });
const getLevel = levelSwitch('liars', () => newGame());
const SEATS_KEY = 'bgs-liars-seats';
const SAVE = 'bgs-liars-game';
const NAMES = ['You', 'Rosa', 'Otto', 'Mei'];
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const plural = (q, f) => q + ' × ' + f + (q === 1 ? '' : 's');

let seats = [2, 3].includes(store.get(SEATS_KEY, 3)) ? store.get(SEATS_KEY, 3) : 3; // computer players
// pending: after a reveal, who opens the next round (it waits for Next round). lastBid[p]: p's latest bid this round.
let counts, hands, turn, bid, log, over, busy, revealed, started, qty, face, pending, lastBid, result;
let round = 0;   // bumped by every new round and game, so a reveal or computer turn still waiting can tell it's stale

const myDice = [0, 1, 2, 3, 4].map(() => makeDie($('ld-mine')));
const alive = () => counts.map((n, p) => (n > 0 ? p : -1)).filter((p) => p >= 0);
const totalDice = () => counts.reduce((a, b) => a + b, 0);
const nextAlive = (p) => { let q = p; do { q = (q + 1) % counts.length; } while (counts[q] === 0); return q; };
const higher = (a, b) => !b || a.q > b.q || (a.q === b.q && a.f > b.f);
const countOf = (f) => hands.flat().filter((v) => v === f || v === 1).length;
const myTurn = () => turn === 0 && !over && !busy && !revealed && counts[0] > 0;

// Chance that at least k of n unknown dice show face f (with 1s wild, p = 1/3).
function atLeast(k, n) {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let p = 0, c = 1;
  for (let i = 0; i <= n; i++) {
    if (i > 0) c = c * (n - i + 1) / i;
    if (i >= k) p += c * Math.pow(1 / 3, i) * Math.pow(2 / 3, n - i);
  }
  return p;
}

const miniDie = (v, hit) => '<i class="ld-md' + (hit ? ' hit' : '') + (v ? '' : ' blank') + '">' + (v ? [...Array(9)].map((_, k) => (PIPS[v].includes(k) ? '<b></b>' : '<span></span>')).join('') : '') + '</i>';

function render() {
  const match = (v) => revealed && bid && (v === bid.f || v === 1);
  hands[0].forEach((v, j) => { paintDie(myDice[j], v); myDice[j].classList.toggle('hit', match(v)); });
  myDice.forEach((el, j) => { el.hidden = j >= counts[0]; });
  const box = $('ld-seats');
  box.textContent = '';
  for (let p = 1; p < counts.length; p++) {
    const s = document.createElement('div');
    s.className = 'ld-seat' + (turn === p && !over && !revealed ? ' now' : '') + (counts[p] === 0 ? ' out' : '');
    let dice = '';
    for (let j = 0; j < counts[p]; j++) dice += miniDie(revealed ? hands[p][j] : 0, match(hands[p][j]));
    const said = revealed && bid ? 'had ' + hands[p].filter(match).length : lastBid[p] ? (lastBid[p] === 'liar' ? 'Liar!' : plural(lastBid[p].q, lastBid[p].f)) : '';
    s.innerHTML = '<b class="ld-name">' + NAMES[p] + '</b><span class="cup">' + (counts[p] ? dice : 'Out') + '</span><small class="ld-said">' + (said || ' ') + '</small>';
    // the number of dice each player has is the key public fact; after a reveal, what they had
    s.setAttribute('role', 'group');
    s.setAttribute('aria-label', NAMES[p] + ', ' + (counts[p] ? counts[p] + (counts[p] === 1 ? ' die' : ' dice') : 'out') +
      (revealed && counts[p] ? ', had ' + hands[p].join(', ') : '') + (turn === p && !over && !revealed ? ', bidding now' : '') + (said && !revealed ? ', last bid ' + said : ''));
    box.appendChild(s);
  }
  $('ld-total').textContent = String(totalDice());
  $('ld-bid').innerHTML = bid ? '<b>' + bid.q + '</b> × ' + miniDie(bid.f) + '<small>by ' + NAMES[bid.by] + '</small>' : '<small class="ld-none">No bid yet</small>';
  $('ld-result').textContent = result || '';
  $('ld-result').hidden = !result;
  const mine = myTurn();
  $('qty').textContent = String(qty);
  document.querySelectorAll('[data-face]').forEach((b) => { b.setAttribute('aria-pressed', String(Number(b.dataset.face) === face)); b.disabled = !mine; });
  $('q-down').disabled = !mine || qty <= 1; $('q-up').disabled = !mine || qty >= totalDice();
  // Bid stays focusable while others bid (aria-disabled), and becomes Next round after a reveal
  const next = pending != null && !over;
  $('do-bid').disabled = over;
  $('do-bid').setAttribute('aria-disabled', String(!next && (!mine || !higher({ q: qty, f: face }, bid))));
  $('bid-text').textContent = next ? 'Next round' : 'Bid';
  $('do-liar').disabled = !mine || !bid;
  $('ld-log').innerHTML = log.slice(-8).map((l) => '<li>' + l + '</li>').join('');
}

function minBid() {
  if (!bid) return { q: 1, f: 2 };
  return bid.f < 6 ? { q: bid.q, f: bid.f + 1 } : { q: bid.q + 1, f: 2 };
}

function makeBid(p, q, f) {
  bid = { q, f, by: p };
  lastBid[p] = { q, f };
  log.push(NAMES[p] + ': ' + plural(q, f));
  play('place');
  turn = nextAlive(p);
  if (turn === 0) { const m = minBid(); if (!higher({ q: qty, f: face }, bid)) { qty = m.q; face = m.f; } }
  save();
  render();
  setStatus((p === 0 ? 'You bid ' : NAMES[p] + ' bids ') + plural(q, f) + '. ' + (turn === 0 ? 'Raise or call Liar!' : NAMES[turn] + ' is thinking'), p ? 'cpu' : '');
  if (turn === 0) focusBid(); else cpuTurn();
}
// keyboard players land on Bid when their turn comes (unless they're elsewhere on the page)
function focusBid() {
  const a = document.activeElement;
  if (!a || a === document.body || $('ld-controls').contains(a) || a.closest?.('.dice-btns')) $('do-bid').focus({ preventScroll: true });
}

async function callLiar(p) {
  if (!bid || revealed) return;
  const r = round;
  busy = true;
  const target = bid.by;
  lastBid[p] = 'liar';
  log.push(NAMES[p] + ': Liar!');
  setStatus(p === 0 ? 'You call ' + NAMES[target] + ' a liar!' : NAMES[p] + ' calls ' + (target === 0 ? 'you' : NAMES[target]) + ' a liar!', p ? 'cpu' : '');
  play('error');
  revealed = true;
  render();
  await pace(900);
  if (r !== round) return;   // a new game started meanwhile
  const actual = countOf(bid.f);
  const bidderRight = actual >= bid.q;
  const loser = bidderRight ? p : target;
  counts[loser]--;
  const parts = counts.map((_, q) => (hands[q].length ? NAMES[q] + ' ' + hands[q].filter((v) => v === bid.f || v === 1).length : '')).filter(Boolean);
  result = parts.join(', ') + ' = ' + actual;
  log.push('There were ' + plural(actual, bid.f) + '. ' + NAMES[loser] + (loser === 0 ? ' lose' : ' loses') + ' a die');
  setStatus('There were ' + actual + ' (with 1s). ' + (loser === 0 ? 'You lose' : NAMES[loser] + ' loses') + ' a die', loser === 0 ? 'cpu' : '');
  play(loser === 0 ? 'lose' : 'capture');
  busy = false;
  if (counts[0] === 0) { render(); return finish(false); }
  if (alive().length === 1) { render(); return finish(true); }
  // the reveal stays until Next round is pressed
  pending = counts[loser] > 0 ? loser : nextAlive(loser);
  save();
  render();
  focusBid();
}

// The computer weighs the bid against what it can see and what's likely in the cups it can't.
async function cpuTurn() {
  const r = round;
  busy = true;
  render();
  await pace(700 + Math.random() * 600);
  if (r !== round) return;
  busy = false;
  if (over) return;
  const p = turn, lvl = getLevel();
  const mine = hands[p];
  const unknown = totalDice() - counts[p];
  const have = (f) => mine.filter((v) => v === f || v === 1).length;
  const chance = (b) => atLeast(b.q - have(b.f), unknown);
  if (bid) {
    const c = chance(bid);
    const doubt = lvl === 'easy' ? 0.25 + Math.random() * 0.25 : lvl === 'medium' ? 0.4 : 0.48;
    if (c < doubt) return callLiar(p);
  }
  // raise: the face it holds most of, at the lowest legal quantity, sometimes a little bluff
  const faces = [2, 3, 4, 5, 6].sort((a, b) => have(b) - have(a) || b - a);
  let pick = null;
  for (const f of faces) {
    let q = bid ? (f > bid.f ? bid.q : bid.q + 1) : Math.max(1, Math.round(have(f) + unknown / 3 - (lvl === 'hard' ? 1 : 0)));
    if (lvl === 'easy' && Math.random() < 0.3) q++;
    const b = { q, f };
    if (!higher(b, bid)) continue;
    const c = chance(b);
    if (!pick || c > pick.c) pick = { ...b, c };
  }
  if (!pick || (bid && pick.c < 0.3 && lvl !== 'easy')) return callLiar(p);
  makeBid(p, pick.q, pick.f);
}

function newRound(start) {
  round++;
  hands = counts.map((n) => Array.from({ length: n }, d6).sort());
  bid = null; revealed = false; turn = start; pending = null; result = '';
  lastBid = counts.map(() => null);
  qty = 1; face = 2;
  log.push('New round: ' + totalDice() + ' dice on the table');
  if (started) play('shuffle');
  save();
  beginTurn();
}
function beginTurn() {
  render();
  setStatus(turn === 0 ? (bid ? 'Your turn: raise or call Liar!' : 'Your bid to open the round') : NAMES[turn] + (bid ? ' is thinking' : ' opens the bidding'), turn ? 'cpu' : '');
  if (turn !== 0) cpuTurn(); else focusBid();
}

function finish(won) {
  over = true; revealed = true; pending = null;
  store.set(SAVE, null);
  render();
  score.add(won ? 'win' : 'lose');
  showResult(won ? 'win' : 'lose', won ? 'You won!' : 'You’re out of dice', won ? 'You’re the last player with dice.' : 'Better luck next time. Bluff a little more, or call a little sooner.');
  setStatus(won ? 'You won!' : 'You’re out', won ? '' : 'cpu');
  play(won ? 'win' : 'lose', 0.1);
  track('game_end', { game: 'liars-dice', result: won ? 'win' : 'lose' });
}

// ---------- New game, save and resume ----------
function newGame() {
  counts = new Array(seats + 1).fill(5); log = []; over = false; busy = false; started = false;
  $('result').hidden = true;
  store.set(SAVE, null);
  watchProgress();
  newRound(0);
}
// saved after every bid and reveal, with the same hands, so a reload is never a fresh deal
function save() {
  if (over || !started) return;
  store.set(SAVE, { seats, counts, hands, turn, bid, log: log.slice(-12), revealed, pending, lastBid, result });
}
function resume() {
  const g = store.get(SAVE, null);
  if (!g || g.seats !== seats || !Array.isArray(g.counts) || g.counts.length !== seats + 1 || !Array.isArray(g.hands)) return false;
  const ok = g.counts.every((n, p) => Number.isInteger(n) && n >= 0 && n <= 5 && Array.isArray(g.hands[p]) && g.hands[p].length === n && g.hands[p].every((v) => v >= 1 && v <= 6));
  if (!ok || g.counts[0] === 0) return false;
  round++;
  counts = g.counts; hands = g.hands; turn = g.turn | 0; bid = g.bid || null; log = g.log || [];
  revealed = !!g.revealed && g.pending != null; pending = revealed ? g.pending : null; result = revealed ? g.result || '' : '';
  lastBid = Array.isArray(g.lastBid) ? g.lastBid : counts.map(() => null);
  over = false; busy = true; started = true;
  if (counts[turn] === 0) turn = nextAlive(turn);
  const m = minBid(); qty = m.q; face = m.f;
  $('result').hidden = true;
  render();
  askResume(getLevel()[0].toUpperCase() + getLevel().slice(1) + ' · ' + seats + ' computers · you have ' + counts[0] + (counts[0] === 1 ? ' die' : ' dice')).then((yes) => {
    busy = false;
    if (!yes) { store.set(SAVE, null); return newGame(); }
    watchProgress();
    if (pending != null) { render(); setStatus('Round over. Press Next round', ''); focusBid(); }
    else beginTurn();
  });
  return true;
}

function startedNow() { if (!started) { started = true; track('game_start', { game: 'liars-dice', seats }); watchProgress(); } }
function bidNow() {
  if (pending != null && !over) return newRound(pending);
  if (!myTurn()) return;
  if (!higher({ q: qty, f: face }, bid)) { shake($('ld-controls'), play); setStatus('Your bid must beat ' + plural(bid.q, bid.f), 'neutral'); return; }
  startedNow();
  makeBid(0, qty, face);
}
function liarNow() { if (myTurn() && bid) { startedNow(); callLiar(0); } }
function setQty(d) { if (!myTurn()) return; qty = Math.max(1, Math.min(totalDice(), qty + d)); render(); }
function setFace(f) { if (!myTurn()) return; face = f; play('select'); render(); }

document.querySelectorAll('[data-face]').forEach((b) => b.addEventListener('click', () => setFace(Number(b.dataset.face))));
$('q-down').addEventListener('click', () => setQty(-1));
$('q-up').addEventListener('click', () => setQty(1));
$('do-bid').addEventListener('click', bidNow);
$('do-liar').addEventListener('click', liarNow);
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, .resume-card, .seg')) return;
  const k = e.key.toLowerCase();
  if (k === 'arrowup' || k === '+' || k === '=') { e.preventDefault(); setQty(1); }
  else if (k === 'arrowdown' || k === '-') { e.preventDefault(); setQty(-1); }
  else if (/^[2-6]$/.test(k)) { e.preventDefault(); setFace(Number(k)); }
  else if (k === 'l') { e.preventDefault(); liarNow(); }
  else if (k === 'n' && pending != null) { e.preventDefault(); bidNow(); }
  else if (k === 'enter' && !e.target.closest?.('button')) { e.preventDefault(); bidNow(); }
});
document.querySelectorAll('[data-seats]').forEach((b) => {
  b.setAttribute('aria-pressed', String(Number(b.dataset.seats) === seats));
  b.addEventListener('click', async () => {
    if (Number(b.dataset.seats) === seats || !(await confirmNewGame())) return;
    seats = Number(b.dataset.seats); store.set(SEATS_KEY, seats);
    document.querySelectorAll('[data-seats]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.seats) === seats)));
    newGame();
  });
});
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
// a game under way (a bid made, not finished): New game and the settings ask first, and quitting counts as a loss
function watchProgress() {
  gameInProgress(() => started && !over, { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); store.set(SAVE, null); } });
}
animationSwitch();
if (!resume()) newGame();
