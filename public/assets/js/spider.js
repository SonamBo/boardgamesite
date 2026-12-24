// Spider Solitaire: build runs from King down to Ace in the same suit to clear them away. Two decks, ten columns.
import { store } from './site.js';
import { setStatus, levelSwitch, gameInProgress, confirmNewGame, hintButton, stuckBar } from './game-ui.js';
import { askDeal, winningLine, lostSight } from './solver-client.js';
import { anyMoveLeft, dealFrom } from './spider-solver.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { clock, fmt, soloRecord, shake } from './solo.js';
import { Table, slotEl, placeSlot, suit, rank, name, faceHTML, faceClass, stackUp, stackDown, stackMin, roomBelow, fitWidth, fitColumns } from './cards.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'bgs-spider-game';
const LEVEL_NAME = { easy: '1 suit', medium: '2 suits', hard: '4 suits' };
const area = $('area');
const T = new Table(area, { ids: Array.from({ length: 104 }, (_, i) => i) });
const colSlots = Array.from({ length: 10 }, () => slotEl(area, 'click'));
const stockSlot = slotEl(area, 'click stock', '', 'Deal a new row');
const timer = clock($('time'));
const rec = soloRecord('bgs-spider-stats', { onPaint: paintRecord });

// level: the number of suits ('easy' 1, 'medium' 2, 'hard' 4, as saved before levels came in);
// diff: the deal's level within that, Easy / Medium / Hard, from how hard a solver had to look to win it
let S, dealt = null, history, moves, sel, started, done, level, diff, L = {};
const SUITS_N = { easy: 1, medium: 2, hard: 4 };
const DIFF_NAME = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
// the last tap-to-move: tapping the same card again straight away sends it to the next place instead
let cycle = null;
// card id → its face: with fewer suits, the 104 cards are spades (and hearts) only
const face = (id) => {
  const r = id % 13;
  const n = level === 'easy' ? 1 : level === 'medium' ? 2 : 4;
  const s = [0, 1, 2, 3][Math.floor(id / 13) % n];
  return s * 13 + r;
};

const clone = (s) => ({ cols: s.cols.map((c) => c.map((x) => ({ ...x }))), stock: s.stock.slice(), done: s.done });
// A movable run: face up, descending, same suit, from index k to the end.
function movable(col, k) {
  if (!col[k] || !col[k].up) return false;
  for (let j = k; j < col.length - 1; j++) {
    const a = face(col[j].id), b = face(col[j + 1].id);
    if (suit(a) !== suit(b) || rank(a) !== rank(b) + 1) return false;
  }
  return true;
}
const canDrop = (cardId, col) => !col.length || rank(face(col[col.length - 1].id)) === rank(face(cardId)) + 1;

function move(from, k, to) {
  history.push(clone(S));
  const run = S.cols[from].splice(k);
  S.cols[to].push(...run);
  moves++;
  if (!started) { started = true; timer.start(0); rec.played(); track('game_start', { game: 'spider', level }); }
  else if (!timer.running) timer.start(timer.elapsed());
  play('card');
  settle();
}
// flip new top cards and clear any complete King-to-Ace runs
function settle() {
  S.cols.forEach((col) => {
    if (col.length >= 13) {
      const k = col.length - 13;
      if (rank(face(col[k].id)) === 13 && movable(col, k)) { col.splice(k); S.done++; play('king'); }
    }
    if (col.length && !col[col.length - 1].up) col[col.length - 1].up = true;
  });
}
function dealRow() {
  if (!S.stock.length || done) return;
  if (S.cols.some((c) => !c.length)) { setStatus('Fill every column before dealing', 'neutral'); shake(stockSlot, play); return; }
  history.push(clone(S));
  S.cols.forEach((c) => c.push({ id: S.stock.pop(), up: true }));
  moves++;
  if (!started) { started = true; timer.start(0); rec.played(); }
  else if (!timer.running) timer.start(timer.elapsed());
  play('shuffle');
  settle();
  after();
}

