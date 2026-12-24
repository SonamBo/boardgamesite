// Word Ladder: change one letter at a time to turn the first word into the last.
import { setStatus, levelSwitch, gameInProgress, confirmNewGame } from './game-ui.js';
import { store } from './site.js';
import { isName } from './word-names.js';
import { track } from './firebase.js';
import { play } from './sound.js';
import { soloRecord, shake } from './solo.js';
import { words, isWord, shuffled } from './word-lib.js';

const $ = (id) => document.getElementById(id);
const LEN = { easy: 3, medium: 4, hard: 5 };
const RANGE = { easy: [3, 4], medium: [4, 6], hard: [5, 7] };
const NAME = { easy: '3 letters', medium: '4 letters', hard: '5 letters' };
const rec = soloRecord('bgs-ladder-stats', { onPaint: paintRecord });
const SAVE = 'bgs-ladder-game';   // a ladder under way: { level, from, to, par, chain, hints }

let level, from, to, chain, par, over, started, hints;
const graphs = {};

// Every word of one length that the game accepts, and which ones are a letter apart. It is the same list the
// player's words are checked against, so Hint and "Shortest" know every route the player could take.
function graph(n) {
  if (graphs[n]) return graphs[n];
  const ws = words().filter((w) => w.length === n);
  // words sharing a pattern such as "c_ld" are a letter apart: group them once, then look neighbours up on
  // demand (much quicker than trying 26 letters in every place of every word)
  const groups = new Map();
  for (const w of ws) for (let i = 0; i < n; i++) {
    const key = w.slice(0, i) + '_' + w.slice(i + 1);
    const g = groups.get(key);
    if (g) g.push(w); else groups.set(key, [w]);
  }
  const cache = new Map();
  const nb = {
    get(w) {
      let out = cache.get(w);
      if (!out) {
        out = [];
        for (let i = 0; i < n; i++) for (const x of groups.get(w.slice(0, i) + '_' + w.slice(i + 1)) || []) if (x !== w) out.push(x);
        cache.set(w, out);
      }
      return out;
    }
  };
  return (graphs[n] = { ws, nb });
}
// Shortest route from a to b, not going through the words in avoid (those already in the ladder)
function path(a, b, g, avoid = new Set()) {
  const prev = new Map([[a, null]]);
  const q = [a];
  for (let k = 0; k < q.length; k++) {
    const w = q[k];
    if (w === b) break;
    for (const x of g.nb.get(w) || []) if (!prev.has(x) && !avoid.has(x)) { prev.set(x, w); q.push(x); }
  }
  if (!prev.has(b)) return null;
  const out = [];
  for (let w = b; w; w = prev.get(w)) out.unshift(w);
  return out;
}
const oneApart = (a, b) => a.length === b.length && [...a].filter((ch, i) => ch !== b[i]).length === 1;

function pickPuzzle() {
  const n = LEN[level], g = graph(n), [lo, hi] = RANGE[level];
  // start and goal words: everyday words, never names (GOA, TEXAS)
  const common = g.ws.slice(0, 1200).filter((w) => g.nb.get(w).length && !isName(w));
  const commonSet = new Set(common);
  for (let t = 0; t < 400; t++) {
    const a = common[Math.floor(Math.random() * common.length)];
    // walk the graph outward and pick something the right distance away
    const dist = new Map([[a, 0]]);
    const q = [a];
    for (let k = 0; k < q.length; k++) { const w = q[k]; for (const x of g.nb.get(w)) if (!dist.has(x)) { dist.set(x, dist.get(w) + 1); q.push(x); } }
    const cands = [...dist].filter(([w, d]) => d >= lo && d <= hi && commonSet.has(w)).map(([w]) => w);
    if (cands.length) { const b = shuffled(cands)[0]; return [a, b, dist.get(b)]; }
  }
  return ['cold', 'warm', 4];
}

function render() {
  const box = $('ld-chain');
  box.textContent = '';
  const row = (w, cls, prev) => {
    const r = document.createElement('div');
    r.className = 'ld-row ' + cls;
    // read as a word, not letter by letter
    r.setAttribute('role', 'img');
    r.setAttribute('aria-label', (cls.includes('goal') ? 'Goal: ' : '') + w.toUpperCase());
    [...w].forEach((ch, i) => {
      const t = document.createElement('span');
      t.setAttribute('aria-hidden', 'true');
      t.textContent = ch;
      if (prev && prev[i] !== ch) t.className = 'chg';
      if (cls.includes('goal') && chain[chain.length - 1][i] === ch) t.className = 'match';
      r.appendChild(t);
    });
    box.appendChild(r);
  };
  chain.forEach((w, i) => row(w, i === 0 ? 'start' : '', chain[i - 1]));
  if (chain[chain.length - 1] !== to) {
    const gap = document.createElement('p');
    gap.className = 'ld-gap';
    const left = par - (chain.length - 1);
    gap.textContent = left > 0 ? 'At least ' + left + (left === 1 ? ' step' : ' steps') + ' to go' : 'Keep going';
    box.appendChild(gap);
    row(to, 'goal');
  }
  $('steps').textContent = String(chain.length - 1);
  $('par').textContent = String(par);
  $('undo').disabled = chain.length < 2 || over;
  $('ld-input').disabled = over;
  $('ld-input').maxLength = LEN[level];
}

