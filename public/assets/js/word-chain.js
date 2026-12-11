// Word Chain: take turns saying a word that starts with the last letter of the word before.
// No repeats, and you have 20 seconds a turn. Play the computer or a friend.
import { setStatus, levelSwitch, opponentSwitch, record, showResult, gameInProgress, confirmNewGame } from './game-ui.js';
import { store } from './site.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { shake } from './solo.js';
import { words, isWord, shuffled } from './word-lib.js';

const $ = (id) => document.getElementById(id);
// Seconds per turn: 20 by default, 40, or 0 for no limit (a player's choice, kept in this browser)
const TIME_KEY = 'bgs-chain-time';
let TURN = [20, 40, 0].includes(store.get(TIME_KEY, 20)) ? store.get(TIME_KEY, 20) : 20;
const SAVE = 'bgs-chain-game';   // a game under way: { opp, chain, turn, left } (ms left on the turn clock)
const POOL = { easy: 2500, medium: 9000, hard: 30000 };
const score = record('chain');

let chain, turn, over, left, tickId, busy, warned;
let cpuTimer = 0, gameId = 0;   // the computer's pending word, and which game it belongs to
const getLevel = levelSwitch('chain', () => newGame());
const getOpp = opponentSwitch('chain', () => newGame(), { you: 'You', cpu: 'Computer', p1: 'Player 1', p2: 'Player 2' });
const vsCpu = () => getOpp() === 'cpu';
const names = () => (vsCpu() ? ['You', 'Computer'] : ['Player 1', 'Player 2']);

function need() { return chain.length ? chain[chain.length - 1].slice(-1) : ''; }

function render() {
  const box = $('wc-chain');
  box.textContent = '';
  chain.slice(-12).forEach((w, k, arr) => {
    const li = document.createElement('li');
    const who = (chain.length - arr.length + k) % 2;
    li.className = who ? 'p2' : 'p1';
    li.innerHTML = '<span>' + w.slice(0, -1) + '</span><b>' + w.slice(-1) + '</b>';
    box.appendChild(li);
  });
  box.scrollTop = box.scrollHeight;
  const n = need();
  $('wc-need').textContent = n ? n.toUpperCase() : 'any letter';
  $('wc-input').disabled = over || busy || (vsCpu() && turn === 1);
  $('wc-input').placeholder = n ? 'Starts with ' + n.toUpperCase() : 'Any word';
  $('wc-len').textContent = String(chain.length);
  document.getElementById('row-you').classList.toggle('turn-you', turn === 0 && !over);
  document.getElementById('row-cpu').classList.toggle('turn-cpu', vsCpu() && turn === 1 && !over);
  document.getElementById('row-cpu').classList.toggle('turn-you', !vsCpu() && turn === 1 && !over);
  $('wc-timer').hidden = !TURN;
}

// The turn clock counts only while the page is in view (it stops when the tab is hidden or the phone locked).
function startClock(from) {
  clearInterval(tickId);
  if (!TURN) return;
  left = from ?? TURN * 1000; warned = false;
  const bar = $('wc-timer');
  let last = Date.now();
  tickId = setInterval(() => {
    const now = Date.now();
    if (!document.hidden) left -= now - last;
    last = now;
    left = Math.max(0, left);
    bar.style.setProperty('--t', String(left / (TURN * 1000)));
    const secs = String(Math.ceil(left / 1000));
    if ($('wc-secs').textContent !== secs) { $('wc-secs').textContent = secs; save(); }   // so a reload can't refill the clock
    // a spoken warning (the bar itself is hidden from screen readers), on the player's own turn
    if (!warned && left <= 5000 && !(vsCpu() && turn === 1)) { warned = true; setStatus('5 seconds left: a word starting with ' + need().toUpperCase(), 'neutral'); }
    if (left <= 0) { clearInterval(tickId); lose(turn, 'ran out of time'); }
  }, 100);
}

function accept(w, by) {
  chain.push(w);
  play(by === 0 ? 'place' : 'move');
  turn = 1 - by;
  render();
  // the status says what was just played, so the chain list needn't be read out again
  const said = (by === 0 ? (vsCpu() ? 'You' : 'Player 1') : vsCpu() ? 'The computer' : 'Player 2') + ' played ' + w.toUpperCase() + '. ';
  setStatus(said + names()[turn] + (turn === 0 && vsCpu() ? 'r turn' : '’s turn') + ': a word starting with ' + need().toUpperCase(), vsCpu() && turn ? 'cpu' : '');
  startClock();
  save();
  if (vsCpu() && turn === 1) cpuMove();
  else $('wc-input').focus({ preventScroll: true });
}
function save() { store.set(SAVE, over || !chain.length ? null : { opp: getOpp(), chain, turn, left: TURN ? left : null }); }

function submit(e) {
  e.preventDefault();
  if (over || busy || (vsCpu() && turn === 1)) return;
  const inp = $('wc-input');
  const w = inp.value.trim().toLowerCase();
  const n = need();
  const bad = (msg) => { shake(inp, play); setStatus(msg, 'neutral'); };
  if (!/^[a-z]+$/.test(w)) return bad('Letters only, please');
  if (w.length < 3) return bad('Words need 3 or more letters');
  if (n && w[0] !== n) return bad('It has to start with ' + n.toUpperCase());
  if (chain.includes(w)) return bad(w.toUpperCase() + ' has already been used');
  if (!isWord(w)) return bad(w.toUpperCase() + ' isn’t in our word list');
  inp.value = '';
  if (!chain.length) track('game_start', { game: 'word-chain', opponent: getOpp(), level: getLevel() });
  accept(w, turn);
}

