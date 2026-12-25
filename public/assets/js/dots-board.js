// The Dots and Boxes board, drawn in SVG (viewBox 0 0 100 100) for the game page and the lessons: a pine board, walnut
// lines, and a stone of the Go board in each box that has been won (black: player 1, white: player 2).
import { allLines } from './dots-ai.js';
// lines: Set of drawn lines; owner: who won each box (0 none, 1, 2); last: the line drawn last; tab(id): its tabindex
export function dotsSvg({ n, lines, owner, last, tab, markBox = () => '', markLine = () => '' }) {
  const g = 100 / (n + 0.6), off = g * 0.3, X = (c) => off + c * g, Y = X;
  let h = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const o = owner[r * n + c], mark = markBox(r, c), x = X(c), y = Y(r), s = g * 0.6;
    if (o) h += '<g class="bx p' + o + '" data-b="' + (r * n + c) + '"><rect x="' + (x + 0.6) + '" y="' + (y + 0.6) + '" width="' + (g - 1.2) + '" height="' + (g - 1.2) + '"/>' +
      '<image href="/assets/img/go/stone-' + (o === 1 ? 'black.webp' : 'white.webp?v=3') + '" x="' + (x + (g - s) / 2) + '" y="' + (y + (g - s) / 2) + '" width="' + s + '" height="' + s + '"/></g>';
    if (mark) h += '<rect x="' + (x + 3) + '" y="' + (y + 3) + '" width="' + (g - 6) + '" height="' + (g - 6) + '" rx="3" class="db-mark mk-' + mark + '"/>';
  }
  for (const id of allLines(n)) {
    const [t, r, c] = [id[0], +id.split(':')[1], +id.split(':')[2]], across = t === 'h';
    const at = 'x1="' + X(c) + '" y1="' + Y(r) + '" x2="' + X(across ? c + 1 : c) + '" y2="' + Y(across ? r : r + 1) + '"';
    const on = lines.has(id), mark = markLine(id);
    h += '<line ' + at + ' class="ln' + (on ? ' on' : '') + (id === last ? ' last' : '') + (mark ? ' mk-' + mark : '') + '"/>';
    if (!on) h += '<line ' + at + ' class="hit" data-id="' + id + '" tabindex="' + tab(id) + '" role="button" aria-label="Line between two dots, ' + (across ? 'across' : 'down') + ', row ' + (r + 1) + ', ' + (c + 1) + '"/>';
  }
  for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++) h += '<circle cx="' + X(c) + '" cy="' + Y(r) + '" r="1.7" class="dot"/>';
  return h;
}
