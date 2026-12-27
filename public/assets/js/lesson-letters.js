// Letter Tiles in lessons: the rules (for the page and for tools/check-courses.mjs) and the board. Kept apart from
// lesson-rules.js and loaded only by Letter Tiles lessons, because it brings the word list with it.
//
// Position: { rows: ['...........', …] (11 rows of 11, '.' for empty; leave out for an empty board), rack: 'catszoe',
//             bag: how many tiles are left (30 if left out), theirs: tiles on the other player's rack (7) }.
// Squares are named by column a–k and row 1–11 from the top ('f6' is the star); rack tiles are 'r1' to 'r7'.
// A move is the tiles put down, in order of their squares: 'f6c g6a h6t'.
// Facts: score, words, cross (more than one word), seven (all seven tiles), out (the rack is empty and so is the bag),
//        best (no move with these tiles scores more).
import * as E from './letter-tiles-engine.js';

const N = E.N, COLS = 'abcdefghijk';
const nameOf = (r, c) => COLS[c] + (r + 1);
const fail = (msg) => { throw new Error(msg); };
const moveName = (placed) => placed.slice().sort((a, b) => a.r - b.r || a.c - b.c).map((p) => nameOf(p.r, p.c) + p.ch).join(' ');

export const letters = {
  kind: 'letters',
  load(p) {
    const rows = p.rows || Array.from({ length: N }, () => '.'.repeat(N));
    if (rows.length !== N || rows.some((r) => r.length !== N || /[^.a-z]/.test(r))) fail('Letter Tiles position needs 11 rows of 11: letters or dots');
    if (!/^[a-z]{1,7}$/.test(p.rack || '')) fail('Letter Tiles needs a rack of 1 to 7 letters');
    const board = rows.map((r) => [...r].map((ch) => (ch === '.' ? '' : ch)));
    // every run of letters on the board has to be a word, and the star has to be covered
    const runs = rows.concat(rows.map((_, c) => rows.map((r) => r[c]).join(''))).flatMap((l) => l.split('.')).filter((w) => w.length > 1);
    for (const w of runs) if (!E.valid(w)) fail(w + ' on the board isn’t in the word list');
    if (runs.length && !board[E.CENTRE][E.CENTRE]) fail('the words on the board don’t cover the star');
    const all = E.bag(), use = [...rows.join('').replace(/\./g, ''), ...p.rack];
    for (const ch of new Set(use)) if (use.filter((x) => x === ch).length > all.filter((x) => x === ch).length) fail('too many ' + ch + ' tiles');
    return { board, rack: [...p.rack], bag: p.bag ?? 30, theirs: p.theirs ?? 7, side: 0 };
  },
  toMove(s, placed) {
    const ev = E.evaluate(s.board, placed);
    return ev.ok ? { name: moveName(placed), placed, score: ev.score, words: ev.words } : null;
  },
  list(s) { return (s.all ||= E.allMoves(s.board, s.rack).map((m) => ({ name: moveName(m.placed), placed: m.placed, score: m.score, words: m.words }))); },
  find(s, name) {
    const placed = name.split(' ').map((t) => ({ r: Number(t.slice(1, -1)) - 1, c: COLS.indexOf(t[0]), ch: t.slice(-1) }));
    const left = s.rack.slice();
    for (const p of placed) { const k = left.indexOf(p.ch); if (k < 0) return null; left.splice(k, 1); }
    return this.toMove(s, placed);
  },
  apply(s, x) {
    const board = s.board.map((r) => r.slice()), rack = s.rack.slice();
    for (const p of x.placed) { board[p.r][p.c] = p.ch; rack.splice(rack.indexOf(p.ch), 1); }
    const f = { score: x.score, words: x.words, cross: x.words.length > 1, seven: x.placed.length === E.RACK, out: !rack.length && !s.bag };
    const list = () => this.list(s);
    Object.defineProperty(f, 'best', { get: () => x.score === list()[0].score });
    return { s: { board, rack, bag: s.bag, theirs: s.theirs, side: 0 }, f };
  },
  dests: () => [],
  isSquare: (n) => /^([a-k]([1-9]|1[01])|r[1-7])$/.test(n)
};