// The computer thinks for a moment, then picks a word. Harder levels know more words and aim for awkward endings.
function cpuMove() {
  busy = true;
  render();
  const level = getLevel();
  const n = need();
  const pool = words().slice(0, POOL[level]).filter((w) => w[0] === n && !chain.includes(w));
  const giveUp = level === 'easy' ? 0.04 + chain.length * 0.012 : level === 'medium' ? chain.length * 0.004 : 0;
  const id = gameId;
  clearTimeout(cpuTimer);
  cpuTimer = setTimeout(() => {
    if (id !== gameId || over) return;   // a new game was started meanwhile: this word belongs to the old one
    busy = false;
    if (!pool.length || Math.random() < giveUp) return lose(1, 'couldn’t think of a word');
    let pick;
    if (level === 'hard') {
      const tough = pool.filter((w) => 'xzjqky'.includes(w.slice(-1)));
      pick = shuffled(tough.length && Math.random() < 0.6 ? tough : pool)[0];
    } else pick = shuffled(pool.slice(0, 400))[0];
    accept(pick, 1);
  }, 900 + Math.random() * 1200);
}

function lose(who, why) {
  if (over) return;
  over = true;
  clearInterval(tickId);
  store.set(SAVE, null);
  const winner = 1 - who;
  render();
  const len = chain.length;
  if (vsCpu()) {
    score.add(winner === 0 ? 'win' : 'lose');
    const text = winner === 0 ? 'You won!' : 'The computer won';
    setStatus((who === 0 ? 'You ' : 'The computer ') + why, who === 0 ? 'neutral' : '');
    showResult(winner === 0 ? 'win' : 'lose', text, (who === 0 ? 'You ' : 'The computer ') + why + '. The chain was ' + len + (len === 1 ? ' word' : ' words') + ' long.');
    play(winner === 0 ? 'win' : 'lose', 0.1);
  } else {
    const text = names()[winner] + ' wins!';
    setStatus(names()[who] + ' ' + why);
    showResult('win', text, names()[who] + ' ' + why + '. The chain was ' + len + (len === 1 ? ' word' : ' words') + ' long.');
    play('win', 0.1);
  }
  track('game_end', { game: 'word-chain', result: winner === 0 ? 'win' : 'lose', length: len });
}

function newGame(fresh) {
  clearInterval(tickId); clearTimeout(cpuTimer); gameId++;
  markInProgress();
  chain = []; turn = 0; over = false; busy = false;
  $('result').hidden = true;
  $('wc-input').value = '';
  $('wc-timer').style.setProperty('--t', '1');
  $('wc-secs').textContent = String(TURN);
  // a game under way comes back after a reload, with the same time left on the turn
  const g = fresh ? null : store.get(SAVE, null);
  if (g && g.opp === getOpp() && Array.isArray(g.chain) && g.chain.length && (g.turn === 0 || g.turn === 1)) {
    chain = g.chain; turn = g.turn;
    render();
    setStatus('Your game is where you left it. ' + names()[turn] + (turn === 0 && vsCpu() ? 'r turn' : '’s turn') + ': a word starting with ' + need().toUpperCase(), vsCpu() && turn ? 'cpu' : 'neutral');
    startClock(typeof g.left === 'number' && TURN ? Math.min(g.left, TURN * 1000) : undefined);
    if (vsCpu() && turn === 1) cpuMove(); else $('wc-input').focus({ preventScroll: true });
    return;
  }
  store.set(SAVE, null);
  setStatus((vsCpu() ? 'You start' : 'Player 1 starts') + ': type any word', 'neutral');
  render();
  $('wc-input').focus({ preventScroll: true });   // ready to type straight away
}

$('wc-form').addEventListener('submit', submit);
$('wc-give').addEventListener('click', () => { if (!over && !(vsCpu() && turn === 1)) lose(turn, 'gave up'); });
$('new-game').addEventListener('click', async () => { if (!(await confirmNewGame())) return; play('shuffle'); newGame(true); });
$('again').addEventListener('click', () => { play('shuffle'); newGame(true); });
// letters typed anywhere on the page go into the word box on the player's turn
document.addEventListener('keydown', (e) => {
  const inp = $('wc-input');
  if (e.metaKey || e.ctrlKey || e.altKey || inp.disabled || document.activeElement === inp || e.target.closest?.('input, textarea, [contenteditable]')) return;
  if (/^[a-z]$/i.test(e.key)) inp.focus({ preventScroll: true });   // the key then types into it
});
// Time per turn: changing it mid-game starts a new game (asks first)
function paintTime() { document.querySelectorAll('[data-turn-time]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.turnTime) === TURN))); }
document.querySelectorAll('[data-turn-time]').forEach((b) => b.addEventListener('click', async () => {
  const t = Number(b.dataset.turnTime);
  if (t === TURN || !(await confirmNewGame())) return;
  TURN = t; store.set(TIME_KEY, t); paintTime(); newGame(true);
}));
paintTime();
// a game under way (a move made, not finished): changing a setting that starts a new game asks first.
// Against the computer, leaving it part-way counts as a loss, so a losing turn can't be escaped.
function markInProgress() {
  gameInProgress(() => !!chain && chain.length > 0 && !over, { note: vsCpu() ? 'It will count as a loss.' : '', onAbandon: () => { if (vsCpu()) score.add('lose'); store.set(SAVE, null); } });
}
window.addEventListener('pagehide', () => { if (!over) save(); });
newGame();
