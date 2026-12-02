// Spades: you and North are partners against West and East. Bid how many tricks your team will take;
// spades are always trumps. Make your bid to score 10 a trick, plus 1 for each extra (bags). First to 250.
import { setStatus, levelSwitch, record, showResult, confirmNewGame, gameInProgress } from './game-ui.js';
import { store } from './site.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { deck, suit, rank, name } from './cards.js';
const ALL = Array.from({ length: 52 }, (_, i) => i);
import { TrickTable, sortHand, trickWinner, rankHi, SEAT_NAMES } from './tricks.js';
import { wait } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const GOAL = 250, SPADE = 0;
const SAVE = 'bgs-spades-game';
// a game to 250 always has a winner, so the record has no draws
const score = record('spades', { draws: false });
// a new level starts a new game (after asking, if one is under way), so a game is played at one level
const getLevel = levelSwitch('spades', () => newGame());
const table = new TrickTable($('area'));
const bidLabel = $('bid-box').querySelector('span');
$('bid-n').setAttribute('aria-live', 'polite');   // a screen reader hears the new bid after − or +
let suggested = 3;
const team = (s) => s % 2; // 0: you + North, 1: West + East

let hands, bids, tricks, totals, bags, dealer, phase, trick, turn, broken, busy, over, myBid, history, seen;
let acted = false;   // the player has bid or played: leaving now counts as a loss
// Only one chain of turns may run. Every pause checks `loop` when it wakes: a new round or game bumps it,
// so a step left over from before stops instead of playing a second set of moves.
let loop = 0, bidTimer = 0;
let lastWin = '';   // who took the last trick, said with your next turn
const pause = async (ms) => { const id = loop; await wait(ms); return id === loop; };

function legal(seat) {
  const h = hands[seat];
  if (trick.length) {
    const led = suit(trick[0].card);
    const f = h.filter((c) => suit(c) === led);
    return f.length ? f : h;
  }
  if (!broken) { const ns = h.filter((c) => suit(c) !== SPADE); if (ns.length) return ns; }
  return h;
}
const teamBid = (t) => bids.reduce((a, b, s) => a + (team(s) === t && b != null ? b : 0), 0);
const teamTricks = (t) => tricks.reduce((a, b, s) => a + (team(s) === t ? b : 0), 0);

// the tip under the table: what to do now
const hintEl = document.querySelector('.board-hint');
function setHint(text) { if (hintEl && hintEl.firstChild && hintEl.firstChild.nodeType === 3) hintEl.firstChild.nodeValue = text + ' Your record: '; }
// your bid can't take the team past 13 tricks
const maxBid = () => 13 - (bids[2] ?? 0);
function draw() {
  setHint(phase === 'bid' ? 'Choose how many tricks you’ll take with − and +, then tap Bid. The suggestion counts your aces, kings and spades.' : 'Tap a card to play it. Cards you can’t play are dimmed.');
  table.draw({
    hands, trick, legal: phase === 'play' && turn === 0 && !busy ? new Set(legal(0)) : new Set(),
    active: phase === 'play' && turn === 0 && !busy,
    labels: SEAT_NAMES.map((n, s) => n + (bids[s] != null ? ' · bid ' + bids[s] + ' · won ' + tricks[s] : '')),
    turn: phase === 'play' ? turn : -1,
    winning: trick.length ? trickWinner(trick, SPADE) : -1
  });
  $('bid-box').hidden = phase !== 'bid' || turn !== 0;
  $('bid-n').textContent = String(myBid);
  $('bid-up').disabled = myBid >= maxBid();
  $('bid-down').disabled = myBid <= 1;
  bidLabel.textContent = 'Your bid (suggested ' + suggested + ')';
  $('next-round').hidden = phase !== 'between';
  $('t0').textContent = totals[0] + ' (bags ' + bags[0] + ')';
  $('t1').textContent = totals[1] + ' (bags ' + bags[1] + ')';
  $('b0').textContent = phase === 'bid' && bids[0] == null ? '–' : teamTricks(0) + ' of ' + teamBid(0);
  $('b1').textContent = phase === 'bid' && (bids[1] == null || bids[3] == null) ? '–' : teamTricks(1) + ' of ' + teamBid(1);
  save();
}

// ---------- Saved game: kept after every change, so a reload or a closed tab carries on where it was ----------
function save() {
  if (over || !hands) return store.set(SAVE, null);
  store.set(SAVE, { v: 1, hands, bids, tricks, totals, bags, dealer, phase, trick, turn, broken, myBid, history, seen: [...seen], acted });
}
function resume() {
  const g = store.get(SAVE, null);
  const ok = g && g.v === 1 && Array.isArray(g.hands) && g.hands.length === 4 && Array.isArray(g.bids) && Array.isArray(g.trick)
    && ['bid', 'starting', 'play', 'between'].includes(g.phase);
  if (!ok) return false;
  ({ hands, bids, tricks, totals, bags, dealer, phase, trick, turn, broken, myBid, history } = g);
  seen = new Set(g.seen || []); acted = !!g.acted; over = false; busy = false;
  loop++; clearTimeout(bidTimer);
  $('result').hidden = true;
  setStatus('Your game is where you left it', 'neutral');
  if (phase === 'bid') { draw(); nextBid(); return true; }
  if (phase === 'starting') phase = 'play';
  draw();
  if (phase === 'play') { if (trick.length === 4) endTrick(); else nextPlay(); }
  return true;
}

