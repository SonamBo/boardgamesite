// Crazy Eights: match the top card by suit or number. Eights are wild. First to empty their hand wins.
import { store } from './site.js';
import { setStatus, levelSwitch, record, showResult, confirmNewGame, gameInProgress, hintButton, animationSwitch } from './game-ui.js';
import { mediumPick, sensiblePick, hardPick, bestSuit } from './eights-ai.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { Table, slotEl, placeSlot, deck, suit, rank, shuffle, short, name as cardName, SUIT_NAMES, suitIcon, roomBelow, fitWidth } from './cards.js';
import { sortHand } from './tricks.js';
import { pace } from './dice-ui.js';
import { online, roomInLink } from './online.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-eights-game';
// someone always goes out first, so the record has no draws
const score = record('eights', { draws: false });
// a new level starts a new game (after asking, if one is under way), so a game is played at one level
const getLevel = levelSwitch('eights', () => { if (!onlineOn) newGame(); });
const N_KEY = 'bgs-eights-n';
const START_KEY = 'bgs-eights-start';   // who starts a game: 'you', 'cpu' or 'random'
let starter = ['you', 'cpu', 'random'].includes(store.get(START_KEY, 'random')) ? store.get(START_KEY, 'random') : 'random';
const NAMES = ['You', 'Rosa', 'Otto', 'Mei'];
const area = $('area');
const T = new Table(area);
const drawSlot = slotEl(area, 'click stock', '', 'Draw a card');
let n = [2, 3, 4].includes(store.get(N_KEY, 2)) ? store.get(N_KEY, 2) : 2;
let hands, pile, discard, current, turn, over, busy, drewThisTurn, choosing, L = {};
let drawn = null;    // the card you just drew, when it can be played: Play it or Keep it
let acted = false;   // the player has played or drawn: leaving now counts as a loss
let cpuLog = [];     // what the computer players did since your last turn, shown with your turn
// per player: suits they couldn't follow (they had to draw), with how many cards they've drawn since;
// Hard deals its guesses at their hand around these
let noSuit = [];
// online, your cards only light up once your friend has joined and it's your move
const canAct = () => turn === ME() && (!onlineOn || (ol && ol.myTurn()));
const sayEl = document.createElement('p');
sayEl.className = 'sr-only'; sayEl.setAttribute('aria-live', 'polite');
area.after(sayEl);
const say = (t) => { sayEl.textContent = t; };
// Easy shows which of your cards can be played (and lights the pile when none can); Medium and Hard leave
// that to you. The Hint button works on every level, and the result says how many hints you used.
const guided = () => onlineOn || getLevel() === 'easy';
const yourTurn = () => (!guided() ? 'Your turn' : playable(ME()).length ? 'Your turn: match the suit or number' : 'No match: tap the pile to draw');
// Only one chain of computer turns may run: a new game bumps `loop`, and a pause left over from before stops.
let loop = 0;
// the computer's pauses follow the Animation speed switch (Fast halves them)
const pause = async (ms) => { const id = loop; await pace(ms); return id === loop; };
animationSwitch();