// best place for a run: a same-suit card one higher, then any card one higher, then an empty column
function bestDest(from, k) {
  const id = S.cols[from][k].id;
  const opts = [];
  S.cols.forEach((col, i) => {
    if (i === from || !col.length || !canDrop(id, col)) return;
    opts.push({ i, w: suit(face(col[col.length - 1].id)) === suit(face(id)) ? 3 : 2 });
  });
  if (k > 0) S.cols.forEach((col, i) => { if (i !== from && !col.length) opts.push({ i, w: 1 }); });
  return opts.sort((a, b) => b.w - a.w).map((o) => o.i);
}

// ---------- Layout ----------
// Full screen scales the table up to fit the screen: the cards then keep the size the scale was worked out
// for, and only long columns are squeezed into the room left at that scale
const scaledUp = () => (area.currentCSSZoom || 1) > 1.01;
function measure() {
  const W = area.clientWidth;
  L.W = W;
  L.gap = Math.max(3, Math.round(W * 0.01));
  L.room = roomBelow(area);
  // as wide as the columns allow, but small enough that a new deal (deck row and columns) fits the window
  L.base = scaledUp() && L.cw ? L.base || L.cw : fitWidth(Math.floor(Math.min(112, (W - 9 * L.gap) / 10)), 26, L.room, (c) => Math.round(c * 1.4) * 4.4 + L.gap * 3);
  setSize(L.base);
}
function setSize(cw) {
  L.cw = cw;
  L.ch = Math.round(L.cw * 1.4);
  L.left = Math.floor((L.W - (10 * L.cw + 9 * L.gap)) / 2);
  L.top = L.ch + L.gap * 3;
  T.size(L.cw);
}
// A column too long for the window even at the tightest spacing makes every card smaller, so the table
// still fits; the cards grow back as the column gets shorter (see fitColumns in cards.js)
const tableHeight = (c) => Math.round(c * 1.4) * 2 + L.gap * 3 + Math.max(...S.cols.map((col) => {
  const down = col.filter((x) => !x.up).length, up = col.length - down;
  return down * stackDown(c) + Math.max(0, up - 1) * stackMin(c);
}));
const colX = (i) => L.left + i * (L.cw + L.gap);
function render() {
  if (!S) return;
  if (!scaledUp()) { const cw = fitColumns(L.base, L.room, tableHeight); if (cw !== L.cw) setSize(cw); }
  T.hideAll();
  // stock (top left) and completed runs (top right)
  placeSlot(stockSlot, colX(0), 0, L.cw, L.ch);
  stockSlot.innerHTML = S.stock.length ? '' : '';
  const piles = Math.ceil(S.stock.length / 10);
  for (let p = 0; p < piles; p++) T.place(S.stock[p * 10], colX(0) + p * Math.round(L.cw * 0.12), 0, { up: false, z: 2 + p });
  stockSlot.setAttribute('aria-label', 'Deal ' + Math.min(10, S.stock.length) + ' more cards (' + piles + ' deals left)');
  $('runs').textContent = S.done + ' / 8';
  const dests = sel ? bestDest(sel.i, sel.k) : [];
  let tallest = 0;
  S.cols.forEach((col, i) => {
    placeSlot(colSlots[i], colX(i), L.top, L.cw, L.ch);
    const drop = !col.length && dests.includes(i);
    colSlots[i].classList.toggle('drop', drop);
    // an empty column you can move the selected run to is a button, so it can be chosen with the keyboard too
    if (drop) { colSlots[i].tabIndex = 0; colSlots[i].setAttribute('role', 'button'); colSlots[i].setAttribute('aria-label', 'Empty column ' + (i + 1)); }
    else { colSlots[i].removeAttribute('tabindex'); colSlots[i].removeAttribute('role'); colSlots[i].removeAttribute('aria-label'); }
    const down = col.filter((x) => !x.up).length, up = col.length - down;
    const room = Math.max(L.ch * 3.4, L.room - L.top) - L.ch;
    const fd = stackDown(L.cw);
    // the corner spacing, squeezed for a long column but never so far that a card's corner is hidden
    const fu = up > 1 ? Math.max(stackMin(L.cw), Math.min(stackUp(L.cw), Math.floor((room - down * fd) / (up - 1)))) : 0;
    let y = L.top;
    col.forEach((x, k) => {
      const f = face(x.id);
      if (x.up) setFace(x.id, f);
      // the name read out is the card's face here (with one or two suits, a card shows a different suit than its id)
      T.place(x.id, colX(i), y, { up: x.up, name: name(f), z: 10 + k, sel: sel && sel.i === i && k >= sel.k, lit: k === col.length - 1 && dests.includes(i), tab: x.up && movable(col, k) });
      y += x.up ? fu : fd;
    });
    tallest = Math.max(tallest, y - (col.length ? (col[col.length - 1].up ? fu : fd) : 0) + L.ch);
  });
  area.style.height = Math.max(tallest, L.top + L.ch * 3) + 'px';
  $('moves').textContent = String(moves);
  $('undo').disabled = !history.length || done;
}
// cards change face depending on the number of suits, so draw the face when needed
const drawn = new Map();
function setFace(id, f) {
  const el = T.els.get(id);
  if (drawn.get(id) === f && el.firstChild) return;   // a face-down card has its face removed
  drawn.set(id, f);
  el.className = faceClass(f);
  el.innerHTML = faceHTML(f);
}

