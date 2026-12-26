// Klondike Solitaire page: tap a card to auto-move it, or drag it.
import * as S from './solitaire-engine.js';
import { faceHTML, faceClass, stackUp, stackDown, stackMin, roomBelow, fitWidth, fitColumns, keyNav, watchWidth } from './cards.js';
import { store } from './site.js';
import { onProgressLoaded } from './store.js';
import { setStatus, confirmNewGame, gameInProgress, levelSwitch, hintButton, stuckBar } from './game-ui.js';
import { askDeal, winningLine, lostSight } from './solver-client.js';
import { anyMoveLeft } from './klondike-solver.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { rng } from './solo.js';
import { challengeFor, takeSeed, challengeWin } from './challenge.js';

const SAVE = 'bgs-sol-game';
const DEFAULT_STATUS = 'Build each suit from Ace to King';

const $ = (id) => document.getElementById(id);
const area = $('area');
const table = $('table');
const statusEl = $('status');

let state, history, moves, started, won, startTime, timerId, finishing;
// The clock pauses while the page is hidden, and a resumed game's clock waits for the first move.
let paused = false, pausedAt = 0;
// the last tap-to-move: tapping the same card again straight away sends it to its next possible place
let cycle = null;
let drawMode = store.get('bgs-sol-draw', 1) === 3 ? 3 : 1;
let seed = null;              // the deal's seed, for a challenge link
// Opened from a friend's challenge: their draw setting and their deal.
const CH = challengeFor('solitaire');
if (CH && (CH.o === 1 || CH.o === 3)) { drawMode = CH.o; store.set('bgs-sol-draw', CH.o); }
const stats = store.get('bgs-sol-stats', { played: 0, won: 0, best: null });
// Every deal is one a solver has won, and the level says how hard it had to look: Easy deals have a direct
// way through, Hard ones are full of dead ends. Deals are found as you need them, so they're truly random.
let level = null;
const getLevel = levelSwitch('sol', () => newGame(), {
  easy: 'Easy: a fairly direct way to win', medium: 'Medium: needs some planning', hard: 'Hard: full of dead ends'
});
// the next deal is looked for while you play, so New game is instant
let nextDeal = null;
const want = () => getLevel() + ':' + drawMode;
function prefetch() { const key = want(); nextDeal = { key, seed: askDeal('klondike', getLevel(), drawMode) }; }
async function dealSeed() {
  if (!nextDeal || nextDeal.key !== want()) prefetch();
  const p = nextDeal.seed; nextDeal = null;
  return p;
}
const L = {};                 // layout numbers
const locOf = new Map();      // card → where it is right now

// ---------- Elements ----------
// A face-down card carries no face, colour or id in the page; cardOf maps an element back to its card.
const cardEls = [];
const cardOf = new WeakMap();
for (let c = 0; c < 52; c++) {
  const el = document.createElement('div');
  el.className = 'pc back';
  area.appendChild(el);
  cardEls.push(el);
  cardOf.set(el, c);
}
keyNav(area);
function slot(cls, html, tag = 'div') {
  const el = document.createElement(tag);
  el.className = 'slot ' + cls;
  el.innerHTML = html || '';
  area.appendChild(el);
  return el;
}
const RECYCLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>';
const stockSlot = slot('stock', RECYCLE, 'button');
stockSlot.type = 'button';
stockSlot.setAttribute('aria-label', 'Draw from the deck');
const wasteSlot = slot('waste');
const foundSlots = [0, 1, 2, 3].map((s) => slot('found', '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-' + s + '"/></svg>'));
const tabSlots = [0, 1, 2, 3, 4, 5, 6].map(() => slot('tab'));

