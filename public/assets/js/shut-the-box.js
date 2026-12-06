// Shut the Box: roll two dice, then shut tiles that add up to the roll. Shut all nine to win.
import { store } from './site.js';
import { setStatus, MASCOT, gameInProgress, confirmNewGame } from './game-ui.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { soloRecord, shake } from './solo.js';
import { makeDie, paintDie, tumble, d6 } from './dice-ui.js';

const $ = (id) => document.getElementById(id);
const LOW = 'bgs-box9-low';
const SAVE = 'bgs-box9-game';
const rec = soloRecord('bgs-box9-stats', { onPaint: paintRecord });
const dice = [makeDie($('sb-dice')), makeDie($('sb-dice'))];
const tiles = [...document.querySelectorAll('.sb-tile')];

// undo: the open tiles before the last shut, until the next roll
let open, roll, picked, vals, over, busy, started, undo;

// Can some set of open tiles add up to n?
function canMake(n, from = open) {
  const nums = [...from];
  const go = (i, left) => left === 0 || (i < nums.length && left > 0 && (go(i + 1, left - nums[i]) || go(i + 1, left)));
  return go(0, n);
}
const sum = (s) => [...s].reduce((a, b) => a + b, 0);
const oneDieOk = () => !open.has(7) && !open.has(8) && !open.has(9);

function render() {
  tiles.forEach((t) => {
    const n = Number(t.dataset.n);
    t.classList.toggle('shut', !open.has(n));
    t.classList.toggle('pick', picked.has(n));
    t.disabled = over || busy || !roll || !open.has(n);
    t.setAttribute('aria-pressed', String(picked.has(n)));
    t.setAttribute('aria-label', 'Tile ' + n + (open.has(n) ? (picked.has(n) ? ', picked' : ', open') : ', shut'));
  });
  dice.forEach((d, i) => { paintDie(d, vals[i]); d.hidden = i === 1 && vals.length < 2; });
  // Roll stays focusable while a roll is waiting to be used, so keyboard players keep their place
  $('sb-roll').disabled = over;
  $('sb-roll').setAttribute('aria-disabled', String(busy || !!roll));
  $('sb-one').disabled = over || busy || !!roll || !oneDieOk();
  $('sb-undo').disabled = over || busy || !undo;
  $('sb-roll-total').textContent = roll ? String(roll) : '–';
  $('sb-need').textContent = roll ? String(roll - sum(picked)) : '–';
  $('sb-left').textContent = String(sum(open));
}

function save() {
  if (over || !started) return store.set(SAVE, null);
  // the dice of a roll not yet used are kept too, so a reload can't buy a new roll
  store.set(SAVE, { open: [...open], roll, vals });
}

async function doRoll(n) {
  if (over || busy || roll) return;
  if (n === 1 && !oneDieOk()) return;
  if (!started) { started = true; rec.played(); track('game_start', { game: 'shut-the-box' }); watchProgress(); }
  busy = true; undo = null;
  const fromRoll = document.activeElement === $('sb-roll') || document.activeElement === $('sb-one');
  const v = Array.from({ length: n }, d6);
  await tumble((vv) => { vals = vv; render(); }, v.map((_, i) => i), v);
  vals = v;
  roll = v.reduce((a, b) => a + b, 0);
  busy = false;
  picked = new Set();
  save();
  if (!canMake(roll)) return finish();
  setStatus('You rolled ' + roll + '. Shut tiles that add up to ' + roll, '');
  render();
  if (fromRoll) tiles.find((t) => !t.disabled)?.focus({ preventScroll: true });
}

function tap(n) {
  if (!roll || over || busy || !open.has(n)) return;
  if (picked.has(n)) { picked.delete(n); play('flip'); setStatus((roll - sum(picked)) + ' more to shut', ''); return render(); }
  if (sum(picked) + n > roll) { shake(tiles[n - 1], play); setStatus('That’s more than ' + roll, 'neutral'); return; }
  // stop picks that can't lead to the roll
  const rest = new Set([...open].filter((x) => !picked.has(x) && x !== n));
  const left = roll - sum(picked) - n;
  if (left > 0 && !canMake(left, rest)) { shake(tiles[n - 1], play); setStatus('No other tiles can make up the rest', 'neutral'); return; }
  picked.add(n);
  play('select');
  if (sum(picked) === roll) {
    undo = { open: new Set(open), roll, vals: vals.slice(), shut: [...picked] };
    picked.forEach((x) => open.delete(x));
    const shut = [...picked].sort((a, b) => a - b);
    picked = new Set(); roll = 0;
    play('place');
    save();
    if (!open.size) return finish();
    setStatus('Shut ' + shut.join(' and ') + '. Roll again' + (oneDieOk() ? ', or roll one die' : ''), '');
    if (tiles.includes(document.activeElement)) $('sb-roll').focus({ preventScroll: true });
  } else setStatus((roll - sum(picked)) + ' more to shut', '');
  render();
}

