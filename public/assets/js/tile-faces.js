// Tile Match's pictures and its rule for which tiles are free, shared by the game and its lessons.

// 18 tile pictures, each used 4 times.
export const ICONS = [
  '<circle cx="12" cy="12" r="7"/>',
  '<path d="M12 3l9 9-9 9-9-9z"/>',
  '<path d="M12 4l9 16H3z"/>',
  '<path d="M12 2.5l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 16.8 6.2 20l1.4-6.4-4.9-4.4 6.5-.7z"/>',
  '<path d="M12 20.5s-7.6-4.6-9.2-9C1.6 8 3.6 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.4 0 5.4 3.5 4.2 7-1.6 4.4-9.2 9-9.2 9z"/>',
  '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',
  '<circle cx="12" cy="12" r="4.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" stroke-width="2.2" stroke-linecap="round" fill="none"/>',
  '<path d="M5 19C5 10 10 4 20 4c0 10-6 15-15 15z"/><path d="M5 19l8-8" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
  '<circle cx="12" cy="7" r="3.3"/><circle cx="17" cy="12" r="3.3"/><circle cx="12" cy="17" r="3.3"/><circle cx="7" cy="12" r="3.3"/>',
  '<path d="M13.5 2L5 13.5h6L9.5 22 19 9.5h-6.2z"/>',
  '<path d="M12 3c3.5 5 6.5 8.4 6.5 12A6.5 6.5 0 0 1 5.5 15C5.5 11.4 8.5 8 12 3z"/>',
  '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  '<rect x="5" y="5" width="14" height="14" rx="2.5"/>',
  '<path d="M7 3h10l4 6-9 12L3 9z"/>',
  '<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 5a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" fill-rule="evenodd"/>',
  '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
  '<path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z"/>',
  '<path d="M16 3v11.5a3.5 3.5 0 1 1-2-3.2V6l-6 1.5v9a3.5 3.5 0 1 1-2-3.2V5z"/>'
];
const INK = ['#8A2443', '#8C6A24', '#2E5F5A'];
export const faceHtml = (f) => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="' + INK[f % 3] + '" stroke="' + INK[f % 3] + '">' + ICONS[f] + '</svg>';
export const NAMES = ['circle', 'diamond', 'triangle', 'star', 'heart', 'moon', 'sun', 'leaf', 'flower', 'lightning', 'drop', 'crown', 'square', 'gem', 'ring', 'cross', 'hexagon', 'music note'];

// Who covers whom, and who sits beside whom. Each slot is { x, y, z }: column and row (halves allowed) and layer.
export function neighbours(slots) {
  const list = (test) => slots.map((s) => slots.map((t, j) => (test(s, t) ? j : -1)).filter((j) => j >= 0));
  return {
    above: list((s, t) => t.z === s.z + 1 && Math.abs(t.x - s.x) < 1 && Math.abs(t.y - s.y) < 1),
    lefts: list((s, t) => t.z === s.z && Math.abs(t.y - s.y) < 1 && Math.abs(t.x - (s.x - 1)) < 0.01),
    rights: list((s, t) => t.z === s.z && Math.abs(t.y - s.y) < 1 && Math.abs(t.x - (s.x + 1)) < 0.01)
  };
}
// Free: nothing on top, and nothing on its left or nothing on its right.
export function isFree(i, present, { above, lefts, rights }) {
  if (!present[i] || above[i].some((j) => present[j])) return false;
  return !lefts[i].some((j) => present[j]) || !rights[i].some((j) => present[j]);
}