// ---------- Layout ----------
// Full screen scales the table up to fit the screen: the cards then keep the size the scale was worked out
// for, and only long columns are squeezed into the room left at that scale
const scaledUp = () => (area.currentCSSZoom || 1) > 1.01;
function measure() {
  const W = area.clientWidth;
  L.W = W;
  L.gap = Math.max(4, Math.round(W * 0.014));
  L.room = roomBelow(area);
  const cap = document.body.classList.contains('maxed') ? 190 : 110; // full screen: cards grow with the table
  L.base = scaledUp() && L.cw ? L.base || L.cw : fitWidth(Math.floor(Math.min(cap, (W - 6 * L.gap) / 7)), 30, L.room, (c) => Math.round(c * 1.4) * 3.9 + L.gap * 2.5);
  setSize(L.base);
}
function setSize(cw) {
  L.cw = cw;
  L.ch = Math.round(L.cw * 1.4);
  L.left0 = Math.max(0, Math.floor((L.W - (7 * L.cw + 6 * L.gap)) / 2));
  L.fd = stackDown(L.cw);   // face-down cards show a thin edge
  L.fu = stackUp(L.cw);     // face-up cards show their whole corner
  L.tabY = L.ch + Math.round(L.gap * 2.5);
  L.fan = Math.round(L.cw * 0.24);
  table.style.setProperty('--cw', L.cw + 'px');
  const size = (el) => { el.style.width = L.cw + 'px'; el.style.height = L.ch + 'px'; };
  cardEls.forEach(size);
  [stockSlot, wasteSlot, ...foundSlots, ...tabSlots].forEach(size);
  const put = (el, col, y) => { el.style.left = x(col) + 'px'; el.style.top = y + 'px'; };
  put(stockSlot, 0, 0); put(wasteSlot, 1, 0);
  foundSlots.forEach((el, s) => put(el, 3 + s, 0));
  tabSlots.forEach((el, col) => put(el, col, L.tabY));
}
// A column too long for the window is squeezed (never so far that a card's corner is hidden); one too long
// even then makes every card smaller, so the table still fits, and the cards grow back as it gets shorter
const pileHeight = (pile, c) => {
  const down = pile.filter((p) => !p.up).length, up = pile.length - down;
  return down * stackDown(c) + Math.max(0, up - 1) * stackMin(c);
};
const tableHeight = (c) => Math.round(c * 1.4) * 2 + Math.round(L.gap * 2.5) + Math.max(...state.tab.map((p) => pileHeight(p, c)));
const x = (col) => L.left0 + col * (L.cw + L.gap);

// ---------- Render ----------
function place(c, left, top, z, up, loc) {
  const el = cardEls[c];
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  el.style.zIndex = String(z);
  if (!up) { if (el.firstChild || el.className !== 'pc back') { el.className = 'pc back'; el.textContent = ''; } }
  else if (!el.firstChild) { el.className = faceClass(c) + ' face'; el.innerHTML = faceHTML(c); }
  locOf.set(c, loc);
  const movable = up && (loc.from === 'tab' || loc.top);
  el.tabIndex = movable ? 0 : -1;
  el.setAttribute('role', movable ? 'button' : 'img');
  el.setAttribute('aria-label', up ? S.cardName(c) : 'Face-down card');
}

