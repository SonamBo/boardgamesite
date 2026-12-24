// FreeCell: every card face up. Move cards between eight columns using four free cells,
// and build each suit up from Ace to King on the foundations. Deals are numbered like the classic game.
import { store } from './site.js';
import { setStatus, confirmNewGame, gameInProgress, levelSwitch, hintButton, stuckBar } from './game-ui.js';
import { winningLine, lostSight } from './solver-client.js';
import { GRADES } from './freecell-grades.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { clock, fmt, soloRecord, shake } from './solo.js';
import { challengeFor, takeSeed, challengeWin } from './challenge.js';
import { Table, slotEl, placeSlot, suit, rank, isRed, suitIcon, stackUp, stackMin, roomBelow, fitWidth, fitColumns } from './cards.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-fc-game';
const area = $('area');
const T = new Table(area);
const cellSlots = [0, 1, 2, 3].map(() => slotEl(area, 'click'));
const foundSlots = [0, 1, 2, 3].map((s) => slotEl(area, 'click', suitIcon(s)));
const colSlots = [0, 1, 2, 3, 4, 5, 6, 7].map(() => slotEl(area, 'click'));
const timer = clock($('time'));
const rec = soloRecord('bgs-fc-stats', { onPaint: paintRecord });

let S, history, moves, sel, started, done, dealNo, L = {};
// Levels come from grading all 32,000 numbered deals with a solver: Easy deals can be solved using only
// 2 of the 4 free cells, Medium ones need 3, Hard ones need all 4. (G = '?' or 'X': not graded / no solution.)
const LEVEL_OF = { E: 'easy', M: 'medium', H: 'hard' };
const LEVEL_NAME = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const gradeOf = (n) => LEVEL_OF[GRADES[n - 1]] || null;
const getLevel = levelSwitch('fc', () => newGame(), {
  easy: 'Easy: can be solved with 2 free cells', medium: 'Medium: needs 3 free cells', hard: 'Hard: needs all 4 free cells'
});
// Deals you've had are remembered (one bit per deal), so a random deal is a new one until a level runs out
const SEEN = 'bgs-fc-seen';
const seenBits = (() => { try { const b = atob(store.get(SEEN, '')); return Uint8Array.from(b, (ch) => ch.charCodeAt(0)); } catch (e) { return new Uint8Array(0); } })();
const seen = new Uint8Array(4000); seen.set(seenBits.slice(0, 4000));
const isSeen = (n) => (seen[(n - 1) >> 3] >> ((n - 1) & 7)) & 1;
const markSeen = (n) => { seen[(n - 1) >> 3] |= 1 << ((n - 1) & 7); store.set(SEEN, btoa(String.fromCharCode(...seen))); };
function pickDeal(level) {
  const want = level === 'easy' ? 'E' : level === 'hard' ? 'H' : 'M';
  const all = [];
  for (let i = 0; i < GRADES.length; i++) if (GRADES[i] === want) all.push(i + 1);
  let fresh = all.filter((n) => !isSeen(n));
  if (!fresh.length) { all.forEach((n) => { seen[(n - 1) >> 3] &= ~(1 << ((n - 1) & 7)); }); fresh = all; }   // every one played: start again
  return fresh[Math.floor(Math.random() * fresh.length)] || 1 + Math.floor(Math.random() * 32000);
}
const bar = stuckBar(area);
// A challenge is a classic deal number with a time to beat.
const CH = challengeFor('freecell');

