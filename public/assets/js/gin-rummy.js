// Gin Rummy: draw, discard, and form melds (sets and runs). Knock when your deadwood is 10 or less,
// or go gin with none. You against the computer; first to 100 points wins.
import { setStatus, levelSwitch, record, showResult, confirmNewGame, gameInProgress, hintButton, animationSwitch } from './game-ui.js';
import { store } from './site.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { Table, slotEl, placeSlot, deck, suit, rank, short, roomBelow, fitWidth } from './cards.js';
import * as G from './gin-engine.js';
import { pace } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const GOAL = 100;
const SAVE = 'bgs-gin-game';
// a game to 100 always has a winner, so the record has no draws
const score = record('gin', { draws: false });
// a new level starts a new game (after asking, if one is under way), so a game is played at one level
const getLevel = levelSwitch('gin', () => newGame());
const area = $('area');
const T = new Table(area);
const stockSlot = slotEl(area, 'click stock', '', 'Draw from the deck');
const discSlot = slotEl(area, '');
const labels = [0, 1].map(() => { const d = document.createElement('p'); d.className = 'table-note seat'; area.appendChild(d); return d; });

let hands, stock, discard, turn, phase, sel, took, totals, over, busy, reveal, L = {};
let starter = 0;
let fresh = null;    // the card you just drew, marked until you discard
let endInfo = null;  // after a showdown: { dead: [your deadwood, computer's], laid: cards the defender laid off }
let cpuNote = '';    // what the computer just did, kept in view until you act
let lastHand = '';   // the summary of the hand that ended the game
let hands_log = [];  // one line per hand for the scoreboard: [your points, computer's points, what happened]
let acted = false;   // the player has drawn or discarded: leaving now counts as a loss
// Only one chain of computer moves may run: a new game bumps `loop`, and a pause left over from before stops.
let loop = 0;
// the computer's pauses follow the Animation speed switch (Fast halves them)
const pause = async (ms) => { const id = loop; await pace(ms); return id === loop; };
animationSwitch();
// phase: 'draw' (pick a card up), 'discard' (throw one), 'end'