function render() {
  if (!state) return;
  if (!scaledUp()) { const cw = fitColumns(L.base, L.room, tableHeight); if (cw !== L.cw) setSize(cw); }
  locOf.clear();
  state.stock.forEach((c, i) => place(c, x(0), 0, 5 + i, false, { from: 'stock' }));
  const w = state.waste;
  const fanN = state.draw === 3 ? Math.min(3, w.length) : 1;
  w.forEach((c, i) => {
    const k = i - (w.length - fanN);
    place(c, x(1) + (k > 0 ? k * L.fan : 0), 0, 10 + i, true, { from: 'waste', top: i === w.length - 1 });
  });
  state.found.forEach((f, s) => f.forEach((c, i) => place(c, x(3 + s), 0, 10 + i, true, { from: 'found', suit: s, top: i === f.length - 1 })));
  let bottom = L.tabY + L.ch;
  state.tab.forEach((pile, col) => {
    let y = L.tabY;
    const down = pile.filter((p) => !p.up).length, up = pile.length - down;
    // the corner spacing, squeezed for a long column but never so far that a card's corner is hidden
    const fu = up > 1 ? Math.max(stackMin(L.cw), Math.min(L.fu, Math.floor((Math.max(L.ch * 3, L.room - L.tabY) - L.ch - down * L.fd) / (up - 1)))) : L.fu;
    pile.forEach((card, idx) => {
      place(card.c, x(col), y, 10 + idx, card.up, { from: 'tab', col, idx });
      if (idx < pile.length - 1) y += card.up ? fu : L.fd;
    });
    bottom = Math.max(bottom, y + L.ch);
  });
  area.style.height = Math.max(bottom, L.tabY + L.ch * 2.6) + 'px';
  stockSlot.classList.toggle('empty', !state.stock.length);
  stockSlot.setAttribute('aria-label', state.stock.length ? 'Draw from the deck' : 'Turn the waste pile over');
  stockSlot.style.visibility = state.stock.length || state.waste.length ? 'visible' : 'hidden';
  $('moves').textContent = String(moves);
  $('undo').disabled = !history.length || won || finishing;
  // Finish keeps its place in the toolbar when it isn't needed, so nothing moves when it appears
  const canFinish = S.canAutoFinish(state) && !finishing && !won;
  $('finish').classList.toggle('off', !canFinish);
  $('finish').disabled = !canFinish;
  $('finish').setAttribute('aria-hidden', String(!canFinish));
}

// ---------- Moves ----------
function commit(next, sound) {
  history.push(state);
  state = next;
  moves++;
  if (sound) play(sound);
  if (statusEl.textContent !== DEFAULT_STATUS && !won) setStatus(DEFAULT_STATUS, 'neutral');
  if (paused && !document.hidden) resumeClock();
  if (!started) {
    started = true;
    startTime = Date.now();
    stats.played++;
    store.set('bgs-sol-stats', stats);
    timerId = setInterval(tick, 1000);
    track('game_start', { game: 'solitaire', draw: state.draw });
  }
  render();
  if (S.isWon(state)) onWin();
  else { saveGame(); checkStuck(); }
}
// When no card can move anywhere, even after turning the whole deck, say so on the table
const bar = stuckBar(area);
function checkStuck() {
  if (won || finishing) return bar.hide();
  if (anyMoveLeft(state)) bar.hide(); else bar.show('No more moves, even after turning the deck. Undo some moves, or start a new game.');
}
// Hint: the solver's next move (in a worker). A card from the deck lights the deck until it's on top.
const line = winningLine('klondike');
const hint = hintButton({
  label: 'Hint',
  shown: () => true,
  find: () => {
    if (won || finishing || !state) return 'The game is over';
    cycle = null;   // a tap after a hint is a new move, not another place for the card just moved
    const at = JSON.stringify(state);
    return line.next(state, { cap: 600000, ms: 2000 }).then((r) => {
      if (JSON.stringify(state) !== at) return 'Try Hint again';
      if (r.win && r.move) {
        const m = r.move;
        if (m.draw) return { els: [stockSlot], say: 'Hint: turn the deck: the card you need is in it' };
        const dest = m.to === 'found' ? (state.found[Math.floor(m.card / 13)].length ? cardEls[state.found[Math.floor(m.card / 13)].slice(-1)[0]] : foundSlots[Math.floor(m.card / 13)])
          : state.tab[m.col].length ? cardEls[state.tab[m.col][state.tab[m.col].length - 1].c] : tabSlots[m.col];
        return { els: [cardEls[m.card], dest], say: 'Hint: move the highlighted card to the highlighted place' };
      }
      if (r.win === false) { bar.show('This deal can’t be won from here any more. Undo some moves, or start a new game.'); return 'No way to win from here'; }
      return lostSight(line.back(history), 'Try turning the deck');
    });
  }
});

