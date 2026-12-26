// Shared bits for game pages: status line, result panel, computer level switch, win/loss record.
import { store } from './site.js';
import { onProgressLoaded } from './store.js';
import { track } from './firebase.js';
import { setupStrip } from './score-strip.js';

const $ = (id) => document.getElementById(id);

export const MASCOT = {
  // the end-of-game window shows the fox at up to 300px: the 560px copies keep it sharp on high-density screens
  win: '/assets/img/fox-trophy.webp',
  lose: '/assets/img/fox-shrug.webp',
  draw: '/assets/img/fox-three.webp'
};

export function setStatus(text, kind) {
  const el = $('status');
  el.textContent = text;
  el.className = 'status' + (kind ? ' ' + kind : '');
}

export function showResult(kind, text, sub) {
  // a game against the computer where hints were used says so (the record counts it as usual)
  $('result').hidden = false;
  $('result-img').src = MASCOT[kind];
  $('result-text').textContent = text;
  $('result-sub').textContent = sub || '';
  addHintCount($('result-sub'));
  $('result-sub').hidden = !$('result-sub').textContent;
  $('level-tip')?.remove();
  showLevelTip();
}
// "2 hints used." after the result's line, in its own span (so a translated page can translate it on its own)
export function addHintCount(el) {
  if (!hintsUsed || !el) return;
  const s = document.createElement('span');
  s.className = 'hints-used';
  s.textContent = (el.textContent ? ' ' : '') + (hintsUsed === 1 ? '1 hint used.' : hintsUsed + ' hints used.');
  el.appendChild(s);
}
// "Play again" in the result, for pages whose result box has no such button of its own.
export function playAgain(fn) {
  const box = $('result');
  if (!box || $('again')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'again';
  btn.className = 'btn btn-gold raised online-hide';
  btn.textContent = 'Play again';
  btn.addEventListener('click', () => fn());
  $('result-sub').after(btn);
}
export function hideResult() { $('result').hidden = true; }

export function setTurn(who) {
  $('row-you')?.classList.toggle('turn-you', who === 'you');
  $('row-cpu')?.classList.toggle('turn-cpu', who === 'cpu');
}

// Easy / Medium / Hard switch, remembered per game, with a line under it saying what each level is like.
// These describe a computer opponent; a game without one passes its own notes (the solitaires: what the level
// changes about the deal or the rules).
const LEVEL_NOTES = {
  easy: 'Easy: makes beginner mistakes',
  medium: 'Medium: plays solidly, sometimes misses a trick',
  hard: 'Hard: plays its best',
  expert: 'Expert: the Stockfish engine, very strong',   // Chess only
};
let currentLevel = null;   // the page's level getter, for the per-level record and the level tips below
export function levelSwitch(gameKey, onChange, notes = LEVEL_NOTES) {
  const key = 'bgs-' + gameKey + '-level';
  let level = store.get(key, 'medium');
  const buttons = [...document.querySelectorAll('[data-level]')];
  const group = buttons[0]?.closest('.seg');
  let note = null;
  if (group && !group.nextElementSibling?.classList.contains('level-note')) {
    note = document.createElement('p');
    note.className = 'level-note';
    if (group.hasAttribute('data-cpu-only')) note.setAttribute('data-cpu-only', '');
    group.after(note);
  }
  const paint = () => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === level)));
    if (note) note.textContent = notes[level] || '';
  };
  buttons.forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.level === level) return;
    // a level change that starts a new game asks first if a game is under way
    if (onChange && !(await confirmNewGame())) return;
    level = b.dataset.level;
    store.set(key, level);
    paint();
    if (onChange) onChange(level);
  }));
  paint();
  currentLevel = () => level;
  return currentLevel;
}

// After a run of results at one level, the result panel suggests the next level up (3 wins in a row) or down
// (5 losses in a row), with a button to switch.
// the levels in the order the page's switch shows them (Chess adds Expert after Hard)
const pageLevels = () => [...new Set([...document.querySelectorAll('[data-level]')].map((b) => b.dataset.level))];
const NAME = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };
let levelTip = null;   // { text, level } waiting for the result panel
function noteLevelResult(gameKey, result) {
  if (!currentLevel || document.body.classList.contains('ladder')) return;   // rated games keep their own level
  const level = currentLevel();
  const LEVELS = pageLevels();
  if (!LEVELS.includes(level) || !NAME[level]) return;
  // the record at each level (kept in this browser)
  const byKey = 'bgs-' + gameKey + '-by-level';
  const by = store.get(byKey, {});
  const r = by[level] || { w: 0, l: 0, d: 0 };
  if (result === 'win') r.w++; else if (result === 'lose') r.l++; else r.d++;
  by[level] = r;
  store.set(byKey, by);
  // so real players' win rates at each level can be seen (game = the record's key, e.g. 'chess', 'c4')
  track('level_result', { game: gameKey, level, result: result === 'win' || result === 'lose' ? result : 'draw' });
  // the current run at this level
  const runKey = 'bgs-' + gameKey + '-run';
  let run = store.get(runKey, null);
  if (!run || run.level !== level) run = { level, w: 0, l: 0 };
  if (result === 'win') { run.w++; run.l = 0; } else if (result === 'lose') { run.l++; run.w = 0; } else { run.w = 0; run.l = 0; }
  const i = LEVELS.indexOf(level);
  if (run.w >= 3 && i < LEVELS.length - 1) {
    levelTip = { text: 'Three wins in a row on ' + NAME[level] + '. Ready for ' + NAME[LEVELS[i + 1]] + '?', level: LEVELS[i + 1] };
    run = { level, w: 0, l: 0 };
  } else if (run.l >= 5 && i > 0) {
    levelTip = { text: 'A tough run on ' + NAME[level] + '. ' + NAME[LEVELS[i - 1]] + ' might be more fun.', level: LEVELS[i - 1] };
    run = { level, w: 0, l: 0 };
  }
  store.set(runKey, run);
  showLevelTip();
}
function showLevelTip() {
  const box = $('result');
  if (!levelTip || !box || box.hidden) return;
  const { text, level } = levelTip;
  levelTip = null;
  $('level-tip')?.remove();
  const p = document.createElement('p');
  p.id = 'level-tip';
  p.className = 'level-tip';
  const span = document.createElement('span');
  span.textContent = text;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-outline';
  btn.textContent = 'Try ' + NAME[level];
  btn.addEventListener('click', () => {
    p.remove();
    document.querySelector('[data-level="' + level + '"]')?.click();
    // games whose level switch doesn't start a new game by itself: start one
    setTimeout(() => { if (!$('result').hidden) ($('again') || $('new-game'))?.click(); }, 50);
  });
  p.append(span, ' ', btn);
  const again = $('again');
  if (again && again.parentElement === box) again.before(p); else box.append(p);
}

