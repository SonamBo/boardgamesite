// The letters and numbers printed on a board, so a move's name ("e3-f4", "column 2") can be found on it.
// The game page, the lessons and the game review all use these, so they always agree. (Chess prints its own from
// site.css; Hex carries its labels on the rails, hex-board.js.)
// Each label is placed on the grid cell it names; they are only for the eye (the cells carry aria-labels).
const L = 'abcdefghijklmno';
export const GO_LETTERS = 'abcdefghj';
function put(el, text, row, col, cls) {
  const s = document.createElement('span');
  s.className = 'bl ' + cls;
  s.setAttribute('aria-hidden', 'true');
  s.dataset.t = text;   // drawn by site.css: not page text, so nothing reads it out or translates it
  s.style.gridArea = row + ' / ' + col + ' / ' + (row + 1) + ' / ' + (col + 1);   // the end too: without it the label's area runs to the board's edge
  el.appendChild(s);
}
// 8×8 boards: small labels in the corners of the left column and the bottom row.
//   top: the number of the top row (8 for the Checkers games, 1 for Reversi)
//   checks: a chequered board, whose dark squares need light labels
// A board turned round (.flipped) shows the labels of its other two sides, which are then at the left and bottom.
export function squareLabels(el, { top = 8, checks = true } = {}) {
  const tone = (r, c) => (checks && (r + c) % 2 ? ' on-dark' : '');
  for (let k = 0; k < 8; k++) {
    const rank = String(top === 8 ? 8 - k : k + 1);
    put(el, rank, k + 1, 1, 'rank' + tone(k, 0));
    put(el, L[k], 8, k + 1, 'file' + tone(7, k));
    if (!checks) continue;
    put(el, rank, k + 1, 8, 'rank turned' + tone(k, 7));
    put(el, L[k], 1, k + 1, 'file turned' + tone(0, k));
  }
}
// Five in a Row and Go: letters under the board, numbers beside it (the highest at the top).
// Go leaves out the letter i, as Go boards do.
export function pointLabels(el, n = 15, letters = L) {
  for (let k = 0; k < n; k++) {
    put(el, String(n - k), k + 1, 1, 'side');
    put(el, letters[k], n, k + 1, 'foot');
  }
}
// Four in a Row: 1 to 7 under the columns.
export function columnLabels(el) {
  el.classList.add('numbered');
  for (let c = 0; c < 7; c++) put(el, String(c + 1), 6, c + 1, 'col');
}
// Mancala: 1 to 6 under your pits, in gold so they aren't taken for the seed counts.
export function pitLabels(pits) {
  pits.forEach((p, k) => {
    const s = document.createElement('i');
    s.className = 'mc-no';
    s.setAttribute('aria-hidden', 'true');
    s.dataset.t = String(k + 1);
    p.appendChild(s);
  });
}