function draw() {
  if (won || finishing || !S.canDraw(state)) return;
  cycle = null;
  commit(S.drawCards(state), state.stock.length ? 'card' : 'shuffle');
}

function srcFor(loc) {
  if (loc.from === 'waste') return loc.top ? { from: 'waste' } : null;
  if (loc.from === 'found') return loc.top ? { from: 'found', suit: loc.suit } : null;
  if (loc.from === 'tab') return { from: 'tab', col: loc.col, idx: loc.idx };
  return null;
}

function shake(el) {
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
  play('error');
  setTimeout(() => el.classList.remove('shake'), 320);
}

// Every place a card can go: the best first (the foundation, or a card it builds on), then the others.
function destsFor(src) {
  const first = S.autoDest(state, src);
  if (!first) return [];
  const out = [first];
  const same = (a, b) => a.to === b.to && a.col === b.col;
  if (!same(first, { to: 'found' }) && S.cardsAt(state, src).length === 1 && src.from !== 'found' && S.canMove(state, src, { to: 'found' })) out.push({ to: 'found' });
  let empty = false;
  for (let col = 0; col < 7; col++) {
    const d = { to: 'tab', col };
    if (out.some((o) => same(o, d)) || !S.canMove(state, src, d)) continue;
    if (!state.tab[col].length) { if (empty || (src.from === 'tab' && src.idx === 0)) continue; empty = true; }
    out.push(d);
  }
  return out;
}
function tapCard(c) {
  // tapped again right after it moved: take that move back and send it to its next place
  if (cycle && cycle.c === c && cycle.hist === history.length && cycle.opts.length > 1) {
    state = history.pop(); moves = Math.max(0, moves - 1);
    cycle.n = (cycle.n + 1) % cycle.opts.length;
    const d = cycle.opts[cycle.n];
    const hist = history.length + 1;
    commit(S.move(state, cycle.src, d), d.to === 'found' ? 'found' : 'card');
    if (cycle) cycle.hist = hist;
    return;
  }
  cycle = null;
  const loc = locOf.get(c);
  if (!loc) return;
  if (loc.from === 'stock') return draw();
  const src = srcFor(loc);
  if (!src || !S.cardsAt(state, src)) return;
  const lit = line.hinted(state);
  if (lit && lit.card === c) { commit(S.move(state, src, lit.to === 'found' ? { to: 'found' } : { to: 'tab', col: lit.col }), lit.to === 'found' ? 'found' : 'card'); return; }
  const opts = destsFor(src);
  if (!opts.length) { shake(cardEls[c]); setStatus('That card can’t move anywhere right now', 'neutral'); return; }
  const next = { c, src, opts, n: 0, hist: history.length + 1 };
  commit(S.move(state, src, opts[0]), opts[0].to === 'found' ? 'found' : 'card');
  if (!won) cycle = next;
}

// ---------- Pointer: tap or drag ----------
let drag = null;
area.addEventListener('pointerdown', (e) => {
  if (e.button > 0 || won || finishing) return;
  if (e.target.closest('.slot.stock')) { draw(); return; }
  const el = e.target.closest('.pc');
  if (!el) return;
  const c = cardOf.get(el);
  const loc = locOf.get(c);
  if (!loc) return;
  if (loc.from === 'stock') { draw(); return; }
  const src = srcFor(loc);
  const cards = src && el.classList.contains('face') ? S.cardsAt(state, src) : null;
  if (!cards) return;
  e.preventDefault();
  const els = cards.map((n) => cardEls[n]);
  drag = {
    c, src, els, moved: false, x0: e.clientX, y0: e.clientY,
    starts: els.map((n) => [parseFloat(n.style.left), parseFloat(n.style.top)])
  };
  try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});