// count likely tricks: high cards in side suits, and spades
function aiBid(h) {
  let t = 0;
  for (let s = 1; s <= 3; s++) {
    const cs = h.filter((c) => suit(c) === s).map(rankHi);
    if (cs.includes(14)) t += 1;
    if (cs.includes(13) && cs.length >= 2) t += 0.8;
    if (cs.includes(12) && cs.length >= 3) t += 0.4;
    if (cs.length <= 1) t += 0.4; // short suits let spades trump
  }
  const sp = h.filter((c) => suit(c) === SPADE).map(rankHi);
  t += sp.filter((r) => r >= 12).length * 0.9 + Math.max(0, sp.length - 3) * 0.8;
  return Math.max(1, Math.min(13, Math.round(t)));
}

function newRound() {
  loop++; clearTimeout(bidTimer);
  const d = deck();
  hands = [0, 1, 2, 3].map((s) => sortHand(d.slice(s * 13, s * 13 + 13)));
  bids = [null, null, null, null]; tricks = [0, 0, 0, 0]; trick = []; broken = false; seen = new Set();
  phase = 'bid';
  turn = (dealer + 1) % 4;
  myBid = suggested = Math.max(1, Math.min(13, aiBid(hands[0])));
  draw();
  nextBid();
}
async function nextBid() {
  if (bids.every((b) => b != null)) {
    phase = 'starting';
    turn = (dealer + 1) % 4;
    setStatus('Your team bid ' + teamBid(0) + '. They bid ' + teamBid(1), 'neutral');
    draw();
    if (!(await pause(800))) return;
    phase = 'play';
    return nextPlay();
  }
  if (bids[turn] != null) { turn = (turn + 1) % 4; return nextBid(); }
  if (turn === 0) {
    myBid = suggested = Math.min(suggested, maxBid());
    setStatus('How many tricks will you take?' + (bids[2] != null ? ' North bid ' + bids[2] : ''), ''); draw(); return;
  }
  busy = true; draw();
  if (!(await pause(500))) return;
  busy = false;
  bids[turn] = aiBid(hands[turn]);
  setStatus(SEAT_NAMES[turn] + ' bids ' + bids[turn], team(turn) ? 'cpu' : '');
  turn = (turn + 1) % 4;
  draw();
  bidTimer = setTimeout(nextBid, 400);
}

async function nextPlay() {
  if (over) return;
  if (turn === 0) { setStatus(lastWin + (trick.length ? 'Your turn: follow suit if you can' : 'Your lead'), ''); lastWin = ''; draw(); return; }
  busy = true; draw();
  if (!(await pause(550))) return;
  busy = false;
  playCard(turn, aiPlay(turn));
}

function aiPlay(seat) {
  const opts = legal(seat), lvl = getLevel();
  if (lvl === 'easy' && Math.random() < 0.3) return opts[Math.floor(Math.random() * opts.length)];
  const hi = (a) => a.slice().sort((x, y) => (suit(y) === SPADE) - (suit(x) === SPADE) || rankHi(y) - rankHi(x));
  const lo = (a) => a.slice().sort((x, y) => (suit(x) === SPADE) - (suit(y) === SPADE) || rankHi(x) - rankHi(y));
  const t = team(seat);
  const needMore = teamTricks(t) < teamBid(t);
  if (!trick.length) {
    const aces = opts.filter((c) => suit(c) !== SPADE && rankHi(c) === 14);
    if (aces.length) return aces[0];
    if (broken && lvl === 'hard') { const sp = opts.filter((c) => suit(c) === SPADE && rankHi(c) >= 13); if (sp.length) return sp[0]; }
    // Hard counts the cards played: lead a card that is now the highest left in its suit (a sure trick)
    if (lvl === 'hard' && needMore) {
      const top = opts.filter((c) => suit(c) !== SPADE && rankHi(c) < 14 && !ALL.some((x) => suit(x) === suit(c) && rankHi(x) > rankHi(c) && !seen.has(x) && !hands[seat].includes(x)));
      if (top.length) return top[0];
    }
    return lo(opts)[0];
  }
  const winner = trickWinner(trick, SPADE);
  const winCard = trick.find((p) => p.seat === winner).card;
  const partnerWinning = team(winner) === t;
  const beats = (c) => trickWinner(trick.concat([{ seat, card: c }]), SPADE) === seat;
  const winners = opts.filter(beats);
  // don't overtake your partner: play low. Hard steps in only when the partner's card is low and an opponent still has to play
  if (partnerWinning && !(lvl === 'hard' && trick.length === 2 && rankHi(winCard) < 11 && suit(winCard) !== SPADE && needMore)) return lo(opts)[0];
  if (winners.length && (needMore || lvl === 'easy')) {
    // win as cheaply as possible
    return winners.sort((a, b) => (suit(a) === SPADE) - (suit(b) === SPADE) || rankHi(a) - rankHi(b))[0];
  }
  return lo(opts)[0];
}

