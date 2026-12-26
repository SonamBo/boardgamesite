// Shared playing cards for the card games: the card faces, a table that places cards, and deck helpers.
// A card is a number 0–51: suit * 13 + (rank − 1). Suits: 0 spades, 1 hearts, 2 diamonds, 3 clubs.
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUIT_NAMES = ['spades', 'hearts', 'diamonds', 'clubs'];
export const suit = (c) => Math.floor(c / 13);
export const rank = (c) => (c % 13) + 1;
export const isRed = (c) => suit(c) === 1 || suit(c) === 2;
export const name = (c) => { const r = rank(c); return (r === 1 ? 'Ace' : r === 11 ? 'Jack' : r === 12 ? 'Queen' : r === 13 ? 'King' : String(r)) + ' of ' + SUIT_NAMES[suit(c)]; };
export const short = (c) => RANKS[rank(c) - 1] + ['♠', '♥', '♦', '♣'][suit(c)];

export function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const deck = (rand) => shuffle(Array.from({ length: 52 }, (_, i) => i), rand);

// The four suit shapes (the Classic Clear design), added to the page once. 100 × 100 each.
const SYMBOLS = [
  'M50 6C40 24 8 40 8 60C8 74 19 82 31 82C39 82 45 78 48 74C47 84 43 90 36 95L64 95C57 90 53 84 52 74C55 78 61 82 69 82C81 82 92 74 92 60C92 40 60 24 50 6Z',
  'M50 90C20 66 6 50 6 31C6 17 17 7 30 7C40 7 47 13 50 21C53 13 60 7 70 7C83 7 94 17 94 31C94 50 80 66 50 90Z',
  'M50 4L86 50L50 96L14 50Z',
  'M50 8A19 19 0 0 1 66 39A19 19 0 1 1 55 69C56 80 60 88 67 94L33 94C40 88 44 80 45 69A19 19 0 1 1 34 39A19 19 0 0 1 50 8Z'
];
export function suitSprite() {
  if (document.getElementById('suit-0')) return;
  const d = document.createElement('div');
  d.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' + SYMBOLS.map((p, i) => '<symbol id="suit-' + i + '" viewBox="0 0 100 100"><path d="' + p + '"/></symbol>').join('') + '</svg>';
  document.body.prepend(d.firstChild);
}

// A card face, Classic Clear: the rank and suit in two corners, then one large suit in the middle,
// or for a Jack, Queen or King its picture, shown twice (top half and upside-down bottom half).
// Shared by every card game and the lessons, so all cards look the same.
export function faceHTML(c) {
  suitSprite();
  const r = rank(c), s = suit(c), R = RANKS[r - 1];
  const sym = (cls) => '<svg' + (cls ? ' class="' + cls + '"' : '') + ' aria-hidden="true"><use href="#suit-' + s + '"/></svg>';
  const ix = (br) => '<span class="ix' + (br ? ' br' : '') + '"><b>' + R + '</b>' + sym() + '</span>';
  if (r > 10) {
    const half = '<i style="background-image:url(/assets/img/cards/' + R + 'shdc'[s] + '.webp)"></i>';
    return ix(false) + '<span class="art">' + half + half + '</span>' + ix(true);
  }
  return ix(false) + sym('cpip') + ix(true);
}
export const faceClass = (c) => 'pc' + (isRed(c) ? ' red' : '') + (rank(c) > 10 ? ' court' : rank(c) === 10 ? ' ten' : '');

// How far apart overlapping cards sit in a column, for a card `cw` wide: a face-up card shows its
// whole corner (rank and suit) with a little room; a face-down card shows a thin edge.
export const stackUp = (cw) => Math.round(cw * 0.04) + Math.max(11, Math.round(cw * 0.22)) + Math.max(4, Math.round(cw * 0.06));
export const stackDown = (cw) => Math.max(5, Math.round(cw * 1.4 * 0.08));
// The tightest a face-up card may be squeezed when a column runs long: the corner index still shows.
export const stackMin = (cw) => Math.round(cw * 0.04) + Math.max(11, Math.round(cw * 0.22)) + 2;