area.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.moved && Math.hypot(dx, dy) < 6) return;
  drag.moved = true;
  drag.els.forEach((el, k) => {
    el.classList.add('dragging');
    el.style.left = drag.starts[k][0] + dx + 'px';
    el.style.top = drag.starts[k][1] + dy + 'px';
    el.style.zIndex = String(1000 + k);
  });
});
function endDrag(e, cancelled) {
  if (!drag) return;
  const d = drag;
  drag = null;
  d.els.forEach((el) => el.classList.remove('dragging'));
  if (cancelled) return render();
  if (!d.moved) return tapCard(d.c);
  cycle = null;
  const cx = d.starts[0][0] + (e.clientX - d.x0) + L.cw / 2;
  const cy = d.starts[0][1] + (e.clientY - d.y0) + L.ch / 2;
  const col = Math.max(0, Math.min(6, Math.floor((cx - L.left0 + L.gap / 2) / (L.cw + L.gap))));
  const dest = cy < L.tabY - L.gap ? (col >= 3 ? { to: 'found' } : null) : { to: 'tab', col };
  if (dest && S.canMove(state, d.src, dest)) commit(S.move(state, d.src, dest), dest.to === 'found' ? 'found' : 'card');
  else render();
}
area.addEventListener('pointerup', (e) => endDrag(e, false));
area.addEventListener('pointercancel', (e) => endDrag(e, true));

// Keyboard: Enter or Space on a card does the same as a tap.
area.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target.closest('.pc');
  if (!el) return;
  e.preventDefault();
  tapCard(cardOf.get(el));
});
stockSlot.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); draw(); } });