// ---------- Input ----------
function locate(id) { for (let i = 0; i < 10; i++) { const k = S.cols[i].findIndex((x) => x.id === id); if (k >= 0) return { i, k }; } return null; }
area.addEventListener('click', (e) => {
  if (done || !S) return;
  if (e.target.closest('.stock') || (T.idFrom(e) != null && S.stock.includes(T.idFrom(e)))) { sel = null; dealRow(); return; }
  const id = T.idFrom(e);
  const slotI = colSlots.indexOf(e.target.closest('.slot'));
  if (sel) {
    let to = slotI >= 0 ? slotI : null;
    if (id != null) { const at = locate(id); if (at && at.k === S.cols[at.i].length - 1 && at.i !== sel.i) to = at.i; }
    if (to != null && to !== sel.i && canDrop(S.cols[sel.i][sel.k].id, S.cols[to]) && !(S.cols[to].length === 0 && sel.k === 0)) { const s0 = sel; sel = null; move(s0.i, s0.k, to); return after(); }
    if (id != null && locate(id) && locate(id).i === sel.i && locate(id).k === sel.k) {
      const d = bestDest(sel.i, sel.k);
      const s0 = sel; sel = null;
      if (d.length) { move(s0.i, s0.k, d[0]); return after(); }
      shake(T.els.get(id), play); return render();
    }
  }
  if (id == null) { sel = null; return render(); }
  const lit = line.hinted(S);
  if (lit && !lit.deal && S.cols[lit.from][lit.k].id === id) { sel = null; move(lit.from, lit.k, lit.to); return after(); }
  // tapped again right after it moved: try the next place for it
  if (cycle && cycle.id === id && cycle.hist === history.length && cycle.opts.length > 1) {
    S = history.pop(); moves = Math.max(0, moves - 1);
    cycle.n = (cycle.n + 1) % cycle.opts.length;
    move(cycle.i, cycle.k, cycle.opts[cycle.n]);
    cycle.hist = history.length;
    return after(true);
  }
  cycle = null;
  const at = locate(id);
  if (!at || !S.cols[at.i][at.k].up) return;
  if (!movable(S.cols[at.i], at.k)) { shake(T.els.get(id), play); setStatus('Only a same-suit run can move together', 'neutral'); return; }
  const d = bestDest(at.i, at.k);
  if (!d.length) { shake(T.els.get(id), play); setStatus('No place to put that', 'neutral'); sel = null; return render(); }
  // one obvious place: move it (tap it again to send it to the next place, an empty column for example)
  const strong = d.filter((i) => S.cols[i].length);
  if (d.length === 1 || strong.length === 1) {
    const opts = d.length === 1 ? d : [strong[0], ...d.filter((i) => i !== strong[0])];
    move(at.i, at.k, opts[0]);
    cycle = { id, i: at.i, k: at.k, opts, n: 0, hist: history.length };
    return after(true);
  }
  sel = at;
  play('select');
  setStatus('Tap where it goes, or tap it again', 'neutral');
  render();
});
area.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.pc, .slot[role="button"]')) { e.preventDefault(); e.target.click(); } });

