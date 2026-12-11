// Shared helpers for the word games: the everyday word list, fast lookups and letter tools.
import { WORDS } from './words.js';

let list = null, set = null;
// Everyday words, most common first.
export function words() { if (!list) list = WORDS.split(' '); return list; }
export function isWord(w) { if (!set) set = new Set(words()); return set.has(w.toLowerCase()); }
// How common a word is: 0 is the most common.
let rankMap = null;
export function rank(w) { if (!rankMap) { rankMap = new Map(); words().forEach((x, i) => rankMap.set(x, i)); } return rankMap.get(w) ?? Infinity; }

export { LETTER_WEIGHTS, randomLetter, shuffled } from './letters.js';

// A prefix tree for searching letter grids and racks.
export function trie(wordList = words()) {
  const root = {};
  for (const w of wordList) {
    let n = root;
    for (const ch of w) n = n[ch] || (n[ch] = {});
    n.$ = w;
  }
  return root;
}
