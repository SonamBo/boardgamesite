// Spades: you and North are partners against West and East. Bid how many tricks you'll take (or nil: none);
// spades are always trumps. Make your team's bid to score 10 a trick, plus 1 for each extra (bags). First to 250.
import { setStatus, levelSwitch, record, showResult, confirmNewGame, gameInProgress, hintButton, animationSwitch } from './game-ui.js';
import { store } from './site.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { deck, suit, rank, name } from './cards.js';
import { TrickTable, sortHand, trickWinner, rankHi, SEAT_NAMES } from './tricks.js';
import { scoreRound } from './spades-score.js';
import { pace } from './dice-ui.js';

const ALL = Array.from({ length: 52 }, (_, i) => i);
const $ = (id) => document.getElementById(id);
const GOAL = 250, SPADE = 0;
const SAVE = 'bgs-spades-game';
// a game to 250 always has a winner, so the record has no draws
const score = record('spades', { draws: false });
// a new level starts a new game (after asking, if one is under way), so a game is played at one level
const getLevel = levelSwitch('spades', () => newGame());
const table = new TrickTable($('area'));
$('bid-n').setAttribute('aria-live', 'polite');   // a screen reader hears the new bid after − or +
let suggested = 3;
const team = (s) => s % 2; // 0: you + North, 1: West + East
const partner = (s) => (s + 2) % 4;
const TEAM_NAMES = ['You + North', 'West + East'];

let hands, bids, tricks, totals, bags, dealer, phase, trick, turn, broken, busy, over, myBid, history, seen;
let acted = false;   // the player has bid or played: leaving now counts as a loss
// Only one chain of turns may run. Every pause checks `loop` when it wakes: a new round or game bumps it,
// so a step left over from before stops instead of playing a second set of moves.
let loop = 0, bidTimer = 0;
let lastWin = '';   // who took the last trick, said with your next turn
// the computer's pauses follow the Animation speed switch (Fast halves them)
const pause = async (ms) => { const id = loop; await pace(ms); return id === loop; };
animationSwitch();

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
// the team's contract leaves out a nil bidder (their tricks don't count toward it)
const teamBid = (t) => bids.reduce((a, b, s) => a + (team(s) === t && b ? b : 0), 0);
const teamTricks = (t) => tricks.reduce((a, b, s) => a + (team(s) === t && bids[s] !== 0 ? b : 0), 0);
const isNil = (s) => bids[s] === 0;
const bidText = (b) => (b === 0 ? 'nil' : String(b));

// the tip under the table: what to do now
const hintEl = document.querySelector('.board-hint');
function setHint(text) { if (hintEl && hintEl.firstChild && hintEl.firstChild.nodeType === 3) hintEl.firstChild.nodeValue = text + ' Your record: '; }
// your bid can't take the team past 13 tricks
const maxBid = () => 13 - (bids[2] ?? 0);
function draw() {
  setHint(phase === 'bid' ? 'Choose how many tricks you’ll take with − and +, then tap Bid. Go below 1 to bid nil (no tricks at all).' : 'Tap a card to play it. Cards you can’t play are dimmed.');
  table.draw({
    hands, trick, legal: phase === 'play' && turn === 0 && !busy ? new Set(legal(0)) : new Set(),
    active: phase === 'play' && turn === 0 && !busy,
    labels: SEAT_NAMES.map((n, s) => n + (bids[s] != null ? ' · bid ' + bidText(bids[s]) + (phase === 'bid' ? '' : ' · won ' + tricks[s]) : '')),
    turn: phase === 'play' ? turn : -1,
    winning: trick.length ? trickWinner(trick, SPADE) : -1
  });
  // the bid box and the round's scores sit on the table, in the middle
  $('bid-box').hidden = phase !== 'bid' || turn !== 0;
  $('bid-n').textContent = myBid === 0 ? 'Nil' : String(myBid);
  $('bid-n').classList.toggle('nil', myBid === 0);
  $('bid-up').disabled = myBid >= maxBid();
  $('bid-down').disabled = myBid <= 0;
  $('bid-say').textContent = (bids[2] != null ? 'North bid ' + bidText(bids[2]) + '. ' : '') + 'Suggested: ' + bidText(suggested);
  $('round-sum').hidden = phase !== 'between';
  $('next-round').hidden = phase !== 'between';
  table.hold($('bid-box')); table.hold($('round-sum'));
  paintScores();
  save();
}
// the scoreboard in the panel: every round, then the totals and bags
function paintScores() {
  $('score-body').innerHTML = history.map((r, i) => {
    const a = Array.isArray(r) ? r : r.add;
    return '<tr><td>' + (i + 1) + '</td>' + a.map((v) => '<td>' + (v > 0 ? '+' : '') + v + '</td>').join('') + '</tr>';
  }).join('');
  $('score-foot').innerHTML = '<td>Total</td><td>' + totals[0] + '</td><td>' + totals[1] + '</td>';
  $('score-bags').innerHTML = '<td>Bags</td><td>' + bags[0] + '</td><td>' + bags[1] + '</td>';
  $('b0').textContent = phase === 'bid' && bids[0] == null ? '–' : teamTricks(0) + ' of ' + teamBid(0) + (isNil(0) || isNil(2) ? ' + nil' : '');
  $('b1').textContent = phase === 'bid' && (bids[1] == null || bids[3] == null) ? '–' : teamTricks(1) + ' of ' + teamBid(1) + (isNil(1) || isNil(3) ? ' + nil' : '');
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
  suggested = aiBid(0);
  loop++; clearTimeout(bidTimer);
  $('result').hidden = true;
  setStatus('Your game is where you left it', 'neutral');
  if (phase === 'between') { paintRound(history[history.length - 1]); draw(); return true; }
  if (phase === 'bid') { draw(); nextBid(); return true; }
  if (phase === 'starting') phase = 'play';
  draw();
  if (phase === 'play') { if (trick.length === 4) endTrick(); else nextPlay(); }
  return true;
}