async function playCard(seat, c) {
  if (seat === 0) acted = true;
  hands[seat] = hands[seat].filter((x) => x !== c);
  trick.push({ seat, card: c });
  seen.add(c);
  if (suit(c) === SPADE) broken = true;
  if (seat !== 0) table.say(SEAT_NAMES[seat] + ' plays the ' + name(c));
  play(suit(c) === SPADE && trick.length > 1 && suit(trick[0].card) !== SPADE ? 'capture' : 'card');
  draw();
  if (trick.length < 4) { turn = (turn + 1) % 4; return nextPlay(); }
  busy = true;
  if (!(await pause(900))) return;
  endTrick();
}
function endTrick() {
  const w = trickWinner(trick, SPADE);
  tricks[w]++;
  lastWin = (w === 0 ? 'You won' : SEAT_NAMES[w] + ' won') + ' the trick. ';
  table.say(lastWin);
  trick = []; turn = w; busy = false;
  draw();
  if (!hands[0].length) return endRound();
  nextPlay();
}

function endRound() {
  const add = [0, 1].map((t) => {
    const b = teamBid(t), got = teamTricks(t);
    if (got >= b) { bags[t] += got - b; return 10 * b + (got - b); }
    return -10 * b;
  });
  [0, 1].forEach((t) => { if (bags[t] >= 10) { bags[t] -= 10; add[t] -= 100; } });
  totals = totals.map((v, t) => v + add[t]);
  history.push(add);
  const made = teamTricks(0) >= teamBid(0);
  setStatus('Your team ' + (made ? 'made' : 'missed') + ' its bid: ' + (add[0] >= 0 ? '+' : '') + add[0] + '. Them: ' + (add[1] >= 0 ? '+' : '') + add[1], made ? '' : 'cpu');
  play(made ? 'found' : 'lose');
  dealer = (dealer + 1) % 4;
  if ((totals[0] >= GOAL || totals[1] >= GOAL) && totals[0] !== totals[1]) return finish();
  phase = 'between';
  draw();
}

function finish() {
  over = true; phase = 'over';
  draw();
  store.set(SAVE, null);
  const won = totals[0] > totals[1];
  score.add(won ? 'win' : 'lose');
  const rounds = history.map((r, i) => 'round ' + (i + 1) + ': ' + (r[0] >= 0 ? '+' : '') + r[0] + ' / ' + (r[1] >= 0 ? '+' : '') + r[1]).join(', ');
  showResult(won ? 'win' : 'lose', won ? 'Your team won!' : 'West and East won', 'You and North ' + totals[0] + ', West and East ' + totals[1] + '. By round (you / them): ' + rounds + '.');
  play(won ? 'win' : 'lose', 0.1);
  track('game_end', { game: 'spades', result: won ? 'win' : 'lose' });
}

function newGame() {
  totals = [0, 0]; bags = [0, 0]; dealer = 3; over = false; busy = false; history = []; acted = false;
  $('result').hidden = true;
  track('game_start', { game: 'spades' });
  newRound();
}

$('area').addEventListener('click', (e) => {
  const c = table.idFrom(e);
  if (c == null || !hands[0].includes(c) || phase !== 'play' || turn !== 0 || busy || over) return;
  if (!legal(0).includes(c)) { shake(table.els().get(c), play); setStatus(trick.length ? 'You must follow suit' : 'Spades aren’t broken yet', 'neutral'); return; }
  playCard(0, c);
});
$('area').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.pc')) { e.preventDefault(); e.target.click(); } });
$('bid-down').addEventListener('click', () => { myBid = Math.max(1, myBid - 1); draw(); });
$('bid-up').addEventListener('click', () => { myBid = Math.min(maxBid(), myBid + 1); draw(); });
$('bid-btn').addEventListener('click', () => {
  if (phase !== 'bid' || turn !== 0) return;
  bids[0] = Math.min(myBid, maxBid()); acted = true; play('place');
  clearTimeout(bidTimer);   // the computer's next bid may still be queued: this one takes over
  turn = 1; draw(); bidTimer = setTimeout(nextBid, 300);
});
$('next-round').addEventListener('click', () => { if (phase === 'between') newRound(); });
// safe at any time: newRound() stops any turn still pending
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
window.addEventListener('pagehide', save);
let raf = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { table.measure(); draw(); }); });
if (!resume()) newGame();
// leaving a game you've played in counts as a loss, so the record can't be kept clean by starting again
gameInProgress(() => acted && !over, { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); acted = false; } });
void rank;