// Win / loss / draw record, remembered per game. { draws: false } for games that can't end in a draw (Go, Hex…).
export function record(gameKey, { draws = true } = {}) {
  const key = 'bgs-' + gameKey + '-score';
  const score = store.get(key, { w: 0, l: 0, d: 0 });
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const paint = () => {
    const el = $('record');
    if (el) el.textContent = plural(score.w, 'win', 'wins') + ' · ' + plural(score.l, 'loss', 'losses') + (draws ? ' · ' + plural(score.d, 'draw', 'draws') : '');
  };
  paint();
  // An account's saved record arrived after sign-in: show it.
  onProgressLoaded(() => { Object.assign(score, { w: 0, l: 0, d: 0 }, store.get(key, {})); paint(); });
  return {
    add(result) {
      if (result === 'win') score.w++;
      if (result === 'lose') score.l++;
      if (result === 'draw') score.d++;
      store.set(key, score);
      paint();
      noteLevelResult(gameKey, result);
    }
  };
}

// ---------- Show hint (Easy, against the computer) ----------
// A button beside Undo. shown(): whether hints are on offer (Easy, against the computer, not online).
// find(): the elements to light up for a good move, a message to show instead, or null when it isn't
// your turn. Hints don't change the record, but the result says how many were used.
let hintsUsed = 0;
export const hintCount = () => hintsUsed;
const HINT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1V16h5v-.1c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3z"/></svg>';
export function hintButton({ shown, find, label = 'Show hint', after }) {
  // it goes next to Undo, or next to `after` in a game without one
  const undo = after || $('undo');
  if (!undo || $('hint')) return { reset() {}, paint() {} };
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'hint';
  btn.className = (after ? 'btn btn-outline' : undo.className.replace(/\bonline-hide\b/, '').trim()) + ' online-hide';
  btn.innerHTML = (undo.classList.contains('tool-btn') ? HINT_ICON : '') + label;
  undo.after(btn);
  let lit = [], timer = 0;
  const unlight = () => { lit.forEach((el) => el.classList.remove('hinted')); lit = []; };
  const paint = () => { btn.hidden = !shown(); };
  document.addEventListener('click', (e) => { if (e.target.closest('[data-level], [data-opponent]')) setTimeout(paint); });
  btn.addEventListener('click', async () => {
    // find() may take a moment (a solver): say so, and ignore extra taps meanwhile
    let got = find();
    if (got && typeof got.then === 'function') {
      if (btn.disabled) return;
      btn.disabled = true; setStatus('Looking for a good move…', 'neutral');
      try { got = await got; } finally { btn.disabled = false; }
    }
    if (got == null) { setStatus('Hints are for your turn', 'neutral'); return; }
    // { els, say }: light the elements and say something other than the usual line
    let say = 'Hint: try the highlighted move';
    if (got && !Array.isArray(got) && typeof got === 'object') { say = got.say || say; got = got.els || got.say; }
    hintsUsed++;
    unlight(); clearTimeout(timer);
    if (typeof got === 'string') { setStatus(got, 'neutral'); return; }
    lit = got.filter(Boolean);
    lit.forEach((el) => el.classList.add('hinted'));
    // a lit card below the fold (a long column, a scrolled full-screen table) is brought into view
    if (lit[0] && lit[0].scrollIntoView) lit[0].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setStatus(say, 'neutral');
    timer = setTimeout(unlight, 3000);
  });
  setTimeout(paint);   // once the game script has set itself up
  return { reset() { hintsUsed = 0; unlight(); paint(); }, paint };
}

// ---------- "No more useful moves": a bar across the table with Undo and New game ----------
// show(text) puts it up; hide() takes it down. The buttons click the page's own Undo and New game.
export function stuckBar(area) {
  const bar = document.createElement('div');
  bar.className = 'stuck-bar';
  bar.setAttribute('role', 'alert');
  bar.hidden = true;
  bar.innerHTML = '<p></p><div><button type="button" class="btn btn-gold" data-u>Undo</button><button type="button" class="btn btn-outline" data-n>New game</button></div>';
  area.appendChild(bar);
  bar.querySelector('[data-u]').addEventListener('click', () => { const u = $('undo'); if (u) u.click(); });
  bar.querySelector('[data-n]').addEventListener('click', () => { const n = $('new-game'); if (n) n.click(); });
  bar.addEventListener('click', (e) => e.stopPropagation());
  return {
    show(text) { bar.querySelector('p').textContent = text; bar.hidden = false; bar.querySelector('[data-u]').disabled = !!($('undo') && $('undo').disabled); },
    hide() { bar.hidden = true; },
    get shown() { return !bar.hidden; }
  };
}