// The classic numbered deals (1 to 32000).
function dealCards(n) {
  let seed = n;
  const d = Array.from({ length: 52 }, (_, i) => i);
  const order = [];
  for (let i = 52; i > 0; i--) {
    seed = (seed * 214013 + 2531011) % 2147483648;
    const j = (seed >> 16) % i;
    order.push(d[j]);
    d[j] = d[i - 1];
  }
  // classic card k: rank k/4, suit k%4 in the order clubs, diamonds, hearts, spades
  const SUIT = [3, 2, 1, 0];
  const cols = [[], [], [], [], [], [], [], []];
  order.forEach((k, i) => cols[i % 8].push(SUIT[k % 4] * 13 + Math.floor(k / 4)));
  return { cols, cells: [null, null, null, null], found: [0, 0, 0, 0] };
}
const clone = (s) => ({ cols: s.cols.map((c) => c.slice()), cells: s.cells.slice(), found: s.found.slice() });
const top = (col) => col[col.length - 1];
const fits = (c, onto) => onto == null || (rank(onto) === rank(c) + 1 && isRed(onto) !== isRed(c));
const toFound = (c) => S.found[suit(c)] === rank(c) - 1;
// How many cards can move at once, given free cells and empty columns (not counting the target column).
function maxMove(targetEmpty) {
  const free = S.cells.filter((x) => x == null).length;
  const empty = S.cols.filter((c) => !c.length).length - (targetEmpty ? 1 : 0);
  return (free + 1) * 2 ** Math.max(0, empty);
}
// Length of the ordered run at the bottom of a column, starting from index i.
const runFrom = (col, i) => { for (let k = i; k < col.length - 1; k++) if (!fits(col[k + 1], col[k])) return false; return true; };

// ---------- Moves: src = {type:'col'|'cell', i, k} ----------
function cardsOf(src) { return src.type === 'cell' ? [S.cells[src.i]] : S.cols[src.i].slice(src.k); }
function legalTo(src, dst) {
  const cs = cardsOf(src), c = cs[0];
  if (dst.type === 'found') return cs.length === 1 && suit(c) === dst.i && toFound(c);
  if (dst.type === 'cell') return cs.length === 1 && S.cells[dst.i] == null;
  if (dst.type === 'col') {
    if (src.type === 'col' && src.i === dst.i) return false;
    const col = S.cols[dst.i];
    if (!fits(c, top(col))) return false;
    return cs.length <= maxMove(!col.length);
  }
  return false;
}
function doMove(src, dst, quiet) {
  history.push(clone(S));
  const cs = cardsOf(src);
  if (src.type === 'cell') S.cells[src.i] = null; else S.cols[src.i].splice(src.k);
  if (dst.type === 'found') S.found[dst.i]++;
  else if (dst.type === 'cell') S.cells[dst.i] = cs[0];
  else S.cols[dst.i].push(...cs);
  if (!quiet) moves++;   // cards sent up automatically aren't the player's moves
  if (!started) { started = true; timer.start(0); rec.played(); track('game_start', { game: 'freecell', deal: dealNo }); }
  else if (!timer.running) timer.start(timer.elapsed());   // a resumed game's clock waits for the first move
  if (!quiet) play(dst.type === 'found' ? 'found' : 'card');
}
// The best place for a card: foundation, then a column it builds on, then a free cell, then an empty column.
function bestDest(src) {
  const cs = cardsOf(src);
  const opts = [];
  if (cs.length === 1) opts.push({ type: 'found', i: suit(cs[0]) });
  S.cols.forEach((col, i) => { if (col.length) opts.push({ type: 'col', i }); });
  if (cs.length === 1 && src.type !== 'cell') S.cells.forEach((x, i) => { if (x == null) opts.push({ type: 'cell', i }); });
  S.cols.forEach((col, i) => { if (!col.length) opts.push({ type: 'col', i }); });
  return opts.filter((d) => legalTo(src, d));
}

// Is any move left? (a card or run that can go somewhere useful)
function anyMove() {
  for (let i = 0; i < 4; i++) if (S.cells[i] != null && bestDest({ type: 'cell', i }).length) return true;
  for (let i = 0; i < 8; i++) {
    const col = S.cols[i];
    for (let k = col.length - 1; k >= 0 && runFrom(col, k); k--) {
      // moving a whole column into an empty one changes nothing
      if (bestDest({ type: 'col', i, k }).some((d) => !(d.type === 'col' && !S.cols[d.i].length && k === 0))) return true;
    }
  }
  return false;
}