export const suitIcon = (s, cls = '') => '<svg class="' + cls + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-' + s + '"/></svg>';

// The games lay the cards out again when the window changes size. The table can also get wider or narrower on its
// own: styles that arrive late, or a turned phone that settles after the window said it had. Same answer then.
export function watchWidth(area) {
  if (typeof ResizeObserver === 'undefined') return;
  let seen = area.clientWidth;
  new ResizeObserver(() => {
    if (!area.clientWidth || area.clientWidth === seen) return;
    seen = area.clientWidth;
    window.dispatchEvent(new Event('resize'));
  }).observe(area);
}

// A card table: one element per card, placed by x/y in pixels inside `area`.
export class Table {
  constructor(area, { count = 52, ids = null } = {}) {
    suitSprite();
    this.area = area;
    this.els = new Map();
    this.idOf = new WeakMap();   // element → card id (a face-down card carries no id or face in the page)
    keyNav(area);
    watchWidth(area);
    const list = ids || Array.from({ length: count }, (_, i) => i);
    for (const id of list) {
      const el = document.createElement('div');
      el.className = 'pc back';
      el.style.display = 'none';
      area.appendChild(el);
      this.els.set(id, el);
      this.idOf.set(el, id);
    }
  }
  // place(id, x, y, { up, z, sel, lit, dim, label, tab })
  place(id, x, y, o = {}) {
    const el = this.els.get(id);
    if (!el) return;
    el.style.display = '';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.zIndex = String(o.z || 1);
    if (!o.up) {
      // face down: nothing in the page says which card it is (no suit colour, rank or id to inspect)
      if (el.className !== 'pc back' || el.firstChild) { el.className = 'pc back'; el.textContent = ''; el.removeAttribute('data-id'); }
    } else {
      // face up: draw the face, unless the game has just drawn its own (Spider's one- and two-suit faces)
      if (!el.firstChild) { el.className = faceClass(id % 52); el.innerHTML = faceHTML(id % 52); }
      el.dataset.id = String(id);
      el.classList.remove('back');
    }
    el.classList.toggle('face', !!o.up);
    el.classList.toggle('sel', !!o.sel);
    el.classList.toggle('lit', !!o.lit);
    el.classList.toggle('dim', !!o.dim);
    el.setAttribute('aria-label', o.up ? (o.name || name(id % 52)) + (o.label || '') : 'Face-down card');
    if (o.tab) { el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-pressed', String(!!o.sel)); }
    else { el.removeAttribute('tabindex'); el.removeAttribute('role'); el.removeAttribute('aria-pressed'); }
  }
  hide(id) { const el = this.els.get(id); if (el) el.style.display = 'none'; }
  hideAll() { this.els.forEach((el) => { el.style.display = 'none'; el.classList.remove('sel', 'lit'); }); }
  size(cw) {
    this.area.style.setProperty('--cw', cw + 'px');
    this.els.forEach((el) => { el.style.width = cw + 'px'; el.style.height = Math.round(cw * 1.4) + 'px'; });
  }
  idFrom(e) { const el = e.target.closest && e.target.closest('.pc'); return el && this.idOf.has(el) ? this.idOf.get(el) : null; }
}
// A dashed empty space on the table. Give it a `label` when tapping it does something (the deck):
// it is then a real button, so it can be reached with Tab and used with Enter or Space.
export function slotEl(area, cls = '', html = '', label = '') {
  const el = document.createElement(label ? 'button' : 'div');
  if (label) { el.type = 'button'; el.setAttribute('aria-label', label); }
  el.className = 'slot ' + cls;
  el.innerHTML = html;
  area.appendChild(el);
  return el;
}
// The height left for a card table: from its top to the bottom of the window (above the phone tab bar), so a
// game can size its cards to fit the screen. Never less than 240px.
export function roomBelow(el) {
  const maxed = document.body.classList.contains('maxed');
  const top = el.getBoundingClientRect().top + (maxed ? 0 : window.scrollY);
  const bar = document.querySelector('.tabbar');
  const below = !maxed && bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().height : 0;
  // in full screen the table can be scaled up (CSS zoom): the room is counted in the table's own pixels
  const z = el.currentCSSZoom || 1;
  return Math.max(240, Math.floor((window.innerHeight - top - below - (maxed ? 12 : 16)) / z));
}
// The biggest card width up to `cw` (but not under `min`) for which height(width) fits in `room`
export function fitWidth(cw, min, room, height) {
  while (cw > min && height(cw) > room) cw--;
  return cw;
}
// The card width for the cards on the table now: the usual width `cw`, or smaller when the tallest column
// (height(width) for the whole table) would run past the window. Never under 48px, so the cards stay easy to
// read and tap; past that the page scrolls. A table whose cards are already under 48px (a phone) is left alone.
export function fitColumns(cw, room, height) {
  if (height(cw) <= room) return cw;
  return fitWidth(cw, Math.min(cw, 48), room, height);
}
export function placeSlot(el, x, y, w, h) { el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.width = w + 'px'; el.style.height = h + 'px'; }

// ---------- Keyboard order on a card table ----------
// Tab and Shift+Tab move through the cards and spaces you can use in the order they sit on the table (the top
// row left to right, then each column top to bottom, or a hand left to right), not the order the cards were
// made in. The arrow keys move to the nearest one in that direction. Tab past the last one leaves the table.
export function keyNav(area) {
  if (area.dataset.keynav) return;
  area.dataset.keynav = '1';
  const items = () => [...area.querySelectorAll('[tabindex="0"], button.slot')]
    .filter((el) => !el.disabled && el.tabIndex >= 0 && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden')
    .map((el) => ({ el, r: el.getBoundingClientRect() }));
  const ordered = () => {
    const list = items();
    if (!list.length) return [];
    const top = Math.min(...list.map((o) => o.r.top));
    const band = (o) => (o.r.top < top + o.r.height / 2 ? 0 : 1);
    return list.sort((a, b) => band(a) - band(b) || (band(a) === 0 ? a.r.left - b.r.left : Math.round(a.r.left - b.r.left) || a.r.top - b.r.top)).map((o) => o.el);
  };
  // Tabbing in from outside lands on the first one in table order (or the last, with Shift+Tab),
  // whichever card happens to come first in the page.
  let back = false, tabbing = false;
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab') { back = e.shiftKey; tabbing = true; } }, true);
  document.addEventListener('pointerdown', () => { tabbing = false; }, true);
  area.addEventListener('focusin', (e) => {
    if (!tabbing || (e.relatedTarget && area.contains(e.relatedTarget))) return;
    const list = ordered();
    const want = back ? list[list.length - 1] : list[0];
    if (want && want !== e.target && list.includes(e.target)) want.focus();
  });
  area.addEventListener('keydown', (e) => {
    const cur = e.target.closest('[tabindex="0"], button.slot');
    if (!cur || !area.contains(cur)) return;
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const list = ordered();
      const i = list.indexOf(cur);
      if (i < 0) return;
      const j = i + (e.shiftKey ? -1 : 1);
      if (j >= 0 && j < list.length) { e.preventDefault(); list[j].focus(); return; }
      // leaving the table: only this element stays in the tab order for a moment, so the browser moves on from it
      const others = list.filter((el) => el !== cur);
      const saved = others.map((el) => [el, el.getAttribute('tabindex')]);
      others.forEach((el) => { el.tabIndex = -1; });
      setTimeout(() => saved.forEach(([el, t]) => { if (el.tabIndex === -1) { if (t == null) el.removeAttribute('tabindex'); else el.setAttribute('tabindex', t); } }));
      return;
    }
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dir) return;
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bestD = Infinity;
    for (const o of items()) {
      if (o.el === cur) continue;
      const dx = o.r.left + o.r.width / 2 - ax, dy = o.r.top + o.r.height / 2 - ay;
      const along = dx * dir[0] + dy * dir[1];
      if (along <= 2) continue;
      const across = Math.abs(dir[0] ? dy : dx);
      const d = along + across * 2.5;
      if (d < bestD) { bestD = d; best = o.el; }
    }
    if (best) { e.preventDefault(); best.focus(); }
  });
}