function after(keepCycle) {
  if (!keepCycle) cycle = null;
  render();
  if (S.done === 8) return win();
  setStatus(LEVEL_NAME[level] + ', ' + DIFF_NAME[diff] + ': build King to Ace in one suit', 'neutral');
  save();
  checkStuck();
}
function win() {
  done = true;
  timer.stop();
  const t = timer.elapsed();
  const record = rec.won(level, t);
  store.set(SAVE, null);
  setStatus('All eight runs cleared!');
  $('result-text').textContent = 'You won!';
  $('result-sub').textContent = LEVEL_NAME[level] + ', ' + DIFF_NAME[diff] + ', ' + moves + ' moves in ' + fmt(t) + '.' + (record ? ' A new best time!' : '');
  $('result').hidden = false;
  play('win', 0.1);
  track('game_end', { game: 'spider', result: 'win', level, moves });
}
function paintRecord(stats, best) {
  const parts = [(stats.won || 0) + ' of ' + (stats.played || 0) + (stats.played === 1 ? ' game' : ' games') + ' won'];
  Object.keys(LEVEL_NAME).forEach((l) => { if (best[l]) parts.push(LEVEL_NAME[l] + ' best ' + fmt(best[l])); });
  $('record').textContent = parts.join(' · ');
}
// the next deal is looked for while you play, so New game is usually instant
let nextDeal = null, dealing = 0;
const want = () => level + ':' + getDiff();
function prefetch() { nextDeal = { key: want(), ids: askDeal('spider', getDiff(), SUITS_N[level]) }; }
// The slowest deals to find (4 suits, and 2-suit Hard) come from a small bank of solver-won deals when none
// is ready yet, so the first game is instant; later ones are found live while you play.
const BANK_SEEN = 'bgs-spider-bank-seen';
async function bankPick() {
  const key = SUITS_N[level] + ':' + getDiff();
  if (!(SUITS_N[level] === 4 || key === '2:hard')) return null;
  try {
    const { BANK } = await import('./spider-bank.js');
    const list = BANK[key] || [];
    const seenAll = store.get(BANK_SEEN, {});
    let seen = seenAll[key] || [];
    if (seen.length >= list.length) seen = [];
    const free = list.map((_, i) => i).filter((i) => !seen.includes(i));
    if (!free.length) return null;
    const i = free[Math.floor(Math.random() * free.length)];
    seenAll[key] = seen.concat(i); store.set(BANK_SEEN, seenAll);
    return Array.from(atob(list[i]), (ch) => ch.charCodeAt(0));
  } catch (e) { return null; }
}
async function newGame() {
  const ticket = ++dealing;
  if (!S) area.dataset.dealt = '0';   // the first deal is on its way (tests wait for it)
  if (!nextDeal || nextDeal.key !== want()) {
    const banked = await bankPick();
    if (ticket !== dealing) return;
    if (banked) nextDeal = { key: want(), ids: Promise.resolve(banked) }; else prefetch();
  }
  const p = nextDeal.ids; nextDeal = null;
  setStatus('Shuffling a deal that can be won…', 'neutral');
  const ids = await p;
  if (ticket !== dealing) return;
  diff = getDiff();
  S = dealFrom(ids); dealt = ids; history = []; moves = 0; sel = null; started = false; done = false;
  area.dataset.dealt = '1';
  hint.reset(); bar.hide();
  line.reset(); openLine(ids);
  timer.reset();
  $('result').hidden = true;
  store.set(SAVE, null);
  render();
  setStatus(LEVEL_NAME[level] + ', ' + DIFF_NAME[diff] + ': build King to Ace in one suit', 'neutral');
  prefetch();
}
// the last 60 positions are kept for Undo, so Undo still works after a reload
function save() { if (S && started && !done) store.set(SAVE, { level, diff, S, dealt, moves, elapsed: timer.elapsed(), history: history.slice(-60) }); }
const validState = (s) => s && Array.isArray(s.cols) && s.cols.length === 10 && Array.isArray(s.stock)
  && s.cols.flat().length + s.stock.length + (s.done | 0) * 13 === 104;