// Cards that are safe to send up automatically: no lower card of the other colour still needs them.
function autoPlay() {
  let movedAny = false;
  for (let guard = 0; guard < 60; guard++) {
    let moved = false;
    const safe = (c) => {
      if (!toFound(c)) return false;
      const r = rank(c);
      if (r <= 2) return true;
      const opp = isRed(c) ? [0, 3] : [1, 2];
      return opp.every((s) => S.found[s] >= r - 1);
    };
    for (let i = 0; i < 4 && !moved; i++) { const c = S.cells[i]; if (c != null && safe(c)) { doMove({ type: 'cell', i }, { type: 'found', i: suit(c) }, true); moved = true; } }
    for (let i = 0; i < 8 && !moved; i++) { const c = top(S.cols[i]); if (c != null && safe(c)) { doMove({ type: 'col', i, k: S.cols[i].length - 1 }, { type: 'found', i: suit(c) }, true); moved = true; } }
    if (!moved) break;
    movedAny = true;
    history.pop(); // auto moves join the move before them for undo
  }
  if (movedAny) play('found');
}

// ---------- Layout ----------
// Full screen scales the table up to fit the screen: the cards then keep the size the scale was worked out
// for, and only long columns are squeezed into the room left at that scale
const scaledUp = () => (area.currentCSSZoom || 1) > 1.01;
function measure() {
  const W = area.clientWidth;
  L.W = W;
  L.gap = Math.max(4, Math.round(W * 0.014));
  L.room = roomBelow(area);
  L.base = scaledUp() && L.cw ? L.base || L.cw : fitWidth(Math.floor(Math.min(116, (W - 7 * L.gap) / 8)), 30, L.room, (c) => Math.round(c * 1.4) * 4.2 + L.gap * 3);
  setSize(L.base);
}
function setSize(cw) {
  L.cw = cw;
  L.ch = Math.round(L.cw * 1.4);
  L.left = Math.floor((L.W - (8 * L.cw + 7 * L.gap)) / 2);
  L.colY = L.ch + L.gap * 3;
  T.size(L.cw);
}
// A column too long for the window even at the tightest spacing makes every card smaller, so the table
// still fits; the cards grow back as the column gets shorter (see fitColumns in cards.js)
const tableHeight = (c) => Math.round(c * 1.4) * 2 + L.gap * 3 + Math.max(...S.cols.map((col) => Math.max(0, col.length - 1) * stackMin(c)));
const colX = (i) => L.left + i * (L.cw + L.gap);
// A free cell, foundation or empty column you can move the selected card to is a button, so it can be chosen
// with the keyboard too (Tab or the arrow keys, then Enter).
function asButton(el, on, label) {
  if (on) { el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', label); }
  else { el.removeAttribute('tabindex'); el.removeAttribute('role'); el.removeAttribute('aria-label'); }
}
const SUITS = ['Spades', 'Hearts', 'Diamonds', 'Clubs'];
function render() {
  if (S && !scaledUp()) { const cw = fitColumns(L.base, L.room, tableHeight); if (cw !== L.cw) setSize(cw); }
  const destSet = sel ? bestDest(sel) : [];
  const isDest = (t, i) => destSet.some((d) => d.type === t && d.i === i);
  S.cells.forEach((c, i) => {
    placeSlot(cellSlots[i], colX(i), 0, L.cw, L.ch);
    cellSlots[i].classList.toggle('drop', isDest('cell', i));
    asButton(cellSlots[i], c == null && isDest('cell', i), 'Free cell ' + (i + 1) + ', empty');
    if (c != null) T.place(c, colX(i), 0, { up: true, z: 2, tab: true, sel: sel && sel.type === 'cell' && sel.i === i, label: ', free cell' });
  });
  S.found.forEach((n, s) => {
    placeSlot(foundSlots[s], colX(4 + s), 0, L.cw, L.ch);
    foundSlots[s].classList.toggle('drop', isDest('found', s));
    asButton(foundSlots[s], !n && isDest('found', s), SUITS[s] + ' foundation, empty');
    for (let r = 1; r <= 13; r++) {
      const c = s * 13 + r - 1;
      if (r <= n) T.place(c, colX(4 + s), 0, { up: true, z: r + 1, tab: r === n && isDest('found', s), lit: r === n && isDest('found', s), label: ', ' + SUITS[s].toLowerCase() + ' foundation' });
    }
  });
  let tallest = 0;
  S.cols.forEach((col, i) => {
    placeSlot(colSlots[i], colX(i), L.colY, L.cw, L.ch);
    colSlots[i].classList.toggle('drop', !col.length && isDest('col', i));
    asButton(colSlots[i], !col.length && isDest('col', i), 'Empty column ' + (i + 1));
    // the corner spacing, squeezed for a long column but never so far that a card's corner is hidden
    const step = Math.max(stackMin(L.cw), Math.min(stackUp(L.cw), col.length > 1 ? Math.floor((Math.max(L.ch * 3.2, L.room - L.colY) - L.ch) / (col.length - 1)) : 99));
    col.forEach((c, k) => {
      const isSel = sel && sel.type === 'col' && sel.i === i && k >= sel.k;
      T.place(c, colX(i), L.colY + k * step, { up: true, z: 10 + k, sel: isSel, lit: k === col.length - 1 && col.length && isDest('col', i), tab: runFrom(col, k) });
    });
    tallest = Math.max(tallest, L.colY + (col.length ? (col.length - 1) * step : 0) + L.ch);
  });
  area.style.height = Math.max(tallest, L.colY + L.ch * 3) + 'px';
  $('moves').textContent = String(moves);
  $('undo').disabled = !history.length || done;
  // the level is spelled out on wider screens (on a phone it's read out but not shown, to keep the bar short)
  $('deal').innerHTML = '#' + dealNo + (gradeOf(dealNo) ? '<span class="deal-word"> · ' + LEVEL_NAME[gradeOf(dealNo)] + '</span>' : '');
}

// ---------- Input ----------
function locate(id) {
  for (let i = 0; i < 4; i++) if (S.cells[i] === id) return { type: 'cell', i };
  for (let i = 0; i < 8; i++) { const k = S.cols[i].indexOf(id); if (k >= 0) return { type: 'col', i, k }; }
  return null;
}
function tryMove(src, dst) {
  if (!legalTo(src, dst)) {
    const cs = cardsOf(src);
    if (dst.type === 'col' && cs.length > maxMove(!S.cols[dst.i].length)) setStatus('Not enough free cells to move ' + cs.length + ' cards', 'neutral');
    return false;
  }
  doMove(src, dst);
  sel = null;
  autoPlay();
  after();
  return true;
}
area.addEventListener('click', (e) => {
  if (done) return;
  const id = T.idFrom(e);
  const slotHit = e.target.closest('.slot');
  // a destination?
  if (sel) {
    let dst = null;
    if (id != null) { const at = locate(id); if (at && at.type === 'col' && at.k === S.cols[at.i].length - 1) dst = { type: 'col', i: at.i }; if (at && at.type === 'cell') dst = null; if (S.found.some((n, s) => id === s * 13 + n - 1)) dst = { type: 'found', i: suit(id) }; }
    if (slotHit) {
      const ci = cellSlots.indexOf(slotHit), fi = foundSlots.indexOf(slotHit), ki = colSlots.indexOf(slotHit);
      if (ci >= 0) dst = { type: 'cell', i: ci }; if (fi >= 0) dst = { type: 'found', i: fi }; if (ki >= 0) dst = { type: 'col', i: ki };
    }
    const tappedSame = id != null && cardsOf(sel)[0] === id;
    if (dst && !tappedSame && !(dst.type === sel.type && dst.i === sel.i)) {
      if (tryMove(sel, dst)) return;
      // not allowed there: keep the card selected and say why, rather than silently picking another card
      const where = slotHit || (id != null ? T.els.get(id) : null);
      if (where) shake(where, play);
      if (!/free cells/.test($('status').textContent)) setStatus('It can’t go there. Tap another place, or tap it again', 'neutral');
      return;
    }
    if (tappedSame) {
      const opts = bestDest(sel);
      if (opts.length) { tryMove(sel, opts[0]); return; }
      shake(T.els.get(id), play); sel = null; render(); return;
    }
  }
  if (id == null) { if (sel) setStatus(STATUS(), 'neutral'); sel = null; render(); return; }
  const at = locate(id);
  if (!at) return;
  const lit = line.hinted(S);
  if (lit && lit.from[0] === at.type && lit.from[1] === at.i && (at.type === 'cell' || at.k === (lit.from[2] ?? S.cols[at.i].length - 1))) {
    sel = null;
    if (tryMove(at.type === 'col' ? { type: 'col', i: at.i, k: at.k } : { type: 'cell', i: at.i }, { type: lit.to[0], i: lit.to[1] })) return;
  }
  if (at.type === 'col' && !runFrom(S.cols[at.i], at.k)) { shake(T.els.get(id), play); setStatus('Only an ordered run can move together', 'neutral'); return; }
  const src = at.type === 'col' ? { type: 'col', i: at.i, k: at.k } : { type: 'cell', i: at.i };
  const opts = bestDest(src);
  if (!opts.length) { shake(T.els.get(id), play); setStatus('That card has nowhere to go', 'neutral'); sel = null; render(); return; }
  // one place to go, or the foundation: just do it
  if (opts.length === 1 || opts[0].type === 'found') { tryMove(src, opts[0]); return; }
  sel = src;
  play('select');
  setStatus('Tap where it goes, or tap it again', 'neutral');
  render();
});
area.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.pc, .slot[role="button"]')) { e.preventDefault(); e.target.click(); } });

const STATUS = () => 'Deal #' + dealNo + ': build each suit Ace to King';
function after() {
  render();
  if (S.found.every((n) => n === 13)) return win();
  const any = anyMove();
  setStatus(any ? STATUS() : 'No moves left', any ? 'neutral' : 'cpu');
  if (any) bar.hide(); else bar.show('No more moves. Undo some moves, or start a new game.');
  save();
}
function win() {
  done = true;
  timer.stop();
  const t = timer.elapsed();
  const record = rec.won('all', t);
  store.set(SAVE, null);
  render();
  setStatus('Solved!');
  $('result-text').textContent = 'Deal #' + dealNo + ' solved!';
  $('result-sub').textContent = moves + ' moves in ' + fmt(t) + '.' + (record ? ' A new best time!' : '');
  $('result').hidden = false;
  play('win', 0.1);
  track('game_end', { game: 'freecell', result: 'win', deal: dealNo, moves });
  challengeWin({ seed: dealNo, t, m: moves });
}
function paintRecord(stats, best) {
  $('record').textContent = (stats.won || 0) + ' of ' + (stats.played || 0) + (stats.played === 1 ? ' deal' : ' deals') + ' solved' + (best.all ? ' · best time ' + fmt(best.all) : '');
}

function newGame(n) {
  // a friend's challenge deal first, then the deal asked for, else a new one at your level
  // (a random deal is never #11982, the one classic deal that can't be solved; you can still pick it)
  const pick = pickDeal(getLevel());
  const d = takeSeed(n || pick).seed;
  dealNo = d >= 1 && d <= 32000 ? d : 1 + Math.floor(Math.random() * 32000);
  S = dealCards(dealNo); history = []; moves = 0; sel = null; started = false; done = false;
  markSeen(dealNo); hint.reset(); line.reset(); bar.hide();
  timer.reset();
  $('result').hidden = true;
  T.hideAll();
  store.set(SAVE, null);
  render();
  setStatus('Deal #' + dealNo + ': build each suit Ace to King', 'neutral');
}
// the last 100 positions are kept for Undo, so Undo still works after a reload
function save() { if (started && !done) store.set(SAVE, { dealNo, S, moves, elapsed: timer.elapsed(), history: history.slice(-100) }); }
// a saved position must hold every card exactly once
function validState(s) {
  if (!s || !Array.isArray(s.cols) || s.cols.length !== 8 || !Array.isArray(s.cells) || s.cells.length !== 4 || !Array.isArray(s.found) || s.found.length !== 4) return false;
  const cards = [...s.cols.flat(), ...s.cells.filter((x) => x != null)];
  s.found.forEach((n, su) => { for (let r = 0; r < n; r++) cards.push(su * 13 + r); });
  return cards.length === 52 && new Set(cards).size === 52 && cards.every((c) => Number.isInteger(c) && c >= 0 && c < 52);
}
function resume() {
  const g = store.get(SAVE, null);
  if (!g || !validState(g.S) || !(g.dealNo >= 1 && g.dealNo <= 32000)) return false;
  dealNo = g.dealNo; S = g.S; moves = g.moves | 0; markSeen(dealNo); history = Array.isArray(g.history) ? g.history.filter(validState) : []; sel = null; started = true; done = false;
  // the clock shows the saved time and waits for the next move
  timer.start(Number(g.elapsed) || 0); timer.stop();
  render();
  setStatus('Deal #' + dealNo, 'neutral');
  return true;
}
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') save();   // the clock pauses by itself while the page is hidden
});