function submit(e) {
  e.preventDefault();
  if (over || !chain) return;
  const inp = $('ld-input');
  const w = inp.value.trim().toLowerCase();
  const last = chain[chain.length - 1];
  if (w.length !== last.length) { shake(inp, play); setStatus('Use ' + last.length + ' letters', 'neutral'); return; }
  if (!oneApart(w, last)) { shake(inp, play); setStatus('Change exactly one letter of ' + last.toUpperCase(), 'neutral'); return; }
  if (!isWord(w)) { shake(inp, play); setStatus(w.toUpperCase() + ' isn’t in our word list', 'neutral'); return; }
  if (chain.includes(w)) { shake(inp, play); setStatus('You’ve already used ' + w.toUpperCase(), 'neutral'); return; }
  if (!started) { started = true; rec.played(); track('game_start', { game: 'word-ladder', level }); }
  chain.push(w);
  inp.value = '';
  save();
  play(w === to ? 'found' : 'place');
  if (w === to) return win();
  setStatus(w.toUpperCase() + '. Next?', '');
  render();
}

function win() {
  over = true;
  store.set(SAVE, null);
  const steps = chain.length - 1;
  rec.won(level, steps);
  render();
  const perfect = steps <= par;
  setStatus(perfect ? 'Perfect ladder!' : 'Ladder complete!');
  $('result-text').textContent = perfect ? 'Perfect ladder!' : 'You reached ' + to.toUpperCase() + '!';
  $('result-sub').textContent = steps + (steps === 1 ? ' step' : ' steps') + ' (shortest possible: ' + par + ')' + (hints ? ', with ' + hints + (hints === 1 ? ' hint.' : ' hints.') : '.');
  $('result').hidden = false;
  play('win', 0.1);
  track('game_end', { game: 'word-ladder', result: 'win', level, steps, par });
}

function paintRecord(stats) {
  $('record').textContent = (stats.won || 0) + ((stats.won || 0) === 1 ? ' ladder' : ' ladders') + ' climbed';
}

function newGame(fresh) {
  const g = fresh ? null : store.get(SAVE, null);
  if (g && g.level === level && Array.isArray(g.chain) && g.chain[0] === g.from && g.chain.every((w) => typeof w === 'string' && w.length === LEN[level])) {
    ({ from, to, par, chain } = g); hints = g.hints || 0; over = false; started = chain.length > 1;
  } else {
    [from, to, par] = pickPuzzle();
    chain = [from]; over = false; started = false; hints = 0;
    save();
  }
  $('result').hidden = true;
  $('ld-input').value = '';
  setStatus(chain.length > 1 ? 'Your ladder is where you left it. ' + chain[chain.length - 1].toUpperCase() + '. Next?' : 'Turn ' + from.toUpperCase() + ' into ' + to.toUpperCase(), 'neutral');
  render();
}
// The ladder is kept after every step, so a reload carries on with the same puzzle.
function save() { store.set(SAVE, over ? null : { level, from, to, par, chain, hints }); }

$('ld-form').addEventListener('submit', submit);
$('undo').addEventListener('click', () => {
  if (!chain || chain.length < 2 || over) return;
  chain.pop(); play('card'); render(); save();
  $('ld-input').focus();   // so the next word can be typed straight away (and Enter doesn't undo again)
});
$('hint').addEventListener('click', () => {
  if (over || !chain) return;
  const g = graph(LEN[level]);
  const p = path(chain[chain.length - 1], to, g, new Set(chain.slice(0, -1)));
  if (!p || p.length < 2) { setStatus('No new route from here. Try Undo', 'neutral'); return; }
  hints++;
  save();
  play('king');
  setStatus('Try ' + p[1].toUpperCase(), 'neutral');
  $('ld-input').value = p[1];
  $('ld-input').focus();
});
$('new-game').addEventListener('click', async () => { if (!(await confirmNewGame())) return; play('shuffle'); newGame(true); });
$('again').addEventListener('click', () => { play('shuffle'); newGame(true); });
const getLevel = levelSwitch('ladder', (l) => { level = l; newGame(true); }, {
  easy: '3 letters: short words, 3 or 4 steps',
  medium: '4 letters: 4 to 6 steps',
  hard: '5 letters: long words, 5 to 7 steps'
});
level = getLevel();
// the word graph takes a moment on slow phones: let the page paint first
setStatus('Setting up a ladder…', 'neutral');
requestAnimationFrame(() => setTimeout(() => newGame(), 0));
// a game under way (a move made, not finished): changing a setting that starts a new game asks first
gameInProgress(() => started && !over);