// Take back the last shut, until the next roll
function undoShut() {
  if (!undo || over || busy) return;
  open = undo.open; roll = undo.roll; vals = undo.vals; picked = new Set();
  const back = undo.shut;
  undo = null;
  play('flip');
  save();
  setStatus('Reopened ' + back.join(' and ') + '. Shut tiles that add up to ' + roll, '');
  render();
}

function finish() {
  over = true; undo = null;
  store.set(SAVE, null);
  const left = sum(open);
  const low = store.get(LOW, null);
  const newLow = low == null || left < low;
  if (newLow) store.set(LOW, left);
  if (!left) rec.won(); else rec.lost();
  render();
  setStatus(left ? 'No tiles add up to ' + roll + '. Score: ' + left : 'You shut the box!', left ? 'neutral' : '');
  $('result-img').src = MASCOT[!left ? 'win' : left <= 6 ? 'draw' : 'lose'];
  $('result-text').textContent = left ? 'Score: ' + left : 'You shut the box!';
  $('result-sub').textContent = left ? 'The tiles left open add up to ' + left + '. Lower is better.' + (newLow && low != null ? ' A new best!' : '') : 'Every tile shut. A perfect game.';
  $('result').hidden = false;
  play(left ? 'lose' : 'win', 0.1);
  track('game_end', { game: 'shut-the-box', result: left ? 'lose' : 'win', score: left });
}

function paintRecord(stats) {
  const low = store.get(LOW, null);
  $('record').textContent = (stats.won || 0) + ' of ' + (stats.played || 0) + ' boxes shut' + (low != null ? ' · best score ' + low : '');
  $('sb-shut').textContent = (stats.won || 0) + ' of ' + (stats.played || 0);
  $('sb-best').textContent = low != null ? String(low) : '–';
}

function newGame() {
  open = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]); roll = 0; picked = new Set(); vals = [0, 0]; over = false; busy = false; started = false; undo = null;
  store.set(SAVE, null);
  $('result').hidden = true;
  setStatus('Roll the dice', '');
  render();
}
// A game this short comes back silently after a reload, with the same tiles and any unused roll
function resume() {
  const g = store.get(SAVE, null);
  if (!g || !Array.isArray(g.open) || !Array.isArray(g.vals)) return false;
  const o = g.open.filter((n) => Number.isInteger(n) && n >= 1 && n <= 9);
  const v = g.vals.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  const r = v.reduce((a, b) => a + b, 0);
  if (!o.length || !v.length || (g.roll && g.roll !== r)) return false;
  open = new Set(o); vals = v; roll = g.roll ? r : 0; picked = new Set(); over = false; busy = false; started = true; undo = null;
  $('result').hidden = true;
  if (roll && !canMake(roll)) { render(); finish(); return true; }
  setStatus(roll ? 'Welcome back. You rolled ' + roll + ': shut tiles that add up to ' + roll : 'Welcome back. Roll the dice', '');
  render();
  watchProgress();
  return true;
}

tiles.forEach((t) => t.addEventListener('click', () => tap(Number(t.dataset.n))));
$('sb-roll').addEventListener('click', () => doRoll(2));
$('sb-one').addEventListener('click', () => doRoll(1));
$('sb-undo').addEventListener('click', undoShut);
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, .resume-card')) return;
  const k = e.key.toLowerCase();
  if (/^[1-9]$/.test(k)) { e.preventDefault(); tap(Number(k)); }
  else if (k === 'r' || (k === ' ' && !e.target.closest?.('button'))) { e.preventDefault(); doRoll(2); }
  else if (k === 'o') { e.preventDefault(); doRoll(1); }
  else if (k === 'u') { e.preventDefault(); undoShut(); }
});
// A game under way asks before New game; it already counts as played, so it stays a game not shut
function watchProgress() { gameInProgress(() => started && !over, { note: 'It will count as a game not shut.' }); }
$('new-game').addEventListener('click', async () => { if (!(await confirmNewGame())) return; play('shuffle'); newGame(); });
$('again').addEventListener('click', () => { play('shuffle'); newGame(); });
if (!resume()) newGame();