function measure() {
  const W = area.clientWidth;
  L.W = W;
  const tall = (c) => Math.round(Math.round(c * 1.4) * 2.5 + Math.round(c * 0.6) * 1.4 + 60);
  L.cw = fitWidth(Math.floor(Math.min(92, Math.max(42, W / 8))), 38, roomBelow(area), tall);
  L.ch = Math.round(L.cw * 1.4);
  L.small = Math.round(L.cw * 0.6);
  L.H = Math.round(L.ch * 2.5 + L.small * 1.4 + 60);
  T.size(L.cw);
}
// your hand shown with melds first, then deadwood
function arranged(h) {
  const b = G.best(h);
  const order = b.melds.flat().concat(b.dead.sort((a, c) => rank(a) - rank(c) || suit(a) - suit(c)));
  const inMeld = new Set(b.melds.flat());
  // where each group starts, so melds can be drawn as separate groups with deadwood set apart
  const starts = new Set(); let n = 0;
  b.melds.forEach((m) => { starts.add(n); n += m.length; });
  starts.add(n);
  return { order, inMeld, dead: b.score, starts };
}
function render() {
  T.hideAll();
  area.style.height = L.H + 'px';
  const { W, cw, ch } = L;
  const sized = (c, w) => { const el = T.els.get(c); el.style.width = w + 'px'; el.style.height = Math.round(w * 1.4) + 'px'; el.style.setProperty('--cw', w + 'px'); };
  // computer hand at the top
  const opp = reveal ? arranged(hands[1]).order : hands[1];
  const ow = L.small;
  const oOff = Math.min(reveal ? Math.round(ow * 0.62) : 12, Math.floor((W - ow) / Math.max(1, opp.length)));
  opp.forEach((c, k) => { sized(c, ow); T.place(c, Math.round(W / 2 - (ow + oOff * (opp.length - 1)) / 2 + k * oOff), 4, { up: reveal, z: 3 + k }); });
  const ar1 = arranged(hands[1]);
  labels[1].textContent = 'Computer' + (endInfo ? ' · deadwood ' + endInfo.dead[1] + (endInfo.laid.length ? ' after laying off ' + endInfo.laid.map(short).join(' ') : '') : reveal ? ' · deadwood ' + ar1.dead : ' · ' + hands[1].length + ' cards');
  labels[1].style.width = endInfo && endInfo.laid.length ? '260px' : '160px';
  labels[1].style.left = Math.round(W / 2 - parseInt(labels[1].style.width, 10) / 2) + 'px'; labels[1].style.top = (Math.round(ow * 1.4) + 8) + 'px';
  labels[1].classList.toggle('now', turn === 1 && phase !== 'end');
  // stock and discard
  const my = Math.round(L.small * 1.4 + 40);
  const px = Math.round(W / 2 - cw - 12), dx = Math.round(W / 2 + 12);
  placeSlot(stockSlot, px, my, cw, ch); placeSlot(discSlot, dx, my, cw, ch);
  const canDraw = turn === 0 && phase === 'draw' && !busy;
  stockSlot.classList.toggle('drop', canDraw);
  stock.slice(-3).forEach((c, k) => { sized(c, cw); T.place(c, px + k * 2, my - k * 2, { up: false, z: 2 + k }); });
  discard.slice(-2).forEach((c, k) => { sized(c, cw); T.place(c, dx, my, { up: true, z: 5 + k, lit: canDraw && k === Math.min(1, discard.length - 1), tab: canDraw && k === Math.min(1, discard.length - 1) }); });
  // your hand
  const ar = arranged(hands[0]);
  const h = ar.order;
  const groups = [...ar.starts].filter((k) => k > 0 && k < h.length).length;
  const gapX = Math.round(cw * 0.22);   // the space between one meld and the next, and before the deadwood
  const step = h.length > 1 ? Math.min(Math.round(cw * 0.66), Math.floor((W - cw - groups * gapX) / (h.length - 1))) : 0;
  const x0 = Math.round((W - (cw + step * (h.length - 1) + groups * gapX)) / 2);
  let shift = 0;
  const yH = L.H - ch - 4;
  h.forEach((c, k) => { if (k > 0 && ar.starts.has(k)) shift += gapX; sized(c, cw); T.place(c, x0 + k * step + shift, yH - (sel === c ? Math.round(ch * 0.2) : 0) - (ar.inMeld.has(c) ? 0 : 0), { up: true, z: 20 + k, tab: turn === 0 && phase === 'discard' && !busy, sel: sel === c, lit: c === fresh && phase === 'discard' }); T.els.get(c).classList.toggle('meld', ar.inMeld.has(c)); });
  labels[0].textContent = 'You · deadwood ' + ar.dead;
  labels[0].style.left = Math.round(W / 2 - 80) + 'px'; labels[0].style.top = (yH - 24) + 'px'; labels[0].style.width = '160px';
  labels[0].classList.toggle('now', turn === 0 && phase !== 'end');
  // Discard and Knock / Gin sit beside the discard pile once you've picked a card; Knock only when it's allowed
  const after = sel != null ? G.best(hands[0].filter((c) => c !== sel)).score : 99;
  const acts = $('gin-acts');
  acts.hidden = !(turn === 0 && phase === 'discard' && sel != null && !busy);
  acts.style.left = (dx + cw + 12) + 'px'; acts.style.top = (my + Math.round(ch / 2)) + 'px';
  $('discard-btn').hidden = acts.hidden; $('discard-btn').disabled = sel == null || busy;
  $('knock-btn').hidden = acts.hidden || after > 10;
  $('knock-btn').disabled = sel == null || after > 10 || busy;
  $('knock-btn').textContent = sel != null && after === 0 ? 'Gin!' : 'Knock';
  discSlot.classList.toggle('drop', !acts.hidden);
  // the hand's result and Next hand, in the middle of the table
  const end = $('hand-end');
  end.hidden = phase !== 'end' || over;
  end.style.left = Math.round(W / 2) + 'px'; end.style.top = (my + Math.round(ch / 2)) + 'px';
  paintLog();
  $('score-you').textContent = String(totals[0]);
  $('score-cpu').textContent = String(totals[1]);
  $('row-you').classList.toggle('turn-you', turn === 0 && phase !== 'end');
  $('row-cpu').classList.toggle('turn-cpu', turn === 1 && phase !== 'end');
  $('next-hand').hidden = phase !== 'end' || over;
  save();
}
function paintLog() {
  $('hand-body').innerHTML = hands_log.map((r, i) => '<tr><td>' + (i + 1) + '</td><td>' + (r[0] ? '+' + r[0] : '–') + '</td><td>' + (r[1] ? '+' + r[1] : '–') + '</td><td class="hl-what">' + r[2] + '</td></tr>').join('');
  $('hand-foot').innerHTML = '<td>Total</td><td>' + totals[0] + '</td><td>' + totals[1] + '</td><td></td>';
}