// Online with a friend (2 players): both boards deal from the same seeded deck (the room id is the
// seed) and replay the same moves, so only the moves travel: 'd' draw, 'x' pass, 'p<card>[:<suit>]' play.
let onlineOn = roomInLink, ol = null, rand = Math.random, sendQ = Promise.resolve();
const ME = () => (onlineOn && ol ? Math.max(0, ol.mySeat()) : 0);
const name = (s) => (!onlineOn ? NAMES[s] : s === ME() ? 'You' : 'Your friend');
function seeded(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const send = (token, next, done = false) => { if (onlineOn && ol) sendQ = sendQ.then(() => ol.send(token, next, done)); };

const top = () => discard[discard.length - 1];
const fits = (c) => rank(c) === 8 || suit(c) === current || rank(c) === rank(top());
const playable = (s) => hands[s].filter(fits);

function measure() {
  const W = area.clientWidth;
  L.W = W;
  const tall = (c) => Math.round(Math.round(c * 1.4) * 2.4 + Math.round(c * 0.6) * 1.4 + 70);
  L.cw = fitWidth(Math.floor(Math.min(96, Math.max(46, W / 7.2))), 40, roomBelow(area), tall);
  L.ch = Math.round(L.cw * 1.4);
  L.small = Math.round(L.cw * 0.6);
  L.H = Math.round(L.ch * 2.4 + L.small * 1.4 + 70);
  T.size(L.cw);
}
function render() {
  T.hideAll();
  area.style.height = L.H + 'px';
  const { W, cw, ch } = L;
  // opponents across the top
  const seats = hands.length - 1;
  for (let v = 1; v <= seats; v++) {
    const s = (ME() + v) % hands.length;
    const h = hands[s];
    const cx = W * v / (seats + 1);
    const off = Math.min(10, Math.floor((W / (seats + 1) - L.small) / Math.max(1, h.length)));
    h.forEach((c, k) => {
      T.place(c, Math.round(cx - (L.small + off * (h.length - 1)) / 2 + k * off), 4, { up: over, z: 3 + k });
      const el = T.els.get(c); el.style.width = L.small + 'px'; el.style.height = Math.round(L.small * 1.4) + 'px'; el.style.setProperty('--cw', L.small + 'px');
    });
    const lab = labels[v];
    lab.textContent = name(s) + ' · ' + h.length + (h.length === 1 ? ' card' : ' cards');
    lab.style.left = Math.round(cx - 70) + 'px'; lab.style.top = (Math.round(L.small * 1.4) + 10) + 'px'; lab.style.width = '140px';
    lab.classList.toggle('now', turn === s && !over);
    lab.hidden = false;
  }
  labels.forEach((l, v) => { if (v > seats) l.hidden = true; });
  // draw pile and discard in the middle
  const my = Math.round(L.small * 1.4 + 44);
  const px = Math.round(W / 2 - cw - 12), dx = Math.round(W / 2 + 12);
  placeSlot(drawSlot, px, my, cw, ch);
  pile.slice(-3).forEach((c, k) => { const el = T.els.get(c); el.style.width = cw + 'px'; el.style.height = ch + 'px'; el.style.removeProperty('--cw'); T.place(c, px + k * 2, my - k * 2, { up: false, z: 2 + k }); });
  discard.slice(-2).forEach((c, k) => { const el = T.els.get(c); el.style.width = cw + 'px'; el.style.height = ch + 'px'; el.style.removeProperty('--cw'); T.place(c, dx, my, { up: true, z: 5 + k }); });
  // after an eight, a badge beside the discards shows the suit to play
  const badge = $('ce-suit');
  badge.hidden = !(rank(top()) === 8 || current !== suit(top()));
  badge.innerHTML = suitIcon(current, 'ce-ic' + (current === 1 || current === 2 ? ' red' : '')) + '<span>' + SUIT_NAMES[current] + '</span>';
  badge.setAttribute('aria-label', 'Suit to play: ' + SUIT_NAMES[current]);
  badge.style.left = (dx + cw + 10) + 'px'; badge.style.top = (my + Math.round(ch / 2) - 22) + 'px';
  // the suit picker sits over the discards; Play it / Keep it beside the draw pile
  const pick = $('suit-pick');
  pick.style.left = Math.round(W / 2) + 'px'; pick.style.top = (my + Math.round(ch / 2)) + 'px';
  const dr = $('ce-drawn');
  dr.style.right = (W - px + 10) + 'px'; dr.style.top = (my + Math.round(ch / 2)) + 'px';
  // your hand
  const mine = hands[ME()];
  const step = mine.length > 1 ? Math.min(Math.round(cw * 0.62), Math.floor((W - cw) / (mine.length - 1))) : 0;
  const x0 = Math.round((W - (cw + step * (mine.length - 1))) / 2);
  const yHand = L.H - ch - 4;
  const myTurn = canAct() && !busy && !over && !choosing;
  mine.forEach((c, k) => {
    const el = T.els.get(c); el.style.width = cw + 'px'; el.style.height = ch + 'px'; el.style.removeProperty('--cw');
    const ok = fits(c) && (drawn == null || c === drawn);
    T.place(c, x0 + k * step, yHand - (c === drawn ? Math.round(ch * 0.18) : 0), { up: true, z: 20 + k, tab: myTurn, dim: myTurn && guided() && !ok, sel: c === drawn });
  });
  labels[0].textContent = 'You · ' + mine.length + (mine.length === 1 ? ' card' : ' cards');
  labels[0].style.left = Math.round(W / 2 - 70) + 'px'; labels[0].style.top = (yHand - 24 - (drawn != null && mine.includes(drawn) ? Math.round(ch * 0.18) : 0)) + 'px'; labels[0].style.width = '140px';
  labels[0].classList.toggle('now', turn === ME() && !over);
  drawSlot.classList.toggle('drop', myTurn && guided() && !drewThisTurn && !playable(ME()).length);
  dr.hidden = !(myTurn && drawn != null);
  pick.hidden = choosing == null;
  save();
}
const labels = [0, 1, 2, 3].map(() => { const d = document.createElement('p'); d.className = 'table-note seat'; area.appendChild(d); return d; });

function refill() {
  if (pile.length) return true;
  if (discard.length <= 1) return false;
  const keep = discard.pop();
  pile = shuffle(discard, rand);
  discard = [keep];
  setStatus('Discards shuffled into a new pile', 'neutral');
  return true;
}
function drawCard(s) {
  // drawing shows they had nothing of this suit (or rank)
  if (noSuit[s]) { for (const [k, v] of noSuit[s]) noSuit[s].set(k, v + 1); if (!playable(s).length) noSuit[s].set(current, 0); }
  if (!refill()) return null;
  const c = pile.pop();
  hands[s] = sortHand(hands[s].concat([c]));
  play('flip');
  return c;
}
function playCard(s, c, newSuit) {
  hands[s] = hands[s].filter((x) => x !== c);
  discard.push(c);
  current = rank(c) === 8 ? newSuit : suit(c);
  play(rank(c) === 8 ? 'king' : 'card');
  if (s !== ME()) {
    const what = name(s) + ' played ' + short(c) + (rank(c) === 8 ? ' and chose ' + SUIT_NAMES[newSuit] : '');
    cpuLog.push(what);
    say(name(s) + ' played the ' + cardName(c) + (rank(c) === 8 ? ' and chose ' + SUIT_NAMES[newSuit] : ''));
  } else cpuLog = [];
  if (!hands[s].length) return finish(s);
  const mine = s === ME();
  if (hands[s].length === 1) setStatus(name(s) + (mine ? ' have' : ' has') + ' one card left!', mine ? '' : 'cpu');
  else if (rank(c) === 8) setStatus(name(s) + (mine ? ' changed' : ' changes') + ' the suit to ' + SUIT_NAMES[newSuit], mine ? '' : 'cpu');
  nextTurn();
}
function nextTurn() {
  turn = (turn + 1) % hands.length;
  drewThisTurn = false; drawn = null;
  render();
  if (onlineOn) { if (turn !== ME()) setStatus('Waiting for your friend', 'cpu'); else setStatus(yourTurn(), ''); return; }
  if (turn !== 0) cpuTurn();
  else {
    // what the others did since your last turn, then what to do
    const log = cpuLog.length ? cpuLog.join(', ') + '. ' : '';
    cpuLog = [];
    setStatus(log + yourTurn(), '');
  }
}

// Easy plays any card that fits. Medium keeps its eights for emergencies and plays toward the suit it holds
// most of. Hard looks ahead: it tries each move against many guesses at the other hands (see eights-ai.js).
const voidsOf = (s) => new Set([...(noSuit[s] || new Map())].filter(([, v]) => v <= 1).map(([k]) => k));
async function cpuTurn() {
  busy = true; render();
  if (!(await pause(900))) return;
  const s = turn, lvl = getLevel();
  let opts = playable(s);
  if (!opts.length) {
    const c = drawCard(s);
    render();
    if (!(await pause(500))) return;
    opts = c != null && fits(c) ? [c] : [];
    if (!opts.length) { busy = false; cpuLog.push(NAMES[s] + ' drew and passed'); say(NAMES[s] + ' drew and passed'); setStatus(NAMES[s] + ' drew and passed', 'cpu'); return nextTurn(); }
  }
  let pick, su;
  if (lvl === 'easy') { pick = opts[Math.floor(Math.random() * opts.length)]; su = bestSuit(hands[s].filter((c) => c !== pick)); }
  else if (lvl === 'medium') [pick, su] = mediumPick(hands[s], opts);
  else {
    const sizes = hands.map((_, k) => hands[(s + k) % hands.length].length);
    [pick, su] = hardPick({ hand: hands[s], opts, discard, sizes, voids: voidsOf((s + 1) % hands.length) });
  }
  busy = false;
  playCard(s, pick, su);
}

function finish(s) {
  over = true;
  render();
  store.set(SAVE, null);
  const won = s === ME();
  if (!onlineOn) score.add(won ? 'win' : 'lose');
  const left = hands[ME()].length;
  showResult(won ? 'win' : 'lose', won ? 'You won!' : name(s) + ' won', won ? 'You played your last card first.' : 'You had ' + left + (left === 1 ? ' card' : ' cards') + ' left.');
  setStatus(won ? 'You won!' : name(s) + ' went out first', won ? '' : 'cpu');
  play(won ? 'win' : 'lose', 0.1);
  track('game_end', { game: 'crazy-eights', result: won ? 'win' : 'lose', players: n });
}

function newGame() {
  const room = new URLSearchParams(location.search).get('room');
  rand = onlineOn && room ? seeded(room) : Math.random;
  const players = onlineOn ? 2 : n;
  const d = deck(rand);
  const per = players === 2 ? 7 : 5;
  hands = Array.from({ length: players }, (_, s) => sortHand(d.slice(s * per, s * per + per)));
  pile = d.slice(players * per);
  // the first upcard can't be an eight
  let i = pile.findIndex((c) => rank(c) !== 8);
  discard = [pile.splice(i, 1)[0]];
  current = suit(discard[0]);
  loop++;
  // who starts: you, the computer (the player on your left) or a random seat; online, Player 1
  turn = onlineOn ? 0 : starter === 'you' ? 0 : starter === 'cpu' ? 1 : Math.floor(Math.random() * players);
  over = false; busy = false; drewThisTurn = false; drawn = null; choosing = null; acted = false; cpuLog = [];
  noSuit = Array.from({ length: players }, () => new Map());
  hint.reset();
  $('result').hidden = true;
  T.hideAll();
  track('game_start', { game: 'crazy-eights', players, online: onlineOn });
  render();
  if (onlineOn) setStatus(canAct() ? yourTurn() : turn === ME() ? 'Waiting for your friend to join' : 'Waiting for your friend', canAct() ? '' : 'cpu');
  else if (turn === 0) setStatus(yourTurn() + (starter === 'random' ? ' (you start)' : ''), '');
  else { setStatus(NAMES[turn] + ' starts', 'cpu'); cpuTurn(); }
}

// ---------- Saved game (not online): kept after every turn, so a reload carries on where it was ----------
function save() {
  if (onlineOn) return;
  if (over || !hands) return store.set(SAVE, null);
  store.set(SAVE, { v: 1, hands, pile, discard, current, turn, drewThisTurn, drawn, acted, noSuit: noSuit.map((x) => [...x]) });
}
function resume() {
  if (onlineOn) return false;
  const g = store.get(SAVE, null);
  const ok = g && g.v === 1 && Array.isArray(g.hands) && [2, 3, 4].includes(g.hands.length) && Array.isArray(g.pile) && Array.isArray(g.discard) && g.discard.length;
  if (!ok) return false;
  ({ hands, pile, discard, current, turn, drewThisTurn } = g);
  acted = !!g.acted; over = false; busy = false; choosing = null; cpuLog = [];
  drawn = Number.isInteger(g.drawn) && hands[0].includes(g.drawn) ? g.drawn : null;
  // older saves kept a plain list of suits
  noSuit = (g.noSuit || []).map((a) => new Map(a.map((x) => (Array.isArray(x) ? x : [x, 0])))); while (noSuit.length < hands.length) noSuit.push(new Map());
  loop++;
  n = hands.length;
  document.querySelectorAll('[data-cn]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.cn) === n)));
  $('result').hidden = true;
  T.hideAll();
  render();
  setStatus('Your game is where you left it', 'neutral');
  if (turn !== 0) cpuTurn();
  return true;
}

area.addEventListener('click', (e) => {
  if (e.target.closest('#suit-pick, #ce-drawn')) return;
  const me = ME();
  if (over || busy || turn !== me) return;
  if (choosing != null) { choosing = null; setStatus(drawn != null ? 'Play it or keep it' : yourTurn(), ''); return render(); }   // tapping away puts the eight back
  if (onlineOn && (!ol || !ol.myTurn())) { if (ol && !ol.myTurn()) setStatus(turn === me ? 'Waiting for your friend to join' : 'Waiting for your friend', 'neutral'); return; }
  if (e.target.closest('.stock') || (T.idFrom(e) != null && pile.includes(T.idFrom(e)))) {
    if (drewThisTurn) return;
    // you may draw even when you could play (a card you keep can be useful later)
    const c = drawCard(me);
    drewThisTurn = true; acted = true;
    if (c == null) { setStatus('No cards left to draw', 'neutral'); send('x', 1 - me); nextTurn(); return; }
    send('d', me);
    if (fits(c)) { drawn = c; setStatus('You drew the ' + cardName(c) + '. Play it or keep it', 'neutral'); say('You drew the ' + cardName(c) + '. Play it or keep it'); return render(); }
    // it can't be played: the turn passes by itself
    setStatus('You drew the ' + cardName(c) + '. It doesn’t fit, so your turn passes', 'neutral');
    say('You drew the ' + cardName(c) + ' and passed');
    busy = true; render();
    pause(1100).then((ok) => { if (!ok) return; busy = false; send('x', 1 - me); nextTurn(); });
    return;
  }
  const c = T.idFrom(e);
  if (c == null || !hands[me].includes(c)) return;
  if (drawn != null && c !== drawn) { shake(T.els.get(c), play); setStatus('After drawing, only the card you drew can be played', 'neutral'); return; }
  playMine(c);
});
function playMine(c) {
  const me = ME();
  if (!fits(c)) { shake(T.els.get(c), play); setStatus('Match suit or number, or play an 8', 'neutral'); return; }
  if (rank(c) === 8) { choosing = c; setStatus('Choose the next suit', ''); return render(); }
  acted = true; drawn = null;
  playCard(me, c);
  send('p' + c, 1 - me, over);
}
area.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.pc')) { e.preventDefault(); e.target.click(); } });
// the suit picker, the suit badge and the Play it / Keep it box live on the table
area.append($('suit-pick'), $('ce-suit'), $('ce-drawn'));
document.querySelectorAll('[data-suit]').forEach((b) => b.addEventListener('click', () => {
  if (choosing == null) return;
  const c = choosing; choosing = null; acted = true; drawn = null;
  const me = ME();
  playCard(me, c, Number(b.dataset.suit));
  send('p' + c + ':' + b.dataset.suit, 1 - me, over);
}));
$('suit-cancel').addEventListener('click', () => { choosing = null; setStatus(drawn != null ? 'Play it or keep it' : yourTurn(), ''); render(); });
$('drawn-play').addEventListener('click', () => { if (drawn != null && !busy && turn === ME()) playMine(drawn); });
$('drawn-keep').addEventListener('click', () => {
  const me = ME();
  if (drawn == null || busy || turn !== me || choosing != null) return;
  drawn = null; acted = true; setStatus('You kept it', 'neutral'); send('x', 1 - me); nextTurn();
});
// Hint: the card a sensible player would play, the pile when nothing fits, or the suit to name
const hint = hintButton({
  after: $('new-game'),
  shown: () => !onlineOn,
  find: () => {
    if (over || busy || turn !== ME() || !hands) return null;
    if (choosing != null) { const su = bestSuit(hands[ME()].filter((x) => x !== choosing)); return 'Hint: choose ' + SUIT_NAMES[su] + ', the suit you hold most of'; }
    if (drawn != null) return [$('drawn-play')];
    const opts = playable(ME());
    if (!opts.length) return [drawSlot];
    return [T.els.get(sensiblePick(hands[ME()], opts)[0])];
  }
});
document.querySelectorAll('[data-start]').forEach((b) => {
  b.setAttribute('aria-pressed', String(b.dataset.start === starter));
  b.addEventListener('click', () => {
    starter = b.dataset.start; store.set(START_KEY, starter);
    document.querySelectorAll('[data-start]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.start === starter)));
    setStatus('From the next game, ' + (starter === 'you' ? 'you start' : starter === 'cpu' ? 'the computer starts' : 'a random player starts'), 'neutral');
  });
});
// a level change redraws the table at once (Easy lights the cards you can play)
document.querySelectorAll('[data-level]').forEach((b) => b.addEventListener('click', () => setTimeout(() => { if (hands) render(); })));
document.querySelectorAll('[data-cn]').forEach((b) => {
  b.setAttribute('aria-pressed', String(Number(b.dataset.cn) === n));
  b.addEventListener('click', async () => {
    if (Number(b.dataset.cn) === n || !(await confirmNewGame())) return;
    n = Number(b.dataset.cn); store.set(N_KEY, n);
    document.querySelectorAll('[data-cn]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.cn) === n)));
    newGame();
  });
});
// works at any time: newGame() stops a computer turn still under way
$('new-game').addEventListener('click', async () => { if (!onlineOn && (await confirmNewGame())) newGame(); });
window.addEventListener('pagehide', save);
$('new-game').classList.add('online-hide');
$('again').classList.add('online-hide');
// replay a move from the room (the other player's, or every move when rejoining)
function applyToken(tok) {
  const s = turn;
  if (tok === 'd') { drawCard(s); drewThisTurn = true; render(); return; }
  if (tok === 'x') { nextTurn(); return; }
  const m = /^p(\d+)(?::(\d))?$/.exec(tok);
  if (m) playCard(s, Number(m[1]), m[2] != null ? Number(m[2]) : undefined);
}
ol = online('crazy-eights', {
  reset: () => newGame(),
  apply: applyToken,
  seatName: (seat) => (seat === 0 ? 'Player 1 (you start)' : 'Player 2'),
  over: () => over,
  onlineChanged: (on) => {
    onlineOn = on; document.body.classList.toggle('online', on);
    // the seat is known only once the room answers: redraw from this player's side
    if (hands && on && hands.length === 2 && !over) { render(); setStatus(canAct() ? yourTurn() : turn === ME() ? 'Waiting for your friend to join' : 'Waiting for your friend', canAct() ? '' : 'cpu'); }
  }
});
$('again').addEventListener('click', () => { if (!onlineOn) newGame(); });
let raf = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { measure(); render(); }); });
measure();
if (!resume()) newGame();
// a game under way: changing a setting that starts a new game asks first, and leaving it counts as a loss
gameInProgress(() => !onlineOn && acted && !over, { note: 'It will count as a loss.', onAbandon: () => { score.add('lose'); acted = false; } });
