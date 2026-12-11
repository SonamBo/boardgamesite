// Letter helpers with no word list attached, so games that only need these don't download words.js.
// Letters drawn in roughly the proportions they appear in English.
export const LETTER_WEIGHTS = { e: 12, t: 9, a: 9, o: 8, i: 8, n: 7, s: 7, r: 7, h: 4, l: 5, d: 4, c: 4, u: 4, m: 3, f: 2, p: 3, g: 3, w: 2, y: 2, b: 2, v: 1, k: 1, x: 0.5, j: 0.4, q: 0.3, z: 0.4 };
export function randomLetter(rand = Math.random) {
  const total = Object.values(LETTER_WEIGHTS).reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (const [ch, w] of Object.entries(LETTER_WEIGHTS)) { r -= w; if (r <= 0) return ch; }
  return 'e';
}
export function shuffled(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