// ---------- Saved game: kept after every change, so a reload or a closed tab carries on where it was ----------
function save() {
  if (over || !hands) return store.set(SAVE, null);
  store.set(SAVE, { v: 1, hands, stock, discard, turn, phase, took, totals, reveal, starter, acted, fresh, endInfo, lastHand, log: hands_log, note: $('hand-note').textContent });
}
function resume() {
  const g = store.get(SAVE, null);
  const ok = g && g.v === 1 && Array.isArray(g.hands) && g.hands.length === 2 && Array.isArray(g.stock) && Array.isArray(g.discard)
    && Array.isArray(g.totals) && ['draw', 'discard', 'end'].includes(g.phase);
  if (!ok) return false;
  ({ hands, stock, discard, turn, phase, took, totals, reveal } = g);
  hands_log = Array.isArray(g.log) ? g.log : [];
  starter = g.starter | 0; acted = !!g.acted; fresh = g.fresh ?? null; endInfo = g.endInfo || null; lastHand = g.lastHand || ''; cpuNote = ''; sel = null; over = false; busy = false;
  loop++;
  $('result').hidden = true;
  $('hand-note').textContent = g.note || '';
  render();
  setStatus('Your game is where you left it', 'neutral');
  if (turn === 1 && phase === 'draw') cpuTurn();
  else if (turn === 1 && phase === 'discard') cpuDiscard();
  return true;
}

function deal() {
  const d = deck();
  hands = [d.slice(0, 10), d.slice(10, 20)];
  discard = [d[20]];
  stock = d.slice(21);
  turn = starter;
  phase = 'draw'; sel = null; took = null; reveal = false; busy = false; fresh = null; endInfo = null; cpuNote = '';
  T.hideAll();
  render();
  if (turn === 1) cpuTurn(); else setStatus('Your turn: draw, or take the discard', '');
}

function draw(from) {
  if (turn === 0) acted = true;
  if (from === 'stock') { if (stock.length <= 2) return endDraw(); const c = stock.pop(); hands[turn].push(c); took = null; if (turn === 0) fresh = c; play('flip'); }
  else { const c = discard.pop(); hands[turn].push(c); took = c; if (turn === 0) fresh = c; play('card'); }
  phase = 'discard';
}
function doDiscard(c, knock) {
  if (turn === 0) { fresh = null; cpuNote = ''; }
  hands[turn] = hands[turn].filter((x) => x !== c);
  discard.push(c);
  sel = null;
  play('card');
  if (knock) return showdown(turn);
  if (stock.length <= 2) return endDraw();
  turn = 1 - turn; phase = 'draw';
  render();
  if (turn === 1) cpuTurn(); else setStatus(cpuNote + 'Your turn: draw, or take the ' + short(discard[discard.length - 1]), '');
}