// tools: { base, sound } from learn-boards.js
export function lettersBoard(el, { base, sound }) {
  const b = base(el), A = letters;
  const LABEL = { dl: '2L', tl: '3L', dw: '2W', tw: '3W' }, SAY = { dl: 'double letter', tl: 'triple letter', dw: 'double word', tw: 'triple word' };
  let S, pending = [], sel = null, last = new Set(), note = '';
  el.className = 'lp-board lt-lesson';
  const tile = (ch) => '<b>' + ch + '</b><small>' + E.VALUES[ch] + '</small>';
  // the rack as it lies: a tile that's on the board leaves a gap, so the others don't move
  function render() {
    const live = b.live && !b.tapFn, put = new Map(pending.map((p) => [nameOf(p.r, p.c), p]));
    let h = '<div class="lt-board">';
    S.board.forEach((row, r) => row.forEach((ch, c) => {
      const at = nameOf(r, c), p = put.get(at), bon = E.BONUSES[r][c], star = r === E.CENTRE && c === E.CENTRE, on = ch || (p && p.ch);
      h += '<button type="button" class="lt-cell ' + bon + (star ? ' star' : '') + (ch ? ' filled' : '') + (p ? ' pend' : '') + (last.has(at) ? ' last' : '') + '" data-at="' + at + '" data-mark="' + (b.marks[at] || '') + '" tabindex="' + (b.tapFn || (live && (p || (!ch && sel != null))) ? 0 : -1) + '" aria-label="' + at.toUpperCase() + ': ' + (on ? on.toUpperCase() : star ? 'the star' : SAY[bon] || 'empty') + '">' +
        (on ? '<span class="lt-tile">' + tile(on) + '</span>' : star ? '<i>★</i>' : bon ? '<i>' + LABEL[bon] + '</i>' : '') + '</button>';
    }));
    h += '</div><div class="lt-rack">' + S.rack.map((ch, k) => (pending.some((p) => p.k === k) ? '<span class="lt-rtile gone"></span>'
      : '<button type="button" class="lt-rtile' + (sel === k ? ' sel' : '') + '" data-at="r' + (k + 1) + '" data-mark="' + (b.marks['r' + (k + 1)] || '') + '" aria-label="' + ch.toUpperCase() + ', ' + E.VALUES[ch] + (E.VALUES[ch] === 1 ? ' point' : ' points') + (sel === k ? ', selected' : '') + '"' + (live || b.tapFn ? '' : ' disabled') + '>' + tile(ch) + '</button>')).join('') + '</div>';
    if (live) {
      const ev = pending.length ? E.evaluate(S.board, pending) : null;
      h += '<div class="ltl-foot"><button type="button" class="btn btn-gold" data-do="play"' + (pending.length ? '' : ' disabled') + '>' + (ev && ev.ok ? 'Play for ' + ev.score : 'Play') + '</button>' +
        '<button type="button" class="btn btn-outline" data-do="back"' + (pending.length ? '' : ' disabled') + '>Take back</button>' +
        '<span class="cl-note" role="status">' + (note || (sel != null ? 'Now tap a square.' : pending.length ? '' : 'Tap a tile, then a square.')) + '</span></div>';
    }
    el.innerHTML = h;
  }
  function doMove(x, fromPerson) {
    const prev = { S, last }, r = A.apply(S, x);
    S = r.s; pending = []; sel = null; note = ''; last = new Set(x.placed.map((p) => nameOf(p.r, p.c)));
    if (fromPerson) b.marks = {};
    sound('capture');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { ({ S, last } = prev); render(); }, 900);
    return r.f;
  }
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-at], [data-do]');
    if (!t) return;
    const at = t.dataset.at, what = t.dataset.do;
    if (at && b.tapFn) return b.tapFn(at);
    if (!b.live) return;
    note = '';
    if (what === 'back') { pending = []; sel = null; sound('flip'); render(); } else if (what === 'play') {
      const ev = E.evaluate(S.board, pending);
      if (ev.ok) return doMove(A.toMove(S, pending.map(({ r, c, ch }) => ({ r, c, ch }))), true);
      note = ev.error + '.'; sound('error'); render();
    } else if (at[0] === 'r') { const k = Number(at.slice(1)) - 1; sel = sel === k ? null : k; sound('select'); render(); } else {
      const c = COLS.indexOf(at[0]), r = Number(at.slice(1)) - 1, i = pending.findIndex((p) => p.r === r && p.c === c);
      if (i >= 0) { pending.splice(i, 1); sel = null; sound('flip'); } else if (!S.board[r][c] && sel != null) { pending.push({ r, c, ch: S.rack[sel], k: sel }); sel = null; sound('place'); }
      render();
    }
    el.querySelector(at ? '[data-at="' + at + '"]' : '[data-do="' + what + '"]')?.focus({ preventScroll: true });
  });
  const reset = () => { pending = []; sel = null; note = ''; };
  return Object.assign(b, {
    set(p) { S = A.load(p); reset(); last = new Set(); render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; if (!on) reset(); render(); },
    side: () => 0
  });
}