// the order the cards were dealt in, saved so that Hint still knows the way to win after a reload
const validDeal = (d) => Array.isArray(d) && d.length === 104 && new Set(d).size === 104 && d.every((x) => Number.isInteger(x) && x >= 0 && x < 104);
function resume() {
  const g = store.get(SAVE, null);
  if (!g || g.level !== level || !validState(g.S)) return false;
  area.dataset.dealt = '1';
  S = g.S; dealt = validDeal(g.dealt) ? g.dealt : null; diff = g.diff || getDiff(); moves = g.moves | 0; history = Array.isArray(g.history) ? g.history.filter(validState) : []; sel = null; cycle = null; started = true; done = false;
  // the clock shows the saved time and waits for the next move
  timer.start(Number(g.elapsed) || 0); timer.stop();
  render();
  setStatus('Your game is where you left it', 'neutral');
  checkStuck();
  if (dealt) openLine(dealt);
  prefetch();
  return true;
}
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });
// Undo takes the move back, so it takes it off the move count too
$('undo').addEventListener('click', () => { if (!history.length || done) return; S = history.pop(); moves = Math.max(0, moves - 1); sel = null; cycle = null; bar.hide(); play('card'); render(); save(); });
// Hint: the solver's next move (in a worker): a run and where it goes, or deal a new row
const line = winningLine('spider');
// The way to win found when the cards were dealt (the same search, so it finds it again): Hint starts from there
const openLine = (ids) => line.open(dealFrom(ids), { suits: SUITS_N[level], cap: 15000 });
const hint = hintButton({
  label: 'Hint',
  shown: () => true,
  find: () => {
    if (done || !S) return 'The game is over';
    cycle = null;   // a tap after a hint is a new move, not another place for the card just moved
    const at = JSON.stringify(S);
    return line.next(S, { suits: SUITS_N[level], cap: 600000, ms: 2000 }).then((r) => {
      if (JSON.stringify(S) !== at) return 'Try Hint again';
      if (r.win && r.move) {
        const m = r.move;
        if (m.deal) return { els: [stockSlot], say: 'Hint: deal a new row' };
        const to = S.cols[m.to];
        return { els: [T.els.get(S.cols[m.from][m.k].id), to.length ? T.els.get(to[to.length - 1].id) : colSlots[m.to]], say: 'Hint: move the highlighted cards to the highlighted place' };
      }
      if (r.win === false) { bar.show('This game can’t be won from here any more. Undo some moves, or start a new game.'); return 'No way to win from here'; }
      return lostSight(line.back(history), 'Keep building same-suit runs');
    });
  }
});
// When nothing can move and there's nothing left to deal, say so on the table
const bar = stuckBar(area);
function checkStuck() {
  if (done || !S) return bar.hide();
  if (anyMoveLeft(S, SUITS_N[level])) bar.hide(); else bar.show('No more moves and nothing left to deal. Undo some moves, or start a new game.');
}
$('new-game').addEventListener('click', async () => { if (!(await confirmNewGame())) return; play('shuffle'); newGame(); });
$('again').addEventListener('click', () => { play('shuffle'); newGame(); });
let raf = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { measure(); render(); }); });
// Suits (1, 2 or 4) and the deal's level are two settings; either starts a new game, after asking
const SUITS_KEY = 'bgs-spider-level';   // the number of suits, under its old name
level = ['easy', 'medium', 'hard'].includes(store.get(SUITS_KEY, 'easy')) ? store.get(SUITS_KEY, 'easy') : 'easy';
const paintSuits = () => document.querySelectorAll('[data-suits]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.suits === level)));
paintSuits();
document.querySelectorAll('[data-suits]').forEach((b) => b.addEventListener('click', async () => {
  if (b.dataset.suits === level || !(await confirmNewGame())) return;
  level = b.dataset.suits; store.set(SUITS_KEY, level); paintSuits(); newGame();
}));
const getDiff = levelSwitch('spider-deal', () => newGame(), {
  easy: 'Easy: a fairly direct way to win', medium: 'Medium: needs some rearranging', hard: 'Hard: needs a lot of rearranging'
});
measure();
if (!resume()) newGame();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !done, { note: 'It will count as played, not won.' });