// ---------- Bidding ----------
// Likely tricks: high cards in side suits, and spades.
function estimate(h) {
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
  return t;
}
// A hand fit for nil: nothing likely to win a trick (no aces, no high spades, few spades, low cards).
function nilHand(h) {
  const sp = h.filter((c) => suit(c) === SPADE).map(rankHi);
  if (sp.length > 3 || sp.some((r) => r >= 11)) return false;
  if (h.some((c) => rankHi(c) === 14)) return false;
  return h.filter((c) => rankHi(c) >= 12).length <= 1 && estimate(h) < 1.3;
}
// The bid for a seat. North takes its partner's bid into account: it covers a nil with an extra trick, and
// keeps the team's total to 13. Easy never bids nil and bids roughly.
function aiBid(seat, lvl = seat === 0 ? 'hard' : getLevel()) {
  const h = hands[seat], p = bids[partner(seat)];
  let est = estimate(h);
  if (lvl === 'easy') return Math.max(1, Math.min(13, Math.round(est + (Math.random() < 0.5 ? -1 : 1) * Math.round(Math.random()))));
  if (p !== 0 && nilHand(h)) return 0;
  if (p === 0) est += 0.6;   // the partner bid nil: plan to win the tricks they must avoid
  let b = Math.max(1, Math.round(est));
  if (p != null) b = Math.min(b, 13 - p);
  return Math.max(1, Math.min(13, b));
}

function newRound() {
  loop++; clearTimeout(bidTimer);
  const d = deck();
  hands = [0, 1, 2, 3].map((s) => sortHand(d.slice(s * 13, s * 13 + 13)));
  bids = [null, null, null, null]; tricks = [0, 0, 0, 0]; trick = []; broken = false; seen = new Set();
  phase = 'bid';
  turn = (dealer + 1) % 4;
  myBid = suggested = aiBid(0);
  draw();
  nextBid();
}
async function nextBid() {
  if (bids.every((b) => b != null)) {
    phase = 'starting';
    turn = (dealer + 1) % 4;
    setStatus('Your team bid ' + teamWords(0) + '. They bid ' + teamWords(1), 'neutral');
    draw();
    if (!(await pause(800))) return;
    phase = 'play';
    return nextPlay();
  }
  if (bids[turn] != null) { turn = (turn + 1) % 4; return nextBid(); }
  if (turn === 0) {
    myBid = suggested = Math.min(aiBid(0), maxBid());
    setStatus('How many tricks will you take?' + (bids[2] != null ? ' North bid ' + bidText(bids[2]) : ''), ''); draw(); return;
  }
  busy = true; draw();
  if (!(await pause(500))) return;
  busy = false;
  bids[turn] = aiBid(turn);
  setStatus(SEAT_NAMES[turn] + (bids[turn] === 0 ? ' bids nil' : ' bids ' + bids[turn]), team(turn) ? 'cpu' : '');
  turn = (turn + 1) % 4;
  draw();
  bidTimer = setTimeout(nextBid, 400);
}
const teamWords = (t) => { const nil = [t, t + 2].filter(isNil).map((s) => (s === 0 ? 'you' : SEAT_NAMES[s]) + ' nil'); return teamBid(t) + (nil.length ? ' (' + nil.join(', ') + ')' : ''); };