// Undo takes the move back, so it takes it off the move count too
$('undo').addEventListener('click', () => { if (!history.length || done) return; S = history.pop(); moves = Math.max(0, moves - 1); sel = null; bar.hide(); play('card'); T.hideAll(); render(); setStatus(STATUS(), 'neutral'); save(); });
// Hint: the solver's next move from here (in a worker), lit from card to destination; or that the deal
// can no longer be won from this position, so it's time to Undo
function elOf(place) {
  const [t, i, k] = place;
  if (t === 'cell') return S.cells[i] != null ? T.els.get(S.cells[i]) : cellSlots[i];
  if (t === 'found') return S.found[i] ? T.els.get(i * 13 + S.found[i] - 1) : foundSlots[i];
  const col = S.cols[i];
  if (k != null) return T.els.get(col[k]);
  return col.length ? T.els.get(col[col.length - 1]) : colSlots[i];
}
const line = winningLine('freecell');
const hint = hintButton({
  label: 'Hint',
  shown: () => true,
  find: () => {
    if (done) return 'The game is over';
    const at = JSON.stringify(S);
    return line.next(S, { cap: 600000, ms: 2000 }).then((r) => {
      if (JSON.stringify(S) !== at) return 'Try Hint again';   // the position changed while it was thinking
      if (r.win && r.move) return { els: [elOf(r.move.from), elOf(r.move.to)], say: 'Hint: move the highlighted card' + (r.move.n > 1 ? 's (' + r.move.n + ')' : '') + ' to the highlighted place' };
      if (r.win === false) { bar.show('This deal can’t be won from here any more. Undo some moves, or start a new game.'); return 'No way to win from here'; }
      // too far ahead to see: back to a position on the winning line, or any sensible move
      const back = line.back(history);
      if (back) return lostSight(back);
      for (let i = 0; i < 8; i++) { const col = S.cols[i]; if (col.length) { const o = bestDest({ type: 'col', i, k: col.length - 1 }); if (o.length && o[0].type !== 'cell') return { els: [T.els.get(col[col.length - 1])], say: 'Hint: this card can move. The solver couldn’t see all the way to a win from here' }; } }
      return 'No clear move. Undo may help';
    });
  }
});
$('new-game').addEventListener('click', async () => { if (!(await confirmNewGame())) return; play('shuffle'); newGame(); });
$('again').addEventListener('click', () => { play('shuffle'); newGame(); });
// Pick a numbered deal: a small form under the button (no browser pop-up).
const dealForm = document.createElement('form');
dealForm.className = 'deal-form card';
dealForm.hidden = true;
dealForm.innerHTML = '<label for="deal-input">Deal number, 1 to 32000</label><div><input id="deal-input" type="number" inputmode="numeric" min="1" max="32000" required>' +
  '<button type="submit" class="btn btn-gold">Play deal</button><button type="button" class="btn btn-outline" data-cancel>Cancel</button></div>';
$('pick-deal').closest('.card-bar').after(dealForm);
$('pick-deal').setAttribute('aria-expanded', 'false');
const closeDeal = () => { dealForm.hidden = true; $('pick-deal').setAttribute('aria-expanded', 'false'); };
$('pick-deal').addEventListener('click', () => {
  dealForm.hidden = !dealForm.hidden;
  $('pick-deal').setAttribute('aria-expanded', String(!dealForm.hidden));
  if (!dealForm.hidden) { const i = dealForm.querySelector('input'); i.value = String(dealNo); i.select(); i.focus(); }
});
dealForm.querySelector('[data-cancel]').addEventListener('click', closeDeal);
dealForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const n = Math.floor(Number(dealForm.querySelector('input').value));
  if (!(n >= 1 && n <= 32000)) return;
  closeDeal();
  if (!(await confirmNewGame())) return;
  play('shuffle');
  newGame(n);
});
let raf = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { measure(); render(); }); });
measure();
if (CH || !resume()) newGame();
// a game under way asks before a new one replaces it; it already counts as played
gameInProgress(() => started && !done, { note: 'It will count as played, not won.' });