async function cpuTurn() {
  busy = true; render();
  if (!(await pause(700))) return;
  const lvl = getLevel();
  const h = hands[1], top = discard[discard.length - 1];
  const now = G.best(h).score;
  const withTop = G.bestDiscard(h.concat([top]), top);
  // Easy takes your discard only when it obviously helps (completes a meld); Medium and Hard weigh it
  const takeTop = withTop.score < now - (lvl === 'hard' ? 0 : lvl === 'medium' ? 2 : 6);
  draw(takeTop ? 'discard' : 'stock');
  if (phase !== 'discard') return; // the hand ended in a draw
  cpuNote = 'The computer ' + (takeTop ? 'took your ' + short(top) : 'drew from the deck');
  setStatus(cpuNote, 'cpu');
  render();
  cpuDiscard();
}
async function cpuDiscard() {
  busy = true;
  if (!(await pause(700))) return;
  const lvl = getLevel();
  const pick = lvl === 'easy' ? G.simpleDiscard(hands[1], took) : G.bestDiscard(hands[1], took);
  const after = G.best(hands[1].filter((c) => c !== pick.card)).score;
  const knock = after === 0 || (after <= 10 && (lvl !== 'hard' || after <= 6 || stock.length < 14));
  busy = false;
  cpuNote += ' and threw the ' + short(pick.card) + '. ';
  doDiscard(pick.card, knock);
}

function endDraw() {
  phase = 'end'; reveal = true;
  render();
  setStatus('The deck ran low. This hand is a draw', 'neutral');
  hands_log.push([0, 0, 'Draw']);
  showRound('No score this hand', 'Only two cards were left in the deck, so the same player starts again.', 'draw');
}

function showdown(k) {
  phase = 'end'; reveal = true;
  const d = 1 - k;
  const kb = G.best(hands[k]), db = G.best(hands[d]);
  let dDead = db.score, text, pts = 0, winner;
  const gin = kb.score === 0;
  let laid = [];
  if (!gin) { const left = G.layOff(kb.melds, db.dead); laid = db.dead.filter((c) => !left.includes(c)); dDead = left.reduce((a, c) => a + G.value(c), 0); }
  endInfo = { dead: k === 0 ? [kb.score, dDead] : [dDead, kb.score], laid: k === 0 ? laid : [] };
  if (gin) { winner = k; pts = 25 + dDead; text = (k === 0 ? 'Gin! You score ' : 'Gin for the computer: ') + pts; }
  else if (kb.score < dDead) { winner = k; pts = dDead - kb.score; text = (k === 0 ? 'You knocked and score ' : 'The computer knocked and scores ') + pts; }
  else { winner = d; pts = kb.score - dDead + 25; text = 'Undercut! ' + (d === 0 ? 'You score ' : 'The computer scores ') + pts; }
  totals[winner] += pts;
  hands_log.push([winner === 0 ? pts : 0, winner === 1 ? pts : 0, (gin ? 'Gin' : kb.score < dDead ? 'Knock' : 'Undercut') + ' · ' + (winner === 0 ? 'you' : 'computer')]);
  starter = 1 - winner;   // the loser of the hand plays first in the next
  play(winner === 0 ? 'found' : 'lose');
  render();
  setStatus(text, winner === 0 ? '' : 'cpu');
  const laidText = laid.length ? ' (' + (k === 0 ? 'the computer' : 'you') + ' laid off ' + laid.map(short).join(' ') + ')' : '';
  lastHand = text + '. Deadwood: you ' + (k === 0 ? kb.score : dDead) + ', computer ' + (k === 1 ? kb.score : dDead) + laidText + '.';
  if (totals[0] >= GOAL || totals[1] >= GOAL) return finish();
  showRound(text, 'Deadwood: you ' + (k === 0 ? kb.score : dDead) + ', computer ' + (k === 1 ? kb.score : dDead) + laidText + '.', winner === 0 ? 'win' : 'lose');
}
function showRound(text, sub) { $('hand-title').textContent = text; $('hand-note').textContent = sub + (starter === 0 ? ' You start the next hand.' : ' The computer starts the next hand.'); render(); }