// ---------- Move list, and a replay once the game is over ----------
// A "Moves" box under the players card. set(names) shows the moves so far (call it after every move);
// end() offers the replay, stepping back and forward through the game: show(k) draws the position after
// k moves, and show(null) the game as it ended. reset() for a new game.
export function moveHistory({ show }) {
  const players = document.querySelector('[data-max-root] .panel .players');
  if (!players) return { set() {}, end() {}, reset() {}, replaying: () => false };
  const box = document.createElement('div');
  box.className = 'panel-box card mh';
  box.innerHTML = '<p class="seg-label" style="margin:0">Moves</p><ol class="cs-moves mh-list" aria-label="Moves so far"></ol>' +
    '<div class="mh-replay" hidden><p class="seg-label" style="margin:0">Replay</p><div class="mh-row">' +
    '<button type="button" class="tool-btn" data-mh="-1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Back</button>' +
    '<span class="mh-at" aria-live="polite"></span>' +
    '<button type="button" class="tool-btn" data-mh="1">Forward<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button></div></div>';
  players.after(box);
  const list = box.querySelector('ol'), bar = box.querySelector('.mh-replay'), atEl = box.querySelector('.mh-at');
  let names = [], at = null;   // at: the move being shown in the replay (null: not replaying)
  function paint() {
    let h = '';
    for (let k = 0; k < names.length; k += 2) {
      const cell = (j) => (names[j] == null ? '' : '<button type="button" class="mh-mv' + (at != null && j === at - 1 ? ' on' : '') + '" data-k="' + (j + 1) + '"' + (at == null ? ' tabindex="-1" disabled' : '') + '>' + names[j] + '</button>');
      h += '<li><span>' + (k / 2 + 1) + '.</span> ' + cell(k) + ' ' + cell(k + 1) + '</li>';
    }
    list.innerHTML = h;
    if (at == null) list.scrollTop = list.scrollHeight;
    else list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    bar.hidden = at == null;
    if (at != null) {
      atEl.textContent = at === 0 ? 'Start' : 'Move ' + at + ' of ' + names.length;
      bar.querySelector('[data-mh="-1"]').disabled = at === 0;
      bar.querySelector('[data-mh="1"]').disabled = at === names.length;
    }
  }
  const go = (k) => { at = Math.max(0, Math.min(names.length, k)); paint(); show(at === names.length ? null : at); };
  bar.addEventListener('click', (e) => { const b = e.target.closest('[data-mh]'); if (b) go(at + Number(b.dataset.mh)); });
  list.addEventListener('click', (e) => { const b = e.target.closest('.mh-mv'); if (b && at != null) go(Number(b.dataset.k)); });
  box.addEventListener('keydown', (e) => { if (at != null && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); go(at + (e.key === 'ArrowLeft' ? -1 : 1)); } });
  return {
    set(next) { if (at != null) return; if (next.length !== names.length || next.some((x, k) => x !== names[k])) { names = next.slice(); paint(); } },
    end() { if (names.length) { at = names.length; paint(); } },
    reset() { const was = at != null; at = null; names = []; paint(); if (was) show(null); },
    replaying: () => at != null && at !== names.length
  };
}

// ---------- Resume a saved game, or start a new one ----------
// A card over the board, which shows the saved game behind it: "Resume your game? Computer, Medium, you
// play black" with Resume game / New game. Resolves true to resume.
export const modeName = (friend, level, extra = '') => (friend ? '2 players' : 'Computer, ' + level[0].toUpperCase() + level.slice(1) + (extra ? ', ' + extra : ''));
// A question in a card over the board (the style of the Resume card). Resolves true for the first button.
let closeMaxMenu = () => {};   // set by setupMaximise
export function askCard({ title, text, detail = '', yes, no, focusNo = false, closeOn = null }) {
  return new Promise((done) => {
    // over the board (Solitaire has no board column: over its whole table)
    const col = document.querySelector('[data-max-root] .board-col') || document.querySelector('[data-max-root]');
    if (!col) return done(true);
    closeMaxMenu();   // in full screen the menu would cover the question on a phone
    if (getComputedStyle(col).position === 'static') col.style.position = 'relative';
    const card = document.createElement('div');
    card.className = 'resume-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', title);
    card.innerHTML = '<div class="card"><p class="big"></p><p class="text-2"><span></span>' + (detail ? '<br><b></b>' : '') + '</p>' +
      '<div class="resume-btns"><button type="button" class="btn btn-gold raised" data-r="1"></button><button type="button" class="btn btn-outline" data-r="0"></button></div></div>';
    card.querySelector('.big').textContent = title;
    card.querySelector('.text-2 span').textContent = text;
    if (detail) card.querySelector('b').textContent = detail;
    card.querySelector('[data-r="1"]').textContent = yes;
    card.querySelector('[data-r="0"]').textContent = no;
    col.appendChild(card);
    card.querySelector(focusNo ? '[data-r="0"]' : '[data-r="1"]').focus({ preventScroll: true });
    // the question must be on screen even when the page is scrolled away from the board (a setting under it)
    card.firstElementChild.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const close = (ok) => { card.remove(); document.removeEventListener('click', other, true); document.removeEventListener('keydown', esc); done(ok); };
    card.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) close(b.dataset.r === '1'); });
    const esc = (e) => { if (e.key === 'Escape') close(false); };
    document.addEventListener('keydown', esc);
    const other = (e) => { if (closeOn && e.target.closest(closeOn)) setTimeout(() => close(false)); };
    document.addEventListener('click', other, true);
  });
}
let resuming = false;
// level: changing the level starts a new game here, so it answers "New game" too
export function askResume(what, { level = false } = {}) {
  resuming = true;
  // choosing another opponent, side or board, or New game, answers "New game"
  return askCard({ title: 'Welcome back', text: 'Resume your game?', detail: what, yes: 'Resume game', no: 'New game',
    closeOn: '[data-opponent], [data-side], [data-hsize], [data-dsize], [data-hswap], #new-game' + (level ? ', [data-level]' : '') })
    .then((ok) => { resuming = false; return ok; });
}

// ---------- Changing a setting mid-game ----------
// A game tells game-ui whether it's under way (a move made, not finished); a setting that would start a new
// game then asks first. Cancel keeps the game and the setting as they were.
// Card games also pass { note, onAbandon }: the note says how a game left unfinished counts in the record
// ("It will count as a loss."), and onAbandon() records it once the player says yes. So the record can't be
// improved by starting again from a losing position.
let inProgress = () => false, abandon = { note: '', onAbandon: null };
export function gameInProgress(fn, { note = '', onAbandon = null } = {}) { inProgress = fn; abandon = { note, onAbandon }; }
export async function confirmNewGame() {
  let busy = false;
  try { busy = !resuming && !!inProgress(); } catch (e) { busy = false; }
  if (!busy) return true;
  const ok = await askCard({ title: 'Start a new game?', text: 'Your current game will be lost.' + (abandon.note ? ' ' + abandon.note : ''), yes: 'New game', no: 'Cancel', focusNo: true });
  if (ok && abandon.onAbandon) abandon.onAbandon();
  return ok;
}

