// The Hex board: pine cells on a walnut frame, with a black rail along the top and bottom (Black joins these)
// and a white rail down each side (White joins these). Drawn in SVG for the game page (hex.js), and for the
// lessons and the game review (learn-boards.js). A played cell is filled black or white, like an inlaid tile.
//   const board = hexBoardSvg(svg);
//   board.draw({ n, b, turn, last, win, cell })   redraws; the wood is only redrawn when the size changes
const R = 1, W = Math.sqrt(3) * R;
const f = (x) => x.toFixed(3);
const hexagon = (x, y, s) => [0, 1, 2, 3, 4, 5].map((k) => { const a = Math.PI / 6 + k * Math.PI / 3; return f(x + s * Math.cos(a)) + ',' + f(y + s * Math.sin(a)); }).join(' ');
export const cellCentre = (i, n) => { const r = Math.floor(i / n), c = i % n; return [W * (c + r / 2) + W / 2, 1.5 * R * r + R]; };

// The rails carry the cells' names: letters on the black rails, numbers on the white ones.
// small: a phone. The frame is thinner and doesn't say who joins what, so the cells are as large as they can be.
const margin = (small) => (small ? 1.45 : 2.3);
const size = (n) => [W * (n + (n - 1) / 2), 1.5 * R * (n - 1) + 2 * R];
export function boardRatio(n, small) { const [w, h] = size(n), m = margin(small); return (w + 2 * m) / (h + 2 * m); }

const DEFS = '<defs>' +
  '<linearGradient id="hx-black" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#3A3A3A"/><stop offset=".55" stop-color="#141414"/><stop offset="1" stop-color="#050505"/></linearGradient>' +
  '<linearGradient id="hx-white" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".6" stop-color="#F6F3EE"/><stop offset="1" stop-color="#DDD6CB"/></linearGradient>';

function wood(n, small) {
  const [w, h] = size(n), m = margin(small), T = small ? 0.84 : 1, V = small ? 0.62 : 0.72, thick = small ? 0.76 : 0.66;
  const x0 = -m, y0 = -m, vw = w + 2 * m, vh = h + 2 * m, inset = m * 0.2;
  const inner = 'x="' + f(x0 + inset) + '" y="' + f(y0 + inset) + '" width="' + f(vw - 2 * inset) + '" height="' + f(vh - 2 * inset) + '" rx=".5"', key = n + (small ? 's' : 'l');
  let clip = '', grooves = '';
  for (let i = 0; i < n * n; i++) {
    const [x, y] = cellCentre(i, n);
    clip += '<polygon points="' + hexagon(x, y, R) + '"/>';
    const t = ((Math.floor(i / n) * 7 + (i % n) * 13) % 5) / 5;   // neighbouring cells are slightly lighter or darker
    grooves += '<polygon points="' + hexagon(x, y, R * 0.965) + '" fill="' + (t > 0.5 ? '#FFFFFF' : '#5A2F0D') + '" fill-opacity="' + (0.03 + t * 0.05).toFixed(3) + '"/>';
  }
  const pic = (src, x, y, a, b, more = '') => '<image href="/assets/img/hex/' + src + '.webp" x="' + f(x) + '" y="' + f(y) + '" width="' + f(a) + '" height="' + f(b) + '" preserveAspectRatio="none"' + more + '/>';
  // a line beside the left edge, `d` cells out from it; the right edge is the same turned round
  const slope = W / 2 / (1.5 * R), left = (y, d) => -d + (y - R) * slope;
  const turn = 'rotate(180 ' + f(w / 2) + ' ' + f(h / 2) + ')';
  const bed = T + 0.5, up = V + 0.4;
  const pts = [[left(-up, bed), -up], [w - left(h + up, bed), -up], [w - left(-up, bed), h + up], [left(h + up, bed), h + up]].map((q) => q.map(f).join(',')).join(' ');
  const line = (xa, ya, xb, yb, cls, width) => '<line x1="' + f(xa) + '" y1="' + f(ya) + '" x2="' + f(xb) + '" y2="' + f(yb) + '" class="' + cls + '" stroke-width="' + width + '"/>';
  const rail = (p, xa, ya, xb, yb) => ['', turn].map((t) => '<g class="hx-rail r' + p + '"' + (t ? ' transform="' + t + '"' : '') + '>' + line(xa, ya, xb, yb, 'rim', thick + 0.16) + line(xa, ya, xb, yb, 'bar', thick) + '</g>').join('');
  const top = n * W;   // the top row's width
  let s = DEFS + '<clipPath id="hx-cells-' + n + '">' + clip + '</clipPath><clipPath id="hx-in-' + key + '"><rect ' + inner + '/></clipPath></defs>' +
    '<g class="hx-wood" pointer-events="none">' + pic('walnut', x0, y0, vw, vh) + '<rect x="' + f(x0) + '" y="' + f(y0) + '" width="' + f(vw) + '" height="' + f(vh) + '" fill="#B5703F" fill-opacity=".38"/>' +
    '<rect ' + inner + ' fill="#2A150A" fill-opacity=".62" stroke="#1C0D05" stroke-width=".08"/>' +
    '<polygon clip-path="url(#hx-in-' + key + ')" points="' + pts + '" fill="#87532F" stroke="#5A341B" stroke-width=".08" stroke-linejoin="round"/>' +
    '<g clip-path="url(#hx-cells-' + n + ')">' + pic('pine', 0, 0, w, h) + '</g>' +
    '<g stroke="#4A2A12" stroke-width=".1" stroke-linejoin="round">' + grooves + '</g>' +
    rail(1, 0.3, -V, top - 0.3, -V) + rail(2, left(R * 0.8, T), R * 0.8, left(h - R * 0.8, T), h - R * 0.8);
  const mark = (x, y, t, p) => '<text class="hx-at a' + p + '" x="' + f(x) + '" y="' + f(y) + '" font-size="' + (small ? 0.68 : 0.56) + '">' + t + '</text>';
  s += '<g aria-hidden="true">';
  for (let k = 0; k < n; k++) {
    const letter = 'abcdefghijk'[k], y = cellCentre(k * n, n)[1];
    s += mark(cellCentre(k, n)[0], -V, letter, 1) + mark(cellCentre((n - 1) * n + k, n)[0], h + V, letter, 1) +
      mark(left(y, T), y, k + 1, 2) + mark(w - left(h - y, T), y, k + 1, 2);
  }
  s += '</g>';
  if (!small) {
    const label = (x, y, text, deg) => '<text x="' + f(x) + '" y="' + f(y) + '"' + (deg ? ' transform="rotate(' + deg + ' ' + f(x) + ' ' + f(y) + ')"' : '') + '>' + text + '</text>';
    const tb = 'Black joins top ↔ bottom', lr = 'White joins left ↔ right';
    s += '<g class="hx-labels" aria-hidden="true">' + label(top / 2, y0 + 1.03, tb) + label(w - top / 2, y0 + vh - 0.66, tb) +
      label(x0 + 1.3, h / 2, lr, -90) + label(x0 + vw - 1.3, h / 2, lr, 90) + '</g>';
  }
  return s + '</g>';
}