function finish() {
  over = true;
  store.set(SAVE, null);
  const won = totals[0] > totals[1];
  score.add(won ? 'win' : 'lose');
  render();
  showResult(won ? 'win' : 'lose', won ? 'You won!' : 'The computer won', 'Last hand: ' + lastHand + ' Final score: you ' + totals[0] + ', computer ' + totals[1] + '.');
  play(won ? 'win' : 'lose', 0.1);
  track('game_end', { game: 'gin-rummy', result: won ? 'win' : 'lose' });
}

function newGame() {
  loop++;
  totals = [0, 0]; over = false; starter = 0; acted = false; busy = false; hands_log = [];
  $('result').hidden = true;
  hint.reset();
  track('game_start', { game: 'gin-rummy' });
  deal();
}

area.addEventListener('click', (e) => {
  if (e.target.closest('#gin-acts, #hand-end')) return;
  if (turn !== 0 || busy || over || phase === 'end') return;
  const c = T.idFrom(e);
  if (phase === 'draw') {
    if (e.target.closest('.stock') || (c != null && stock.includes(c))) { draw('stock'); if (phase === 'discard') { setStatus('Tap a card to discard (tap it again, or tap the discard pile, to throw it)', ''); render(); } return; }
    if (c != null && c === discard[discard.length - 1]) { draw('discard'); setStatus('You took the ' + short(c) + '. Now discard another card', ''); return render(); }
    return;
  }
  // with a card picked, tapping the discard pile throws it
  if (sel != null && (e.target === discSlot || (c != null && discard.includes(c)))) { doDiscard(sel, false); return; }
  if (c == null || !hands[0].includes(c)) return;
  if (c === took) { shake(T.els.get(c), play); setStatus('You can’t throw back the card you took', 'neutral'); return; }
  // tapping the picked card again throws it
  if (sel === c) { doDiscard(c, false); return; }
  sel = c;
  play('select');
  const after = G.best(hands[0].filter((x) => x !== sel)).score;
  setStatus('Discard the ' + short(sel) + '? Deadwood after: ' + after + (after === 0 ? '. You can go gin' : after <= 10 ? '. You can knock' : ' (knock needs 10 or less)') + '. Tap it again to throw it', '');
  render();
});
area.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.pc')) { e.preventDefault(); e.target.click(); } });
$('discard-btn').addEventListener('click', () => { if (sel != null && turn === 0 && phase === 'discard') doDiscard(sel, false); });
$('knock-btn').addEventListener('click', () => { if (sel != null && turn === 0 && phase === 'discard' && G.best(hands[0].filter((x) => x !== sel)).score <= 10) doDiscard(sel, true); });
$('next-hand').addEventListener('click', () => { if (phase === 'end' && !over) deal(); });
area.append($('gin-acts'), $('hand-end'));
// Hint: whether to take the discard, or which card to throw (and whether you can knock)
const hint = hintButton({
  after: $('new-game'),
  shown: () => true,
  find: () => {
    if (!hands || over || busy || turn !== 0 || phase === 'end') return null;
    if (phase === 'draw') {
      const top = discard[discard.length - 1];
      const take = G.bestDiscard(hands[0].concat([top]), top).score < G.best(hands[0]).score;
      return take ? [T.els.get(top)] : [stockSlot];
    }
    const pick = G.bestDiscard(hands[0], took);
    const after = G.best(hands[0].filter((x) => x !== pick.card)).score;
    if (after <= 10) setTimeout(() => setStatus('Hint: throw the ' + short(pick.card) + (after === 0 ? ' and go gin' : ' and you can knock with ' + after), 'neutral'), 0);
    return [T.els.get(pick.card)];
  }
});
// works at any time: newGame() stops a computer turn still under way
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
window.addEventListener('pagehide', save);
$('again').addEventListener('click', newGame);
let raf = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { measure(); render(); }); });
measure();
if (!resume()) newGame();
// leaving a game you've played in counts as a loss, so the record can't be kept clean by starting again
gameInProgress(() => acted && !over, { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); acted = false; } });