// ---------- Play ----------
async function nextPlay() {
  if (over) return;
  if (turn === 0) { setStatus(lastWin + (trick.length ? 'Your turn: follow suit if you can' : 'Your lead'), ''); lastWin = ''; draw(); return; }
  busy = true; draw();
  if (!(await pause(550))) return;
  busy = false;
  playCard(turn, aiPlay(turn));
}

const lo = (a) => a.slice().sort((x, y) => (suit(x) === SPADE) - (suit(y) === SPADE) || rankHi(x) - rankHi(y));
const hiFirst = (a) => a.slice().sort((x, y) => rankHi(y) - rankHi(x));
// The computer (and the hints, which use Hard). Nil changes everything: a nil bidder ducks every trick,
// its partner tries to win the tricks it would otherwise take, and the other side tries to make it take one.
function aiPlay(seat, lvl = getLevel()) {
  const opts = legal(seat);
  // Easy slips like a beginner about a third of the time: it plays its highest card (overtakes its partner,
  // spends a high card too early), never a random one
  if (lvl === 'easy' && Math.random() < 0.3) return hiFirst(opts)[0];
  const t = team(seat);
  const needMore = teamTricks(t) < teamBid(t);
  const beats = (c) => trickWinner(trick.concat([{ seat, card: c }]), SPADE) === seat;
  const nilAlive = (s) => isNil(s) && tricks[s] === 0;
  const oppNil = [1, 3].map((k) => (seat + k) % 4).find((s) => team(s) !== t && nilAlive(s));

  // I bid nil: never win. Follow with the highest card that still loses; lead low; when void, shed danger.
  if (nilAlive(seat)) {
    if (!trick.length) return lo(opts.filter((c) => suit(c) !== SPADE).length ? opts.filter((c) => suit(c) !== SPADE) : opts)[0];
    const losers = opts.filter((c) => !beats(c));
    if (losers.length) return hiFirst(losers)[0];
    return lo(opts)[0];
  }
  if (!trick.length) {
    // partner bid nil: lead high so they can play under it
    if (nilAlive(partner(seat))) { const top = hiFirst(opts.filter((c) => suit(c) !== SPADE)); if (top.length) return top[0]; }
    // an opponent bid nil (Medium and Hard): lead low, hoping they must win it
    if (oppNil != null && lvl !== 'easy') return lo(opts)[0];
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
  const winners = opts.filter(beats);
  // cover a nil partner: take the trick from them if they are winning it, or still to play
  if (nilAlive(partner(seat))) {
    const pPlayed = trick.some((p) => p.seat === partner(seat));
    if ((winner === partner(seat) || !pPlayed) && winners.length) return hiFirst(winners)[0];
  }
  // an opponent's nil is winning this trick: let it win (play under)
  if (oppNil != null && winner === oppNil && lvl !== 'easy') { const under = opts.filter((c) => !beats(c)); if (under.length) return hiFirst(under)[0]; }
  const partnerWinning = team(winner) === t;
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
  lastWin = (w === 0 ? 'You won' : SEAT_NAMES[w] + ' won') + ' the trick' + (isNil(w) && tricks[w] === 1 ? ' and broke the nil bid' : '') + '. ';
  table.say(lastWin);
  trick = []; turn = w; busy = false;
  draw();
  if (!hands[0].length) return endRound();
  nextPlay();
}

// ---------- The end of a round: the scores on the table, line by line ----------
const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
function paintRound(r) {
  if (!r || Array.isArray(r)) { $('round-lines').innerHTML = ''; return; }
  $('round-lines').innerHTML = [0, 1].map((t) => {
    const d = r.teams[t], rows = [];
    if (d.bid) rows.push(['Bid ' + d.bid + ', won ' + d.won, d.made ? (d.won > d.bid ? '10 × ' + d.bid + ' + ' + (d.won - d.bid) : '10 × ' + d.bid) : 'missed: −10 × ' + d.bid, signed(d.contract)]);
    d.nils.forEach((n) => rows.push([SEAT_NAMES[n.seat] + ' nil', n.took ? 'took ' + n.took + (n.took === 1 ? ' trick' : ' tricks') : 'no tricks', signed(n.pts)]));
    if (d.nilBags) rows.push(['Nil tricks as bags', d.nilBags + ' × 1', signed(d.nilBags)]);
    if (d.penalty) rows.push(['10 bags', 'penalty', signed(d.penalty)]);
    return '<tbody><tr class="rs-team"><th colspan="2">' + TEAM_NAMES[t] + '</th><th>' + signed(d.add) + '</th></tr>' +
      rows.map((x) => '<tr><td>' + x[0] + '</td><td>' + x[1] + '</td><td>' + x[2] + '</td></tr>').join('') +
      '<tr class="rs-total"><td>Total ' + totals[t] + '</td><td colspan="2">bags ' + bags[t] + ' of 10</td></tr></tbody>';
  }).join('');
}
function endRound() {
  const teams = scoreRound(bids, tricks, bags);
  bags = teams.map((d) => d.bags);
  const add = teams.map((d) => d.add);
  totals = totals.map((v, t) => v + add[t]);
  const r = { add, bids: bids.slice(), tricks: tricks.slice(), teams };
  history.push(r);
  const d = teams[0];
  const bits = [];
  if (d.bid) bits.push((d.made ? 'made' : 'missed') + ' its bid');
  d.nils.forEach((n) => bits.push((n.seat === 0 ? 'your' : 'North’s') + ' nil ' + (n.took ? 'failed' : 'worked')));
  // both partners bid nil: there is no team bid to speak of, so the line starts with yours
  setStatus((d.bid ? 'Your team ' + bits.join(' and ') : bits.join(' and ').replace(/^y/, 'Y')) + ': ' + signed(add[0]) + '. Them: ' + signed(add[1]) + (d.penalty ? '. You hit 10 bags: −100' : ''), add[0] >= 0 ? '' : 'cpu');
  play(add[0] >= add[1] ? 'found' : 'lose');
  dealer = (dealer + 1) % 4;
  paintRound(r);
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
  showResult(won ? 'win' : 'lose', won ? 'Your team won!' : 'West and East won', 'You and North ' + totals[0] + ', West and East ' + totals[1] + ' after ' + history.length + (history.length === 1 ? ' round.' : ' rounds.'));
  play(won ? 'win' : 'lose', 0.1);
  track('game_end', { game: 'spades', result: won ? 'win' : 'lose' });
}

function newGame() {
  totals = [0, 0]; bags = [0, 0]; dealer = 3; over = false; busy = false; history = []; acted = false;
  hint.reset();
  $('result').hidden = true;
  track('game_start', { game: 'spades' });
  newRound();
}

$('area').addEventListener('click', (e) => {
  if (e.target.closest('.table-act')) return;
  const c = table.idFrom(e);
  if (c == null || !hands[0].includes(c) || phase !== 'play' || turn !== 0 || busy || over) return;
  if (!legal(0).includes(c)) { shake(table.els().get(c), play); setStatus(trick.length ? 'You must follow suit' : 'Spades aren’t broken yet', 'neutral'); return; }
  playCard(0, c);
});
$('area').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.pc')) { e.preventDefault(); e.target.click(); } });
$('bid-down').addEventListener('click', () => { myBid = Math.max(0, myBid - 1); draw(); });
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
// Hint: the card the Hard computer would play for you, or the bid it would make
const hint = hintButton({
  after: $('new-game'),
  shown: () => true,
  find: () => {
    if (!hands || over || busy || turn !== 0) return null;
    if (phase === 'bid') { const b = Math.min(aiBid(0), maxBid()); return 'Hint: bid ' + bidText(b) + (b === 0 ? ': this hand has almost nothing that can win a trick' : '. Count aces, guarded kings, high spades and short side suits'); }
    if (phase !== 'play') return null;
    return [table.els().get(aiPlay(0, 'hard'))];
  }
});
window.addEventListener('pagehide', save);
let raf = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { table.measure(); draw(); }); });
if (!resume()) newGame();
// leaving a game you've played in counts as a loss, so the record can't be kept clean by starting again
gameInProgress(() => acted && !over, { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); acted = false; } });
void rank;