// ---------- Tap to confirm (boards with small points: Hex, Dots and Boxes, Five in a Row) ----------
// With it on, the first tap shows where your stone or line would go and the second tap on the same spot
// places it. Until you choose, it's on for touch screens when large() says the board is a big one (11×11 Hex,
// 6×6 Dots and Boxes, 15×15 Five in a Row) and off otherwise; your choice is remembered (bgs-tap-confirm).
const CONFIRM_KEY = 'bgs-tap-confirm';
export function tapConfirm({ large = () => true } = {}) {
  const panel = document.querySelector('[data-max-root] .panel');
  const chosen = () => store.get(CONFIRM_KEY, null);
  const isOn = () => (chosen() ? chosen() === 'on' : matchMedia('(pointer: coarse)').matches && large());
  let pending = null, shown = null;
  const clear = () => { if (shown) shown.classList.remove('preview', 'pv1', 'pv2'); pending = null; shown = null; };
  if (panel && !panel.querySelector('[data-confirm]')) {
    const segs = panel.querySelectorAll(':scope > .seg, :scope > div > .seg');
    const after = segs[segs.length - 1];
    const label = document.createElement('p');
    label.className = 'seg-label';
    label.textContent = 'Tap to confirm';
    const seg = document.createElement('div');
    seg.className = 'seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Tap to confirm: tap once to preview, again to place');
    seg.innerHTML = '<button type="button" data-confirm="off">Off</button><button type="button" data-confirm="on">On</button>';
    const paint = () => seg.querySelectorAll('[data-confirm]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.confirm === 'on') === isOn())));
    seg.addEventListener('click', (e) => { const b = e.target.closest('[data-confirm]'); if (!b) return; store.set(CONFIRM_KEY, b.dataset.confirm); clear(); paint(); });
    // a change of board size can change the default
    document.addEventListener('click', (e) => { if (e.target.closest('[data-hsize], [data-dsize]')) setTimeout(paint); });
    setTimeout(paint);   // once the game script has set up its board size
    if (after) { after.after(seg); after.after(label); }
  }
  return {
    // true: place now. false: this tap only showed the preview on `el`, for player `who` (1 or 2)
    ok(id, el, who) {
      if (!isOn() || pending === id) { clear(); return true; }
      clear();
      pending = id; shown = el;
      if (el) el.classList.add('preview', 'pv' + who);
      setStatus('Tap again to place it there', '');
      return false;
    },
    clear
  };
}

// ---------- Captured pieces, under each player (as on the Chess page) ----------
// el: <div class="pc-cap">; n pieces of the colour `cls` ('ck-gold', 'ck-black', 'nm-black', 'nm-white').
export function showCaptures(el, n, cls, label) {
  if (!el) return;
  const html = ('<i class="' + cls + '"></i>').repeat(Math.max(0, n));
  if (el.innerHTML !== html) el.innerHTML = html;
  el.setAttribute('aria-label', label + ': ' + n);
}

// ---------- Opponent: the computer, or a friend on this device ----------
// Markup: <div class="seg" data-opponent-switch><button data-opponent="cpu">…</button><button data-opponent="friend">…</button></div>
// Elements with data-cpu-only are hidden in 2-player mode; [data-name="p1"] / [data-name="p2"] get the players' names.
export function opponentSwitch(gameKey, onChange, names = {}) {
  const key = 'bgs-' + gameKey + '-opp';
  let mode = store.get(key, 'cpu') === 'friend' ? 'friend' : 'cpu';
  const buttons = [...document.querySelectorAll('[data-opponent]')];
  const label = {
    cpu: { p1: names.you || 'You', p2: names.cpu || 'Computer' },
    friend: { p1: names.p1 || 'Player 1', p2: names.p2 || 'Player 2' }
  };
  const paint = () => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.opponent === mode)));
    document.body.classList.toggle('vs-friend', mode === 'friend');
    document.querySelectorAll('[data-cpu-only]').forEach((el) => { el.hidden = mode === 'friend'; });
    document.querySelectorAll('[data-friend-only]').forEach((el) => { el.hidden = mode !== 'friend'; });
    document.querySelectorAll('[data-name]').forEach((el) => { el.textContent = label[mode][el.dataset.name] || el.textContent; });
  };
  buttons.forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.opponent === mode) return;
    if (onChange && !(await confirmNewGame())) return;
    mode = b.dataset.opponent === 'friend' ? 'friend' : 'cpu';
    store.set(key, mode);
    paint();
    if (onChange) onChange(mode);
  }));
  paint();
  return () => mode;
}

// ---------- Your side, or who moves first, against the computer ----------
// Markup as on the Chess page: <div class="seg" data-cpu-only><button data-side="…">…</button>…</div>. Remembered
// per game; changing it calls onChange, which starts a new game. `values` are the buttons' data-side values.
// A page without the switch (the translated pages, until they get one) always plays the default.
export function sideSwitch(gameKey, values, onChange, def = values[0]) {
  const key = 'bgs-' + gameKey + '-side';
  const buttons = [...document.querySelectorAll('[data-side]')];
  if (!buttons.length) return () => def;
  let side = store.get(key, def);
  if (!values.includes(side)) side = def;
  const paint = () => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.side === side)));
  buttons.forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.side === side) return;
    if (onChange && !(await confirmNewGame())) return;
    side = b.dataset.side;
    store.set(key, side);
    paint();
    if (onChange) onChange(side);
  }));
  paint();
  return () => side;
}
// For a First / Second / Random switch: does the person move first in this game?
export const movesFirst = (choice) => (choice === 'random' ? Math.random() < 0.5 : choice !== 'second');