export function hexBoardSvg(svg, { onSize = null } = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  svg.classList.add('hx-board');
  const back = document.createElementNS(NS, 'g'), front = document.createElementNS(NS, 'g');
  svg.replaceChildren(back, front);
  let drawn = '', state = null;
  const isSmall = () => (svg.clientWidth || innerWidth) < 560;
  function draw(next) {
    state = next;
    const { n, b, turn = 0, last = -1, win = null, cell = () => '', after = () => '' } = state;
    const small = isSmall(), key = n + (small ? 's' : '');
    if (key !== drawn) {
      drawn = key;
      const [w, h] = size(n), m = margin(small);
      svg.setAttribute('viewBox', [-m, -m, w + 2 * m, h + 2 * m].map(f).join(' '));
      back.innerHTML = wood(n, small);
      if (onSize) onSize(boardRatio(n, small));
    }
    svg.dataset.turn = String(turn);   // the rails of the player to move glow (site.css)
    svg.classList.toggle('won', !!win);
    let s = '', tops = '';
    for (let i = 0; i < n * n; i++) {
      const [x, y] = cellCentre(i, n), v = b[i];
      const cls = 'hx' + (v ? ' p' + v : '') + (i === last && !win ? ' last' : '') + (win && win.includes(i) ? ' win' : '');
      s += '<polygon points="' + hexagon(x, y, v ? 0.93 : 0.99) + '" class="' + cls + '"' + (v ? ' fill="url(#hx-' + (v === 1 ? 'black' : 'white') + ')"' : '') + ' data-i="' + i + '" ' + cell(i, v) + '/>';
      // the thin line inside a filled cell, which gives the tile its edge
      if (v) tops += '<polygon points="' + hexagon(x, y - 0.03, 0.74) + '" class="hx-edge e' + v + (win && !win.includes(i) ? ' dim' : '') + '"/>';
      tops += after(i, v, x, y);
    }
    front.innerHTML = s + tops;
  }
  // a turned phone or a resized window: the frame may need its other form
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (state && state.n + (isSmall() ? 's' : '') !== drawn) draw(state); }).observe(svg);
  return { draw };
}