// ---------- Timer, win, stats ----------
const fmt = (ms) => { const t = Math.floor(ms / 1000); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
const elapsed = () => (paused ? pausedAt : Date.now()) - startTime;
function tick() { $('time').textContent = fmt(elapsed()); }
function pauseClock() { if (!started || won || paused) return; paused = true; pausedAt = Date.now(); clearInterval(timerId); tick(); }
function resumeClock() { if (!paused) return; startTime += Date.now() - pausedAt; paused = false; clearInterval(timerId); timerId = setInterval(tick, 1000); tick(); }
function paintRecord() {
  $('record').textContent = stats.won + ' of ' + stats.played + (stats.played === 1 ? ' game' : ' games') + ' won' +
    (stats.best ? ' · best time ' + fmt(stats.best) : '');
}
// An account's saved stats arrived after sign-in: show them.
onProgressLoaded(() => { Object.assign(stats, { played: 0, won: 0, best: null }, store.get('bgs-sol-stats', {})); paintRecord(); });
function onWin() {
  won = true;
  clearInterval(timerId);
  const t = Date.now() - startTime;
  tick();
  stats.won++;
  if (!stats.best || t < stats.best) stats.best = t;
  store.set('bgs-sol-stats', stats);
  paintRecord();
  setStatus('You won in ' + fmt(t) + '!');
  $('result-sub').textContent = moves + ' moves in ' + fmt(t) + '.';
  $('sol-result').hidden = false;
  store.set(SAVE, null);
  play('win', 0.15);
  track('game_end', { game: 'solitaire', result: 'win', draw: state.draw, seconds: Math.round(t / 1000) });
  challengeWin({ seed, o: state.draw, t, m: moves });
  render();
}

function autoFinish() {
  if (finishing) return;
  finishing = true;
  render();
  (function step() {
    const m = S.nextFinishMove(state);
    if (!m) { finishing = false; render(); return; }
    history.push(state);
    // the cards it plays aren't the player's moves, so the move count stays as it was
    if (m.draw) { state = S.drawCards(state); play('card'); }
    else { state = S.move(state, m.src, m.dest); play('found'); }
    render();
    if (S.isWon(state)) { finishing = false; onWin(); return; }
    setTimeout(step, 70);
  })();
}

let dealing = 0;
async function newGame() {
  clearInterval(timerId); paused = false; cycle = null;
  const ticket = ++dealing;
  if (!state) area.dataset.dealt = '0';   // the first deal is on its way (tests wait for it)
  let pick = takeSeed(-1).seed;   // a friend's challenge deal comes first
  if (pick === -1) {
    setStatus('Shuffling a deal that can be won…', 'neutral');
    pick = await dealSeed();
    if (ticket !== dealing) return;   // a newer New game took over
    level = getLevel();
  } else level = null;
  seed = pick;
  state = S.deal(rng(seed), drawMode);
  area.dataset.dealt = '1';
  hint.reset(); line.reset(); bar.hide();
  history = []; moves = 0; started = false; won = false; finishing = false;
  store.set(SAVE, null);
  $('time').textContent = '0:00';
  $('sol-result').hidden = true;
  setStatus(DEFAULT_STATUS, 'neutral');
  render();
  prefetch();
}

// ---------- Save and resume ----------
function saveGame() {
  if (won || !started || !state) return;
  store.set(SAVE, { state, history: history.slice(-150), moves, elapsed: elapsed(), seed });
}
function validState(s) {
  if (!s || !Array.isArray(s.stock) || !Array.isArray(s.waste) || !Array.isArray(s.found) || !Array.isArray(s.tab)) return false;
  if (s.found.length !== 4 || s.tab.length !== 7) return false;
  const cards = [...s.stock, ...s.waste, ...s.found.flat(), ...s.tab.flat().map((x) => x && x.c)];
  return cards.length === 52 && new Set(cards).size === 52 && cards.every((c) => Number.isInteger(c) && c >= 0 && c < 52);
}
function resume() {
  const g = store.get(SAVE, null);
  if (!g || !validState(g.state) || S.isWon(g.state)) return false;
  state = g.state;
  area.dataset.dealt = '1';
  history = Array.isArray(g.history) ? g.history.filter(validState) : [];
  moves = g.moves | 0;
  seed = Number.isFinite(g.seed) ? g.seed : null;
  started = true; won = false; finishing = false;
  drawMode = state.draw === 3 ? 3 : 1;
  paintDraw();
  // the clock shows the saved time and waits for the next move
  startTime = Date.now() - (Number(g.elapsed) || 0);
  paused = true; pausedAt = Date.now(); cycle = null;
  clearInterval(timerId);
  tick();
  $('sol-result').hidden = true;
  setStatus('Your game is where you left it', 'neutral');
  render();
  checkStuck();
  prefetch();
  return true;
}
// Keep the clock right if the page is closed or hidden.
window.addEventListener('pagehide', saveGame);
// the clock stops while the page is hidden and carries on when the player is back
let hiddenPause = false;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { saveGame(); if (!paused && started && !won) { pauseClock(); hiddenPause = true; } }
  else if (hiddenPause) { hiddenPause = false; resumeClock(); }
});

function paintDraw() {
  document.querySelectorAll('[data-draw]').forEach((o) => o.setAttribute('aria-pressed', String(Number(o.dataset.draw) === drawMode)));
}

paintDraw();
document.querySelectorAll('[data-draw]').forEach((b) => {
  b.addEventListener('click', async () => {
    const n = Number(b.dataset.draw);
    if (n === drawMode || !(await confirmNewGame())) return;
    drawMode = n;
    store.set('bgs-sol-draw', n);
    paintDraw();
    newGame();
  });
});
$('new-game').addEventListener('click', async () => { if (await confirmNewGame()) newGame(); });
$('again').addEventListener('click', newGame);
// Undo takes the move back, so it takes it off the move count too
$('undo').addEventListener('click', () => {
  if (!history.length || won || finishing) return;
  bar.hide();
  state = history.pop();
  moves = Math.max(0, moves - 1);
  cycle = null;
  play('card');
  render();
  saveGame();
});
$('finish').addEventListener('click', autoFinish);

let resizeRaf = 0;
window.addEventListener('resize', () => {
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => { measure(); render(); });
});
watchWidth(area);

measure();
paintRecord();
if (CH || !resume()) newGame();
// a game under way asks before a new one replaces it; it already counts as played
gameInProgress(() => started && !won, { note: 'It will count as played, not won.' });