// ---------- Move animations ----------
// Sitewide Animation speed (Off / Normal / Fast), remembered between visits. site.js copies it to <html data-anim>,
// which turns off the boards' CSS animations too. Off, or the system's reduced-motion setting, skips them.
const ANIM_KEY = 'bgs-anim';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
export const animSpeed = () => { const s = store.get(ANIM_KEY, 'normal'); return ['off', 'fast'].includes(s) ? s : 'normal'; };
// How long one animation step takes now, in ms (0: don't animate)
export function animMs(ms) {
  const s = animSpeed();
  if (s === 'off' || reducedMotion.matches) return 0;
  return s === 'fast' ? Math.round(ms * 0.5) : ms;
}
const running = new Set();
function follow(a) {
  running.add(a);
  return a.finished.catch(() => {}).then(() => { running.delete(a); });
}
// Stop every move animation at once (New game, Undo): elements jump to where they're drawn.
export function stopAnimations() { [...running].forEach((a) => a.cancel()); running.clear(); }
export const animating = () => running.size > 0;
const centre = (x) => {
  if (x && typeof x.getBoundingClientRect === 'function') { const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  return x;
};
// SVG shapes grow and shrink about their own centre
const prep = (el) => { if (el && el.ownerSVGElement) { el.style.transformBox = 'fill-box'; el.style.transformOrigin = 'center'; } return el; };
// screen pixels → the element's own units (SVG pieces are moved in the board's coordinates)
const unit = (el) => (el instanceof SVGElement && el.ownerSVGElement ? el.ownerSVGElement.getScreenCTM().a || 1 : 1);
// Slide `el` from where it is now through `points` (cells or {x, y} screen points), `step` ms per leg.
// `weights` (one per leg) makes some legs longer, e.g. a king flying several squares.
// `scale`: screen pixels per CSS pixel where `el` is drawn, for a board enlarged with CSS zoom (Mancala in full
// screen); left out, it is 1 for HTML and the SVG's own scale.
// The element stays at the last point (the caller then redraws the board with the move made).
export function slide(el, points, step = 220, weights = null, scale = null) {
  const ms = animMs(step);
  if (!ms || !el || !points.length) return Promise.resolve();
  const c0 = centre(el), k = scale || unit(el);
  const w = weights || points.map(() => 1), total = w.reduce((a, b) => a + b, 0);
  let done = 0;
  const frames = [{ transform: 'translate(0, 0)', offset: 0 }].concat(points.map((pt, n) => {
    const c = centre(pt);
    done += w[n];
    return { transform: 'translate(' + ((c.x - c0.x) / k).toFixed(2) + 'px, ' + ((c.y - c0.y) / k).toFixed(2) + 'px)', offset: done / total };
  }));
  // draw it above the rest of the board: inside an SVG board, move it to the end; otherwise raise it and its cell
  const raised = el.ownerSVGElement ? [] : [el, el.parentElement].filter(Boolean);
  if (el.ownerSVGElement) el.parentNode.appendChild(el);
  const prev = raised.map((x) => [x.style.zIndex, x.style.position]);
  raised.forEach((x) => { x.style.zIndex = '5'; if (getComputedStyle(x).position === 'static') x.style.position = 'relative'; });
  const a = el.animate(frames, { duration: ms * total, easing: points.length > 1 ? 'linear' : 'ease-in-out', fill: 'forwards' });
  return follow(a).then(() => raised.forEach((x, k) => { [x.style.zIndex, x.style.position] = prev[k]; }));
}
// Slide `el` (already drawn at its new place) in from `from` (a cell, or a list of cells it passed through):
// for boards that redraw first, like the lesson boards.
export function slideIn(el, from, step = 220) {
  const ms = animMs(step);
  const path = Array.isArray(from) ? from : [from];
  if (!ms || !el || !path.length || !path[0]) return Promise.resolve();
  const c0 = centre(el), k = unit(el);
  const at = (x) => { const c = centre(x); return { transform: 'translate(' + ((c.x - c0.x) / k).toFixed(2) + 'px, ' + ((c.y - c0.y) / k).toFixed(2) + 'px)' }; };
  const a = el.animate(path.map(at).concat({ transform: 'translate(0, 0)' }), { duration: ms * path.length, easing: path.length > 1 ? 'linear' : 'ease-in-out' });
  return follow(a);
}
// Fade an element out (a captured piece), leaving it invisible until the board is redrawn.
export function fadeOut(el, step = 200, after = 0) {
  const ms = animMs(step);
  if (!ms || !el) return Promise.resolve();
  prep(el);
  return follow(el.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.6)' }], { duration: ms, delay: animMs(after), easing: 'ease-in', fill: 'forwards' }));
}
// A piece or stone appearing where it was placed.
export function popIn(el, step = 200) {
  const ms = animMs(step);
  if (!ms || !el) return Promise.resolve();
  prep(el);
  return follow(el.animate([{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1.08)', offset: 0.7 }, { opacity: 1, transform: 'scale(1)' }], { duration: ms, easing: 'ease-out' }));
}
// Light up `els` one after another (a winning line): each gets a short pulse, `step` ms apart.
export function lightUp(els, step = 90) {
  const ms = animMs(step);
  if (!ms) return Promise.resolve();
  return Promise.all(els.map((el, k) => el && follow(prep(el).animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)', filter: 'brightness(1.35)' }, { transform: 'scale(1)' }], { duration: Math.max(ms * 3, 240), delay: k * ms, easing: 'ease-out' }))));
}
// Draw an SVG line in (Dots and Boxes) and fade a shape in (a claimed box).
export function drawIn(el, step = 200) {
  const ms = animMs(step);
  if (!ms || !el || !el.getTotalLength) return Promise.resolve();
  const len = el.getTotalLength();
  return follow(el.animate([{ strokeDasharray: len + ' ' + len, strokeDashoffset: len }, { strokeDasharray: len + ' ' + len, strokeDashoffset: 0 }], { duration: ms, easing: 'ease-out' }));
}
export function fadeIn(el, step = 220) {
  const ms = animMs(step);
  if (!ms || !el) return Promise.resolve();
  return follow(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'ease-out' }));
}
export const pause = (ms) => new Promise((r) => setTimeout(r, animMs(ms)));
// Drop the animations on these elements (a board that reuses its cells, once the move is drawn)
export function settle(els) { els.forEach((el) => el && el.getAnimations().forEach((x) => x.cancel())); }
// Moves play one after another, so one that arrives mid-animation (an online move, the computer's reply)
// waits its turn. run(show, make): once earlier moves are done, show(live) animates the move on the board as
// drawn (return false to drop it), then make(result) makes it, with busy() already false so the board it
// draws lets the next player move. live() turns false when reset() is called (New game, Undo): a move cut
// short isn't made. reset() also stops the animations.
export function moveQueue() {
  let chain = Promise.resolve(), gen = 0, waiting = 0;
  return {
    run(show, make) {
      const g = gen, live = () => g === gen;
      waiting++;
      let counted = true;
      const done = () => { if (counted) { counted = false; waiting--; } };
      chain = chain.then(async () => {
        if (!live()) return done();
        const v = await show(live);
        done();
        if (live() && v !== false && make) make(v);
      }).catch((e) => { done(); console.error(e); });
      return chain;
    },
    reset() { gen++; stopAnimations(); },
    busy: () => waiting > 0
  };
}

// The Animation speed switch, added under the other controls on game pages that use these animations.
export function animationSwitch() {
  const panel = document.querySelector('[data-max-root] .panel');
  if (!panel || panel.querySelector('[data-anim]')) return;
  const segs = panel.querySelectorAll(':scope > .seg, :scope > div > .seg');
  const after = segs.length ? segs[segs.length - 1] : null;
  const label = document.createElement('p');
  label.className = 'seg-label';
  label.textContent = 'Animation speed';
  const seg = document.createElement('div');
  seg.className = 'seg';
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Animation speed');
  seg.innerHTML = '<button type="button" data-anim="off">Off</button><button type="button" data-anim="normal">Normal</button><button type="button" data-anim="fast">Fast</button>';
  const paint = () => seg.querySelectorAll('[data-anim]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.anim === animSpeed())));
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-anim]');
    if (!b) return;
    store.set(ANIM_KEY, b.dataset.anim);
    document.documentElement.dataset.anim = b.dataset.anim;
    if (b.dataset.anim === 'off') stopAnimations();
    paint();
  });
  paint();
  // below the last switch, and below the level's note when that's the last switch
  const anchor = after && after.nextElementSibling?.classList.contains('level-note') ? after.nextElementSibling : after;
  if (anchor) { anchor.after(seg); anchor.after(label); } else { const ng = panel.querySelector('#new-game'); panel.insertBefore(label, ng); panel.insertBefore(seg, ng); }
}

// ---------- Rules: a button at the top that goes to How to play (in full screen, a pop-up) ----------
const RULES_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5M8 7h8M8 11h6"/></svg>';
function guideHeading() { return document.getElementById('guide-h'); }
// The rules: the How to play section, up to the next heading
function rulesNodes() {
  const h = guideHeading();
  if (!h) return [];
  const out = [h];
  // up to the tips or the FAQ (some pages have a section of their own between, such as playing online)
  for (let n = h.nextElementSibling; n && !(n.tagName === 'H2' && /tips|faq|guide/i.test(n.textContent)); n = n.nextElementSibling) out.push(n);
  return out;
}
function openRulesDialog() {
  let dlg = document.getElementById('rules-dlg');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'rules-dlg';
    dlg.className = 'rules-dlg';
    dlg.setAttribute('aria-labelledby', 'rules-dlg-h');
    dlg.innerHTML = '<div class="rules-dlg-in"><button type="button" class="icon-btn rules-close" aria-label="Close the rules"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button><div class="rules-body"></div></div>';
    dlg.querySelector('.rules-close').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    // inside the full-screen layer, so it shows above the board
    (document.querySelector('[data-max-root]') || document.body).appendChild(dlg);
  }
  const body = dlg.querySelector('.rules-body');
  body.textContent = '';
  rulesNodes().forEach((n, i) => { const c = n.cloneNode(true); c.removeAttribute('id'); if (i === 0) c.id = 'rules-dlg-h'; body.appendChild(c); });
  dlg.showModal();
  body.scrollTop = 0;
}
export function showRules() {
  if (document.body.classList.contains('maxed')) return openRulesDialog();
  const h = guideHeading();
  if (!h) return;
  h.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  h.setAttribute('tabindex', '-1');
  h.focus({ preventScroll: true });
}
function setupRules() {
  const right = document.querySelector('[data-max-root] .head-right');
  if (!right || !guideHeading() || document.getElementById('rules-btn')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'rules-btn';
  b.className = 'icon-btn rules-btn';
  b.innerHTML = RULES_ICON + '<span>Rules</span>';
  b.setAttribute('aria-label', 'Rules: how to play');
  b.title = 'How to play';
  b.addEventListener('click', showRules);
  right.insertBefore(b, right.firstChild);
}
setupRules();

// ---------- Full screen: the board fills the screen ----------
// The page's own header, side panel and hints go away, and the rest of the screen is the dark table colour.
// A small menu in the corner holds New game, Undo, Hint, Rules, sound and the game's settings (the side panel).
const MAX_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const MIN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
const MENU_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';

function setupMaximise() {
  const right = document.querySelector('[data-max-root] .head-right');
  if (!right || document.getElementById('max-btn')) return;
  const root = document.querySelector('[data-max-root]');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'max-btn';
  btn.className = 'icon-btn';
  const isOn = () => document.body.classList.contains('maxed');
  const paint = () => {
    btn.innerHTML = isOn() ? MIN_ICON : MAX_ICON;
    btn.setAttribute('aria-label', isOn() ? 'Exit full screen' : 'Full screen');
    btn.title = isOn() ? 'Exit full screen (Esc)' : 'Full screen';
  };
  // the corner controls, shown only in full screen: the menu and a way out
  const fab = document.createElement('div');
  fab.className = 'max-fab';
  fab.innerHTML = '<button type="button" class="icon-btn" id="max-menu-btn" aria-expanded="false" aria-controls="max-menu" aria-label="Menu" title="Menu">' + MENU_ICON + '</button>' +
    '<button type="button" class="icon-btn" id="max-exit" aria-label="Exit full screen" title="Exit full screen (Esc)">' + MIN_ICON + '</button>';
  document.body.appendChild(fab);
  // the menu: shortcuts to the game's own buttons, then its side panel (scores and settings)
  const panel = root.querySelector('.panel');
  const menu = document.createElement('div');
  menu.className = 'max-menu';
  menu.id = 'max-menu';
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', 'Game menu');
  const proxies = [['new-game', 'New game', true], ['undo', 'Undo'], ['hint', 'Hint']];
  menu.innerHTML = '<div class="max-menu-acts"></div>';
  const acts = menu.querySelector('.max-menu-acts');
  const proxyBtns = proxies.map(([id, label, gold]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn ' + (gold ? 'btn-gold' : 'btn-outline');
    b.textContent = label;
    b.dataset.for = id;
    b.addEventListener('click', () => { closeMenu(); document.getElementById(id)?.click(); });
    acts.appendChild(b);
    return b;
  });
  const rulesB = document.createElement('button');
  rulesB.type = 'button'; rulesB.className = 'btn btn-outline'; rulesB.textContent = 'Rules';
  rulesB.addEventListener('click', () => { closeMenu(); openRulesDialog(); });
  if (guideHeading()) acts.appendChild(rulesB);
  const soundSrc = document.querySelector('[data-sound-toggle]');
  if (soundSrc) {
    const sb = document.createElement('button');
    sb.type = 'button'; sb.className = 'btn btn-outline'; sb.id = 'max-sound';
    const paintSound = () => { sb.textContent = 'Sound: ' + (soundSrc.getAttribute('aria-pressed') === 'false' ? 'off' : 'on'); };
    sb.addEventListener('click', () => { soundSrc.click(); paintSound(); });
    acts.appendChild(sb);
    menu._paintSound = paintSound;
  }
  document.body.appendChild(menu);
  const menuBtn = fab.querySelector('#max-menu-btn');
  const openMenu = () => {
    // only the shortcuts that this game has, and can use right now
    proxyBtns.forEach((b) => { const src = document.getElementById(b.dataset.for); b.hidden = !src || src.hidden || !!src.closest('[hidden]'); b.disabled = !!(src && src.disabled); });
    menu._paintSound?.();
    document.body.classList.add('max-menu-open');
    document.body.style.setProperty('--max-menu-h', menu.offsetHeight + 'px');   // the side panel sits under the shortcuts
    menuBtn.setAttribute('aria-expanded', 'true');
    (acts.querySelector('button:not([hidden]):not(:disabled)') || menuBtn).focus();
  };
  const closeMenu = () => { document.body.classList.remove('max-menu-open'); menuBtn.setAttribute('aria-expanded', 'false'); };
  closeMaxMenu = closeMenu;
  menuBtn.addEventListener('click', () => (document.body.classList.contains('max-menu-open') ? closeMenu() : openMenu()));
  fab.querySelector('#max-exit').addEventListener('click', () => btn.click());
  // a tap outside the menu closes it
  document.addEventListener('click', (e) => {
    if (!document.body.classList.contains('max-menu-open')) return;
    if (e.target.closest('.max-menu, .panel, .sol-options, .max-fab, dialog, .resume-card')) return;
    closeMenu();
  });
  // Boards that stretch with their width already fill the screen through CSS. Everything else (card tables,
  // dice felts, word games) has a natural size, so it is scaled up as a whole until it fills the height or
  // the width. Scaling uses CSS zoom, which keeps clicks and layout exact.
  const col = root.querySelector('.board-col');
  const head = col && col.querySelector('.board-head');
  const clearFit = () => {
    if (!col) return;
    for (const k of ['zoom', 'width', 'flex']) col.style[k] = '';
    if (head) for (const k of ['zoom', 'width', 'marginLeft']) head.style[k] = '';
  };
  // the status keeps its normal size whatever the scale; on a phone it also keeps the whole width of the screen
  const headFit = (z, w) => {
    if (!head) return;
    const cs = getComputedStyle(root), full = root.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const wide = innerWidth <= 600 ? Math.max(full, w * z) : w * z;
    head.style.zoom = 1 / z; head.style.width = wide + 'px'; head.style.marginLeft = (w * z - wide) / 2 + 'px';
  };
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
  let fitRun = 0;
  let scaled = false;   // the table is scaled as a whole (not a board that stretches by itself)
  const fit = async () => {
    if (!col) return;
    const run = ++fitRun;
    clearFit();
    if (!isOn()) return;
    const cs = getComputedStyle(root);
    const pad = (k) => parseFloat(cs[k]) || 0;
    const availW = () => root.clientWidth - pad('paddingLeft') - pad('paddingRight');
    const availH = () => root.clientHeight - pad('paddingTop') - pad('paddingBottom');
    // the width that counts is the board's own (a board can be narrower than its column)
    const measure = () => {
      const r = col.getBoundingClientRect();
      const kids = [...col.children].filter((c) => c !== head && c.offsetParent !== null);
      const w = Math.min(r.width, Math.max(1, ...kids.map((c) => c.getBoundingClientRect().width)));
      // the status line keeps its own size (it isn't scaled), so only the rest of the column is
      const hh = head ? head.getBoundingClientRect().height : 0;
      const z = Math.min(availW() / w, (availH() - hh - 4) / Math.max(1, r.height - hh), 2.4);
      return { w, h: r.height, z, fill: (r.height * z) / availH() };
    };
    let best = measure();
    if (!best.w || !best.h) return;
    // A table that only got wider (cards and dice keep their size) fills more when scaled up from a narrower start.
    if (best.fill < 0.8) {
      for (const w of [760, 660, 560]) {
        if (w >= best.w - 20) continue;
        col.style.flex = '0 0 auto'; col.style.width = w + 'px';
        window.dispatchEvent(new Event('resize'));
        await frame();
        if (run !== fitRun) return;
        const m = measure();
        if (m.fill > best.fill + 0.04) best = m;
      }
      col.style.width = best.w + 'px';
      window.dispatchEvent(new Event('resize'));
      await frame();
      if (run !== fitRun) return;
      best = measure();
    }
    // Already fills its space, or is far too tall to shrink without becoming tiny: leave it to scroll. A board a
    // little too tall (Minesweeper, Tile Match on a wide screen) is scaled down to fit.
    if ((best.z > 0.985 && best.z < 1.06) || best.z < 0.6) { scaled = false; col.style.flex = ''; window.dispatchEvent(new Event('resize')); return; }
    col.style.flex = '0 0 auto';
    col.style.width = best.w + 'px';
    col.style.zoom = best.z;
    scaled = true;
    headFit(best.z, best.w);
    // games that fit long columns into the space left re-measure it at the new scale
    window.dispatchEvent(new Event('resize'));
  };
  let fitTimer = 0;
  const refit = () => { clearTimeout(fitTimer); fitTimer = setTimeout(async () => { fitting = true; await fit(); fitting = false; keepSoon(); }, 60); };
  // The table can grow while you play (a long column of cards, a longer ladder, a message, a row of buttons):
  // scale it down until it fits again, and back up once there's clearly more room. Only the scale changes, so
  // nothing jumps to a new layout.
  let fitting = false, keepTimer = 0;
  const keepSoon = () => { clearTimeout(keepTimer); keepTimer = setTimeout(keepFit, 70); };
  const keepFit = () => {
    if (!isOn() || fitting || !col) return;
    const cs = getComputedStyle(root), room = root.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const r = col.getBoundingClientRect(), hh = head ? head.getBoundingClientRect().height : 0;
    const z = Number(col.style.zoom) || 1, body = Math.max(1, r.height - hh);
    const over = root.scrollHeight - root.clientHeight;
    let to = z * (room - hh - 4) / (over > 2 ? Math.max(body, room - hh + over) : body);
    if (over > 2) { if (to < 0.55) return; } // far too tall to shrink: it scrolls
    else {
      to = Math.min(to, scaled ? Math.min(2.4, z * (root.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / r.width) : 1);
      if (to < z * 1.12) return;
    }
    if (Math.abs(to - z) < 0.004) return;
    const w = r.width / z;
    col.style.flex = '0 0 auto'; col.style.width = w + 'px'; col.style.zoom = to;
    headFit(to, w);
    window.dispatchEvent(new Event('resize'));   // games that fit their columns to the space measure again
    keepSoon();
  };
  if (col && window.ResizeObserver) { const ro = new ResizeObserver(() => { if (isOn()) keepSoon(); }); ro.observe(col); [...col.children].forEach((c) => ro.observe(c)); }
  window.addEventListener('endbar', () => { if (isOn()) refit(); });
  // full screen is played on the dark table colours, whichever theme the page uses; the theme comes back after
  let wasLight = false;
  const set = (on) => {
    clearFit();
    closeMenu();
    if (on) { wasLight = document.documentElement.dataset.theme === 'light'; delete document.documentElement.dataset.theme; }
    else if (wasLight) document.documentElement.dataset.theme = 'light';
    document.body.classList.toggle('maxed', on);
    paint();
    window.dispatchEvent(new Event('resize')); // games that size themselves to their space re-measure
    refit();
    if (on) fab.querySelector('#max-menu-btn').focus({ preventScroll: true });
    else btn.focus({ preventScroll: true });
  };
  window.addEventListener('resize', (e) => { if (isOn() && e.isTrusted) { clearFit(); refit(); } });
  btn.addEventListener('click', async () => {
    const on = !isOn();
    set(on);
    try {
      const doc = document.documentElement;
      if (on && doc.requestFullscreen && !document.fullscreenElement) await doc.requestFullscreen({ navigationUI: 'hide' });
      else if (!on && document.fullscreenElement) await document.exitFullscreen();
    } catch (e) { /* full screen not allowed here (e.g. iPhone): the page still fills the window */ }
  });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && isOn()) set(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOn() || document.querySelector('dialog[open]')) return;
    if (document.body.classList.contains('max-menu-open')) { closeMenu(); menuBtn.focus(); return; }
    if (!document.fullscreenElement) set(false);
  });
  paint();
  right.insertBefore(btn, right.querySelector('[data-sound-toggle]'));
}
setupStrip();
setupMaximise();

