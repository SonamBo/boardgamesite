// The Nine Men's Morris board, drawn in SVG for the game page and the lessons: pine with walnut lines, the stones of
// the Go board, and the letters and numbers that name the points (a1 bottom left, g7 top right).
export const XY = [[0,0],[3,0],[6,0],[1,1],[3,1],[5,1],[2,2],[3,2],[4,2],[0,3],[1,3],[2,3],[4,3],[5,3],[6,3],[2,4],[3,4],[4,4],[1,5],[3,5],[5,5],[0,6],[3,6],[6,6]];
export const VIEW = '-0.72 -0.72 7.44 7.44';
export const pointName = (i) => 'abcdefg'[XY[i][0]] + (7 - XY[i][1]);
export const colourName = (v) => (v === 1 ? 'black' : v === 2 ? 'white' : 'empty');
const label = (x, y, t) => '<text x="' + x + '" y="' + y + '" class="nm-no" data-t="' + t + '" aria-hidden="true">' + t + '</text>';
export const LINES = '<rect x="0" y="0" width="6" height="6" class="sq"/><rect x="1" y="1" width="4" height="4" class="sq"/><rect x="2" y="2" width="2" height="2" class="sq"/>' +
  '<path d="M3 0V2M3 4V6M0 3H2M4 3H6" class="sq"/>' +
  [0, 1, 2, 3, 4, 5, 6].map((k) => label(k, 6.55, 'abcdefg'[k]) + label(-0.55, k, 7 - k)).join('');
// One point: its spot, its stone if there is one, and the rings for where you can go (cls: tgt take sel last).
export function point(i, v, cls, attrs = '', extra = '') {
  const [x, y] = XY[i], at = 'cx="' + x + '" cy="' + y + '"';
  return '<g class="pt' + cls + '" data-i="' + i + '" role="button" ' + attrs + '>' +
    '<circle ' + at + ' r=".46" class="hitc"/><circle ' + at + ' r=".1" class="spot"/><circle ' + at + ' r=".19" class="aim"/>' +
    (v ? '<g class="pc' + v + '"><circle ' + at + ' r=".365" class="edge"/><image href="/assets/img/go/stone-' + (v === 1 ? 'black.webp' : 'white.webp?v=3') + '" x="' + (x - 0.38) + '" y="' + (y - 0.38) + '" width=".76" height=".76"/></g>' : '') +
    '<circle ' + at + ' r=".42" class="ring"/>' + extra + '</g>';
}