// ---------- Boards that fit the screen height (pages with data-fit-height, see site.css) ----------
// Works out how much height is left for the board under the header and status line (and above the phone tab bar),
// so the board never runs off the bottom of the screen and the status and the computer's reply stay in view.
function setupFitHeight() {
  const root = document.querySelector('[data-fit-height]');
  const el = root && root.querySelector('.board-col > .board-head + *');
  if (!el) return;
  const fit = () => {
    if (document.body.classList.contains('maxed')) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const bar = document.querySelector('.tabbar');
    const below = bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().height : 0;
    root.style.setProperty('--fit-h', Math.max(0, Math.floor(window.innerHeight - top - below - 12)) + 'px');
  };
  fit();
  window.addEventListener('resize', fit);
  window.addEventListener('load', fit);
}
setupFitHeight();

// ---------- The end-of-game panel comes into view ----------
// Every game shows #result (Solitaire inside #sol-result) at the end. When it appears it is scrolled into view
// (it can sit under the board, out of sight) and Play again takes the focus, so keyboard and screen-reader
// players land on it without hunting for it.
function watchResult() {
  const result = $('result');
  if (!result) return;
  const shown = () => !result.hidden && !result.closest('[hidden]');
  let was = shown();
  const check = () => {
    const now = shown();
    if (now && !was) {
      requestAnimationFrame(() => {
        result.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        const again = $('again');
        if (again && !again.hidden && !again.closest('[hidden]')) again.focus({ preventScroll: true });
      });
    }
    was = now;
  };
  const mo = new MutationObserver(check);
  for (let el = result; el && el !== document.body; el = el.parentElement) mo.observe(el, { attributes: true, attributeFilter: ['hidden'] });
}
watchResult();
