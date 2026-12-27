// Boards for lessons and puzzles: Chess, Checkers, Russian Checkers, Hex, Nine Men’s Morris, Dots and Boxes, Spades, Hearts, Gin Rummy, FreeCell, Mancala, Go, Reversi and Four in a Row, driven by the real rules engines.
//
// makeBoard(kind, el) returns:
//   set(position)       show a position (chess: FEN; checkers: 8 rows like '.b.b.b.b/...'; mancala: 14 numbers)
//   play(move)          make a move by its name (opponent replies, demonstrations); returns the move's facts or null
//   onMove(fn)          the person made a legal move: fn(name, facts). Return false from fn to undo it.
//   onTap(fn)           tap mode: fn(squareName) for any square (used by "tap every square…" steps)
//   interactive(on)     whether the person may move
//   mark(map)           highlight squares/pits: { e4: 'good' | 'bad' | 'hint' | 'target' }
//   turn(on)            Chess and the Checkers games: look from the other side (the review of a game played second)
//   moves()             the legal moves for the side to move, by name
// Move names: chess 'e2e4' ('e7e8q' to promote); checkers 'c3-d4' or 'c3-e5-c7' for jumps; mancala '1'–'6' for
// the bottom pits left to right ('t1'–'t6' for the top player's pits, from their left).
// Facts: { check, mate, capture, castle, promote, king, again, captured (count) }
import * as C from './chess-engine.js';
import { pieceSvg, PIECE_NAME } from './chess-pieces.js';
import * as CK from './checkers-engine.js';
import * as RK from './russian-checkers-engine.js';
import * as BK from './brazilian-checkers-engine.js';
import * as M from './mancala-rules.js';
import { RULES } from './lesson-rules.js';
import * as BGE from './backgammon-engine.js';
import * as D5 from './dice5-engine.js';
import { makeDie, paintDie } from './dice-ui.js';   // Go, Reversi, Four in a Row (positions and move names documented there)
import { play as sound } from './sound.js';
import { slideIn, popIn } from './game-ui.js';
import { hexBoardSvg } from './hex-board.js';
import { squareLabels, pointLabels, columnLabels, pitLabels, GO_LETTERS } from './board-labels.js';
import * as MORRIS from './morris-board.js';
import { dotsSvg } from './dots-board.js';
import { faceHtml as tileFace, NAMES as TILE_NAMES } from './tile-faces.js';
import { faceHTML, faceClass } from './cards.js';   // the same card faces as the card games   // moves slide and stones pop in, as in the games

const FILES = 'abcdefgh';
const nameOf = (i) => FILES[i % 8] + (8 - Math.floor(i / 8));
const indexOf = (n) => (8 - Number(n[1])) * 8 + FILES.indexOf(n[0]);
const CROWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18l-1.6-10.5-4.6 4.2L12 4.5 9.2 11.7 4.6 7.5z"/></svg>';

function base(el) {
  return { el, moveFn: null, tapFn: null, live: false, marks: {} };
}

// ---------- Chess ----------
function chessBoard(el) {
  const b = base(el);
  let S, sel = null, legalNow = [], last = null, promoFor = null;
  el.className = 'cs-board lp-board';
  el.setAttribute('role', 'group');
  const cells = [];
  for (let i = 0; i < 64; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cs ' + ((Math.floor(i / 8) + i) % 2 ? 'dk' : 'lt');
    btn.addEventListener('click', () => tap(i));
    btn.dataset.rank = String(8 - Math.floor(i / 8));
    btn.dataset.file = FILES[i % 8];
    if (i % 8 === 0) btn.classList.add('edge-rank');
    if (i >= 56) btn.classList.add('edge-file');
    el.appendChild(btn);
    cells.push(btn);
  }
  function turn(on) {
    el.classList.toggle('flipped', on);
    cells.forEach((c, i) => { c.classList.toggle('edge-rank', i % 8 === (on ? 7 : 0)); c.classList.toggle('edge-file', on ? i < 8 : i >= 56); });
  }
  const facts = (m, next) => {
    const st = C.status(next);
    return { check: C.inCheck(next), mate: st.over && st.reason === 'checkmate', stalemate: st.over && st.reason === 'stalemate', capture: !!m.captured, castle: !!m.castle, promote: !!m.promo };
  };
  const uci = (m) => nameOf(m.from) + nameOf(m.to) + (m.promo ? m.promo.toLowerCase() : '');
  function render() {
    const dests = sel != null ? legalNow.filter((m) => m.from === sel).map((m) => m.to) : [];
    const check = C.inCheck(S) ? S.board.indexOf(S.turn === 'w' ? 'K' : 'k') : -1;
    for (let i = 0; i < 64; i++) {
      const p = S.board[i], c = cells[i];
      c.innerHTML = (p ? pieceSvg(p) : '') + (dests.includes(i) ? '<i class="' + (p ? 'cap' : 'dot') + '"></i>' : '');
      c.classList.toggle('sel', i === sel);
      c.classList.toggle('last', !!last && (i === last.from || i === last.to));
      c.classList.toggle('chk', i === check);
      const mk = b.marks[nameOf(i)];
      c.dataset.mark = mk || '';
      c.setAttribute('aria-label', nameOf(i) + (p ? ', ' + (p === p.toUpperCase() ? 'white ' : 'black ') + PIECE_NAME[p.toLowerCase()] : '') + (dests.includes(i) ? ', move here' : ''));
    }
  }
  function doMove(m, fromPerson) {
    const next = C.make(S, m);
    const f = facts(m, next);
    const prev = { S, last };
    S = next; last = m; sel = null; legalNow = C.legal(S);
    sound(m.captured ? 'capture' : m.castle ? 'king' : 'move');
    render();
    slideIn(cells[m.to].querySelector('svg'), cells[m.from], 240);
    if (m.castle) { const row = m.from >> 3, [rf, rt] = m.castle === 'k' ? [row * 8 + 7, row * 8 + 5] : [row * 8, row * 8 + 3]; slideIn(cells[rt].querySelector('svg'), cells[rf], 240); }
    if (fromPerson && b.moveFn && b.moveFn(uci(m), f) === false) {
      // the lesson rejected it: put the board back
      setTimeout(() => { S = prev.S; last = prev.last; legalNow = C.legal(S); render(); }, 650);
    }
    return f;
  }
  function tap(i) {
    if (b.tapFn) return b.tapFn(nameOf(i));
    if (!b.live) return;
    const p = S.board[i];
    if (sel != null) {
      const ms = legalNow.filter((m) => m.from === sel && m.to === i);
      if (ms.length) return doMove(ms.find((m) => !m.promo || m.promo.toLowerCase() === 'q') || ms[0], true);
    }
    if (p && (p === p.toUpperCase()) === (S.turn === 'w') && legalNow.some((m) => m.from === i)) { sel = i; sound('select'); }
    else sel = null;
    render();
  }
  return Object.assign(b, {
    set(fen) { S = C.fromFen(fen); sel = null; last = null; legalNow = C.legal(S); render(); },
    play(name) {
      const m = legalNow.find((x) => uci(x) === name || (uci(x) === name + 'q'));
      return m ? doMove(m, false) : null;
    },
    moves: () => legalNow.map(uci),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; if (!on) sel = null; render(); },
    turn,
    side: () => S.turn
  });
}

// ---------- Checkers ----------
// Position rows, top (row 8) first: '.' empty, 'g' gold man, 'G' gold king, 'b' black man, 'B' black king.
// Gold moves up the board and always moves first in a lesson.
export function checkersFrom(rows) {
  const out = new Array(64).fill(0);
  rows.split('/').forEach((row, r) => [...row].forEach((ch, c) => { out[r * 8 + c] = { g: 1, G: 2, b: -1, B: -2 }[ch] || 0; }));
  return out;
}
// K: the rules engine (checkers-engine.js, or the Russian or Brazilian one)
function checkersBoard(el, K = CK) {
  const b = base(el);
  let B, side = 1, partial = [], last = null;
  el.className = 'grid8 ck lp-board';
  el.setAttribute('role', 'group');
  const cells = [];
  for (let i = 0; i < 64; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = K.isDark(i) ? 'dark' : 'light';
    btn.addEventListener('click', () => tap(i));
    el.appendChild(btn);
    cells.push(btn);
  }
  squareLabels(el);
  const name = (m) => m.path.map(nameOf).join('-');
  const legal = () => K.legalMoves(B, side);
  function render() {
    const moves = b.live ? legal() : [];
    const matching = moves.filter((m) => partial.every((p, k) => m.path[k] === p));
    const pickable = new Set(partial.length <= 1 ? moves.map((m) => m.path[0]) : []);
    const targets = new Set(partial.length ? matching.map((m) => m.path[partial.length]).filter((x) => x !== undefined) : []);
    for (let i = 0; i < 64; i++) {
      const c = cells[i], p = B[i];
      let h = '';
      if (p) h = '<span class="piece ' + (p > 0 ? 'you' : 'cpu') + '">' + (Math.abs(p) === 2 ? CROWN : '') + '</span>';
      else if (targets.has(i)) h = '<span class="hint-dot"></span>';
      c.innerHTML = h;
      c.classList.toggle('sel', partial.includes(i));
      c.classList.toggle('last', !!last && last.includes(i));
      c.classList.toggle('can', b.tapFn ? K.isDark(i) : pickable.has(i) || targets.has(i));
      c.dataset.mark = b.marks[nameOf(i)] || '';
      c.setAttribute('aria-label', nameOf(i) + (p ? ', ' + (p > 0 ? 'gold ' : 'black ') + (Math.abs(p) === 2 ? 'king' : 'piece') : ''));
    }
  }
  function doMove(m, fromPerson) {
    const before = B[m.path[0]];
    const prev = { B, side, last };
    B = K.applyMove(B, m);
    const after = B[m.path[m.path.length - 1]];
    const f = { capture: m.caps.length > 0, captured: m.caps.length, king: Math.abs(before) === 1 && Math.abs(after) === 2 };
    last = m.path; partial = [];
    side = -side;
    f.win = K.legalMoves(B, side).length === 0;
    sound(m.caps.length ? 'capture' : 'move');
    if (f.king) sound('king', 0.2);
    render();
    slideIn(cells[m.path[m.path.length - 1]].querySelector('.piece'), m.path.slice(0, -1).map((i) => cells[i]), 190);
    if (fromPerson && b.moveFn && b.moveFn(name(m), f) === false) {
      setTimeout(() => { B = prev.B; side = prev.side; last = prev.last; render(); }, 650);
    }
    return f;
  }
  function tap(i) {
    if (b.tapFn) return b.tapFn(nameOf(i));
    if (!b.live) return;
    const moves = legal();
    const firsts = new Set(moves.map((m) => m.path[0]));
    if (partial.length <= 1 && firsts.has(i)) { partial = partial[0] === i ? [] : [i]; if (partial.length) sound('select'); render(); return; }
    if (!partial.length) return;
    const matching = moves.filter((m) => partial.every((p, k) => m.path[k] === p));
    if (!matching.some((m) => m.path[partial.length] === i)) return;
    partial = partial.concat(i);
    const done = matching.find((m) => m.path.length === partial.length && m.path[partial.length - 1] === i);
    if (done) doMove(done, true); else render();
  }
  return Object.assign(b, {
    set(rows, toMove = 1) { B = Array.isArray(rows) ? rows.slice() : checkersFrom(rows); side = toMove; partial = []; last = null; render(); },
    play(n) {
      const m = legal().find((x) => name(x) === n);
      return m ? doMove(m, false) : null;
    },
    moves: () => legal().map(name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; partial = []; render(); },
    turn(on) { el.classList.toggle('flipped', on); },
    side: () => side
  });
}

// ---------- Mancala ----------
function mancalaBoard(el) {
  const b = base(el);
  let P, turn = 0, last = -1;
  el.className = 'mc-board lp-board';
  el.setAttribute('role', 'group');
  const order = [13, 12, 11, 10, 9, 8, 7, 0, 1, 2, 3, 4, 5, 6];
  const els = [];
  order.forEach((i) => {
    const node = document.createElement(i === 6 || i === 13 ? 'div' : 'button');
    node.className = 'mc-pit' + (i === 6 || i === 13 ? ' store' : '');
    node.dataset.i = String(i);
    if (node.tagName === 'BUTTON') { node.type = 'button'; node.addEventListener('click', () => tap(i)); }
    node.innerHTML = '<span class="seeds"></span><b>0</b>';
    els[i] = node;
  });
  const top = document.createElement('div'); top.className = 'mc-row top';
  const bot = document.createElement('div'); bot.className = 'mc-row bot';
  [12, 11, 10, 9, 8, 7].forEach((i) => top.appendChild(els[i]));
  [0, 1, 2, 3, 4, 5].forEach((i) => bot.appendChild(els[i]));
  el.append(els[13], top, bot, els[6]);
  pitLabels(els.slice(0, 6));
  const pitName = (i) => (i <= 5 ? String(i + 1) : 't' + (13 - i));
  const pitIndex = (n) => (n[0] === 't' ? 13 - Number(n.slice(1)) : Number(n) - 1);
  function seeds(n, cap = 24) {   // at most 24 seeds drawn in a pit, all 48 in a store, as on the game page
    let h = '';
    const shown = Math.min(n, cap);
    for (let k = 0; k < shown; k++) {
      const a = k * 2.399, r = 15 * Math.sqrt((k + 0.5) / Math.max(shown, 6));
      h += '<i style="left:' + (50 + Math.cos(a) * r * 2.4).toFixed(1) + '%;top:' + (50 + Math.sin(a) * r * 2.4).toFixed(1) + '%;--h:' + ((k * 47) % 360) + '"></i>';
    }
    return h;
  }
  function render() {
    for (let i = 0; i < 14; i++) {
      const node = els[i];
      node.querySelector('.seeds').innerHTML = seeds(P[i], i === 6 || i === 13 ? 48 : 24);
      node.querySelector('b').textContent = String(P[i]);
      const can = b.tapFn ? !(i === 6 || i === 13) : b.live && M.own(turn, i) && P[i] > 0;
      node.classList.toggle('can', can);
      node.classList.toggle('last', i === last);
      node.dataset.mark = b.marks[i === 6 ? 'store' : i === 13 ? 'tstore' : pitName(i)] || '';
      if (node.tagName === 'BUTTON') node.disabled = !can;
      node.setAttribute('aria-label', (i === 6 ? 'Your store' : i === 13 ? 'Opponent’s store' : (i <= 5 ? 'Your pit ' : 'Opponent pit ') + pitName(i).replace('t', '')) + ': ' + P[i]);
    }
  }
  function doMove(i, fromPerson) {
    const prev = { P, turn, last };
    const r = M.sow(P, turn, i);
    P = r.b; last = r.last;
    const f = { again: r.again, capture: r.captured > 0, captured: r.captured, store: P[6] };
    if (!r.again) turn = 1 - turn;
    sound(r.captured ? 'capture' : 'place');
    render();
    if (fromPerson && b.moveFn && b.moveFn(pitName(i), f) === false) {
      setTimeout(() => { P = prev.P; turn = prev.turn; last = prev.last; render(); }, 650);
    }
    return f;
  }
  function tap(i) {
    if (b.tapFn) return b.tapFn(pitName(i));
    if (!b.live || !M.own(turn, i) || !P[i]) return;
    doMove(i, true);
  }
  return Object.assign(b, {
    set(pits) { P = pits.slice(); turn = 0; last = -1; render(); },
    play(n) { const i = pitIndex(n); return M.own(turn, i) && P[i] ? doMove(i, false) : null; },
    moves: () => M.moves(P, turn).map(pitName),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; render(); },
    side: () => turn
  });
}

// ---------- Go, Reversi, Four in a Row ----------
// One board for the three, on the shared lesson rules; each draws itself like its game page.
function ruleBoard(kind, el) {
  const b = base(el);
  const A = RULES[kind];
  let S, last = null, extra = new Set();
  const n = A.cells.length;
  el.className = (kind === 'go' ? 'go-board' : kind === 'reversi' ? 'grid8 rv' : kind === 'gomoku' ? 'gm-board' : 'board c4-lesson') + ' lp-board';
  el.setAttribute('role', 'group');
  const cells = [];
  for (let i = 0; i < n; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    if (kind === 'go') {
      const r = Math.floor(i / 9), c = i % 9;
      btn.className = 'gp' + ([2, 4, 6].includes(r) && [2, 4, 6].includes(c) && (r === 4) === (c === 4) ? ' star' : '');
    } else if (kind === 'gomoku') btn.className = 'gm';
    else btn.innerHTML = '<span></span>';
    btn.addEventListener('click', () => tap(i));
    el.appendChild(btn);
    cells.push(btn);
  }
  if (kind === 'reversi') squareLabels(el, { top: 1, checks: false });
  else if (kind === 'gomoku') pointLabels(el);
  else if (kind === 'go') pointLabels(el, 9, GO_LETTERS);
  else if (kind === 'c4') columnLabels(el);
  const legal = () => (b.live ? A.list(S) : []);
  function render() {
    const can = new Set(legal().map((x) => (kind === 'c4' ? x.c : x.i)));
    for (let i = 0; i < n; i++) {
      const v = S.b[i], c = cells[i], nm = A.name(i);
      if (kind === 'go') {
        c.className = 'gp' + (c.classList.contains('star') ? ' star' : '') + (v === 1 ? ' bk' : v === 2 ? ' wh' : '') + (i === last ? ' last' : '');
        c.disabled = !!v;   // empty points stay tappable; tap() decides what a tap does
        c.setAttribute('aria-label', nm + (v ? (v === 1 ? ', black' : ', white') : ''));
      } else if (kind === 'gomoku') {
        c.className = 'gm' + (v === 1 ? ' p1' : v === 2 ? ' p2' : '') + (i === last ? ' last' : '') + (extra.has(i) ? ' win' : '');
        c.disabled = !!v && !b.tapFn;
        c.setAttribute('aria-label', nm + (v === 1 ? ', black' : v === 2 ? ', white' : ''));
      } else if (kind === 'reversi') {
        c.firstChild.className = v === 1 ? 'disc you' : v === -1 ? 'disc cpu' : can.has(i) ? 'move-dot' : '';
        c.classList.toggle('last', i === last);
        c.classList.toggle('flip', extra.has(i));
        c.classList.toggle('can', !!b.tapFn || can.has(i));
        c.setAttribute('aria-label', nm + (v === 1 ? ', black' : v === -1 ? ', white' : can.has(i) ? ', you can play here' : ''));
      } else {
        c.firstChild.className = 'disc' + (v === 1 ? ' p1' : v === 2 ? ' p2' : '') + (extra.has(i) ? ' win' : '') + (i === last ? ' drop' : '');
        c.disabled = !S.b[i % 7] ? false : !b.tapFn;   // full columns can't take a disc
        c.setAttribute('aria-label', 'Column ' + (i % 7 + 1) + ', ' + nm + (v === 1 ? ', black' : v === 2 ? ', white' : ''));
      }
      c.dataset.mark = b.marks[nm] || (kind === 'c4' && i >= 35 ? b.marks[String(i % 7 + 1)] || '' : '');
    }
  }
  function doMove(x, fromPerson) {
    const prev = { S, last, extra };
    const r = A.apply(S, x);
    S = r.s;
    last = kind === 'c4' ? r.cell : x.i;
    extra = new Set(kind === 'reversi' ? r.flips : kind === 'c4' || kind === 'gomoku' ? r.line || [] : []);
    sound(kind === 'go' || kind === 'gomoku' ? (r.f.capture ? 'capture' : 'place') : kind === 'reversi' ? 'flip' : 'drop');
    render();
    if (kind === 'go' || kind === 'gomoku') popIn(cells[x.i], 200);
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) {
      setTimeout(() => { S = prev.S; last = prev.last; extra = prev.extra; render(); }, 650);
    }
    return r.f;
  }
  function tap(i) {
    if (b.tapFn) return b.tapFn(A.name(i));
    if (!b.live) return;
    const x = legal().find((m) => (kind === 'c4' ? m.c === i % 7 : m.i === i));
    if (x) doMove(x, true);
  }
  return Object.assign(b, {
    set(p) { S = A.load(p); last = null; extra = new Set(); render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; render(); },
    side: () => S.side
  });
}

// ---------- Sudoku ----------
// Tap an empty cell, then a number. A clashing number counts as a wrong answer and is taken back.
function sudokuBoard(el) {
  const b = base(el);
  const A = RULES.sudoku;
  let S, givens = [], sel = null, last = null, flash = null;
  el.className = 'sdk-lesson lp-board';
  el.innerHTML = '';
  const grid = document.createElement('div'); grid.className = 'sdk';
  const pad = document.createElement('div'); pad.className = 'sdk-pad';
  el.append(grid, pad);
  const boxes = Array.from({ length: 9 }, () => { const d = document.createElement('div'); d.className = 'sdk-box'; grid.appendChild(d); return d; });
  const cells = [];
  for (let i = 0; i < 81; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sdk-cell';
    btn.dataset.i = String(i);
    btn.addEventListener('click', () => tap(i));
    boxes[Math.floor(i / 27) * 3 + Math.floor((i % 9) / 3)].appendChild(btn);
    cells.push(btn);
  }
  for (let v = 1; v <= 9; v++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pad-num';
    btn.innerHTML = '<b>' + v + '</b>';
    btn.setAttribute('aria-label', 'Enter ' + v);
    btn.addEventListener('click', () => enter(v));
    pad.appendChild(btn);
  }
  function notesFor(i) {
    if (!S.notes || S.g[i]) return '';
    const n = S.notes === 'auto' ? A.candidates(S.g, i).join('') : S.notes[A.name(i)] || '';
    if (!n) return '';
    return '<span class="notes">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map((v) => {
      if (!n.includes(String(v))) return '<i></i>';
      const cls = String(S.cut[A.name(i)] || '').includes(v) ? 'out' : S.focus.includes(v) && (S.focus.length === 1 || ['hint', 'good'].includes(b.marks[A.name(i)])) ? 'eye' : '';
      return '<i' + (cls ? ' class="' + cls + '"' : '') + '>' + v + '</i>';
    }).join('') + '</span>';
  }
  function render() {
    const selVal = sel != null ? S.g[sel] : 0;
    for (let i = 0; i < 81; i++) {
      const c = cells[i], v = S.g[i], nm = A.name(i);
      c.innerHTML = v ? String(v) : notesFor(i);
      c.classList.toggle('given', !!v && givens[i]);
      c.classList.toggle('mine', !!v && !givens[i]);
      c.classList.toggle('sel', i === sel);
      c.classList.toggle('peer', sel != null && i !== sel && (Math.floor(i / 9) === Math.floor(sel / 9) || i % 9 === sel % 9));
      c.classList.toggle('last', i === last);
      c.classList.toggle('bad', i === flash);
      c.dataset.mark = b.marks[nm] || '';
      c.setAttribute('aria-label', 'Row ' + (Math.floor(i / 9) + 1) + ', column ' + (i % 9 + 1) + (v ? ', ' + v : ', empty'));
    }
    pad.classList.toggle('off', !(b.live && sel != null));
  }
  function doMove(x, fromPerson) {
    const prev = { S, last };
    const r = A.apply(S, x);
    S = r.s; last = x.i; sel = null;
    sound('place');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) {
      setTimeout(() => { S = prev.S; last = prev.last; render(); }, 650);
    }
    return r.f;
  }
  function tap(i) {
    if (b.tapFn) return b.tapFn(A.name(i));
    if (!b.live || S.g[i]) return;
    sel = sel === i ? null : i;
    if (sel != null) sound('select');
    render();
  }
  function enter(v) {
    if (!b.live || sel == null) return;
    const name = A.name(sel) + '=' + v;
    const x = A.find(S, name);
    if (x) return doMove(x, true);
    // a clash: show it, count it as a wrong answer, then clear it
    const i = sel;
    S = { ...S, g: S.g.map((w, k) => (k === i ? v : w)) };
    flash = i; sel = null;
    render();
    if (b.moveFn) b.moveFn(name, { clash: true });
    setTimeout(() => { S = { ...S, g: S.g.map((w, k) => (k === i ? 0 : w)) }; flash = null; render(); }, 650);
  }
  return Object.assign(b, {
    set(p) { S = A.load(p); givens = S.g.map(Boolean); sel = null; last = null; flash = null; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; if (!on) sel = null; render(); },
    side: () => 0
  });
}

// ---------- Backgammon ----------
// Drawn like the game page. Tap a checker, then where it goes, once per die; when the roll is used up the
// whole play is reported, e.g. '8/5 6/5'. Points, the bar and the tray can be tapped in tap steps too.
function backgammonBoard(el) {
  const b = base(el);
  const A = RULES.backgammon;
  let T, cur, made = [], sel = null, lastTo = [];
  el.className = 'bg-lesson lp-board';
  el.innerHTML = '<svg class="bg-board" viewBox="0 0 300 220" role="group" aria-label="Backgammon board"></svg><div class="bg-ldice"></div>';
  const svg = el.querySelector('svg');
  const dieEls = [makeDie(el.querySelector('.bg-ldice')), makeDie(el.querySelector('.bg-ldice'))];
  const colX = (col) => 10 + col * 20 + (col >= 6 ? 20 : 0);
  const spot = (i) => (i < 12 ? { col: 11 - i, top: false } : { col: i - 12, top: true });
  const zone = (i) => { const { col, top } = spot(i); return { x: colX(col) + 1, y: top ? 9 : 127, w: 18, h: 84 }; };
  const ZONES = { bar: { x: 131, y: 10, w: 18, h: 200 }, off: { x: 274, y: 112, w: 20, h: 100 } };
  let stat = '<rect x="0" y="0" width="300" height="220" rx="8" class="frame"/><rect x="8" y="8" width="122" height="204" class="felt"/><rect x="150" y="8" width="122" height="204" class="felt"/>' +
    '<rect x="130" y="8" width="20" height="204" class="bar"/><rect x="274" y="8" width="20" height="204" rx="3" class="tray"/>';
  for (let i = 0; i < 24; i++) {
    const { col, top } = spot(i), x = colX(col);
    stat += '<polygon points="' + (top ? x + ',8 ' + (x + 20) + ',8 ' + (x + 10) + ',92' : x + ',212 ' + (x + 20) + ',212 ' + (x + 10) + ',128') + '" class="pt ' + (i % 2 ? 'p1' : 'p2') + '"/>' +
      '<text x="' + (x + 10) + '" y="' + (top ? 5.8 : 218.6) + '" class="lbl">' + (i + 1) + '</text>';
  }
  svg.innerHTML = stat + '<g class="bgl-marks"></g><g class="bgl-ck"></g><g class="bgl-hl"></g><g class="bgl-hit"></g>';
  // invisible tap targets: 24 points, the bar and the tray
  let hits = '';
  for (let i = 0; i < 24; i++) { const z = zone(i); hits += '<rect data-at="' + i + '" x="' + (z.x - 1) + '" y="' + (z.y - 1) + '" width="20" height="86" fill="transparent"><title>Point ' + (i + 1) + '</title></rect>'; }
  hits += '<rect data-at="bar" x="130" y="8" width="20" height="204" fill="transparent"><title>Bar</title></rect><rect data-at="off" x="274" y="8" width="20" height="204" fill="transparent"><title>Borne off</title></rect>';
  svg.querySelector('.bgl-hit').innerHTML = hits;
  svg.addEventListener('click', (e) => { const r = e.target.closest('[data-at]'); if (r) tap(r.dataset.at === 'bar' || r.dataset.at === 'off' ? r.dataset.at : Number(r.dataset.at)); });
  const ptName = (at) => (typeof at === 'number' ? String(at + 1) : at);
  const box = (z, cls) => '<rect x="' + z.x + '" y="' + z.y + '" width="' + z.w + '" height="' + z.h + '" class="' + cls + '"/>';
  // next single moves allowed, given what has been played so far this turn
  function nextMoves() {
    if (!T.dice || !b.live) return [];
    const all = BGE.plays(T.s, 0, T.dice, false);
    const out = [], seen = new Set();
    all.forEach((p) => {
      if (!made.every((m, j) => p.seq[j] && String(p.seq[j].from) === String(m.from) && String(p.seq[j].to) === String(m.to))) return;
      const m = p.seq[made.length];
      if (m && !seen.has(m.from + '>' + m.to)) { seen.add(m.from + '>' + m.to); out.push(m); }
    });
    return out;
  }
  function render() {
    const disc = (x, y, side, cls = '', label = '') => '<g class="ck s' + side + ' ' + cls + '"><circle cx="' + x + '" cy="' + y + '" r="8.6"/><circle cx="' + x + '" cy="' + y + '" r="5.4" class="ring"/>' + (label ? '<text x="' + x + '" y="' + (y + 2.6) + '" class="cnt">' + label + '</text>' : '') + '</g>';
    let h = '';
    for (let i = 0; i < 24; i++) {
      const n = Math.abs(cur.pts[i]);
      if (!n) continue;
      const side = cur.pts[i] > 0 ? 0 : 1, x = colX(spot(i).col) + 10, top = spot(i).top, shown = Math.min(n, 5);
      for (let k = 0; k < shown; k++) h += disc(x, top ? 17 + k * 17 : 203 - k * 17, side, (sel === i && k === shown - 1 ? 'sel' : '') + (lastTo.includes(i) && k === shown - 1 ? ' moved' : ''), k === shown - 1 && n > 5 ? String(n) : '');
    }
    [0, 1].forEach((side) => { for (let k = 0; k < Math.min(cur.bar[side], 3); k++) h += disc(140, side === 0 ? 70 - k * 17 : 150 + k * 17, side, sel === 'bar' && side === 0 && k === 0 ? 'sel' : '', k === 0 && cur.bar[side] > 3 ? String(cur.bar[side]) : ''); });
    [0, 1].forEach((side) => { for (let k = 0; k < cur.off[side]; k++) { const y = side === 0 ? 209 - k * 6 : 11 + k * 6; h += '<rect x="276" y="' + (side === 0 ? y - 4.6 : y) + '" width="16" height="4.6" rx="1.2" class="offck s' + side + '"/>'; } });
    svg.querySelector('.bgl-ck').innerHTML = h;
    let mk = '';
    for (const [k, v] of Object.entries(b.marks)) { const z = k === 'bar' || k === 'off' ? ZONES[k] : zone(Number(k) - 1); if (z) mk += box(z, 'mk ' + v); }
    svg.querySelector('.bgl-marks').innerHTML = mk;
    let hl = '';
    const nx = nextMoves();
    if (sel == null) new Set(nx.map((m) => m.from)).forEach((f) => { hl += box(f === 'bar' ? { x: 131, y: 10, w: 18, h: 98 } : zone(f), 'can'); });
    else nx.filter((m) => m.from === sel).forEach((m) => { hl += box(m.to === 'off' ? ZONES.off : zone(m.to), 'dest'); });
    svg.querySelector('.bgl-hl').innerHTML = hl;
    const used = made.map((m) => m.d);
    dieEls.forEach((d, k) => {
      el.querySelector('.bg-ldice').hidden = !T.dice;
      const v = T.dice ? T.dice[k] : 0;
      const dim = T.dice ? (T.dice[0] === T.dice[1] ? used.length >= (k === 0 ? 2 : 4) : used.includes(v)) : false;
      paintDie(d, v, { dim });
    });
  }
  function finishPlay(fromPerson) {
    const key = A.key(cur);
    const x = A.list(T).find((p) => A.key(p.end) === key);
    const r = A.apply(T, x);
    const start = T;
    T = { ...r.s, s: cur };
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) {
      setTimeout(() => { T = start; cur = start.s; made = []; lastTo = []; sel = null; render(); }, 650);
    }
    render();
    return r.f;
  }
  function step(m, fromPerson) {
    const hit = typeof m.to === 'number' && cur.pts[m.to] === -1;
    cur = BGE.apply(cur, 0, { ...m });
    made.push(m); lastTo.push(m.to); sel = null;
    sound(hit ? 'capture' : 'move');
    if (!nextMoves().length) return finishPlay(fromPerson);
    render();
    return null;
  }
  function tap(at) {
    if (b.tapFn) return b.tapFn(ptName(at));
    if (!b.live) return;
    const nx = nextMoves();
    if (sel != null) {
      const m = nx.find((x) => x.from === sel && x.to === at);
      if (m) return step(m, true);
    }
    sel = nx.some((x) => x.from === at) && sel !== at ? at : null;
    if (sel != null) sound('select');
    render();
  }
  return Object.assign(b, {
    set(p) { T = A.load(p); cur = T.s; made = []; sel = null; lastTo = []; render(); },
    play(name) {
      const x = A.find(T, name);
      if (!x) return null;
      cur = x.end; made = x.seq.slice(); lastTo = x.seq.map((m) => m.to);
      return finishPlay(false);
    },
    moves: () => A.list(T).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; if (!on) sel = null; else { cur = T.s; made = []; lastTo = []; } render(); },
    side: () => T.side
  });
}

// ---------- Solitaire ----------
// A card table like the game page. Tap a card (or the deck to draw), then where it should go.
const SUIT_SVG = ['M12 2C9 6 3 9.5 3 14a4.5 4.5 0 0 0 7.6 3.2c-.3 1.9-1 3.3-2.6 4.8h8c-1.6-1.5-2.3-2.9-2.6-4.8A4.5 4.5 0 0 0 21 14c0-4.5-6-8-9-12z',
  'M12 21.5s-7.6-4.8-9.7-9.4C.7 8.5 2.7 4 6.7 4c2.3 0 3.8 1.3 5.3 3.2C13.5 5.3 15 4 17.3 4c4 0 6 4.5 4.4 8.1-2.1 4.6-9.7 9.4-9.7 9.4z',
  'M12 1.5l8.5 10.5L12 22.5 3.5 12z',
  'M12 2.5a4.3 4.3 0 0 0-3.7 6.5A4.3 4.3 0 1 0 10.6 16c-.3 2.3-1.1 4-2.8 5.5h8.4c-1.7-1.5-2.5-3.2-2.8-5.5a4.3 4.3 0 1 0 2.3-7A4.3 4.3 0 0 0 12 2.5z'];
const suitIcon = (su, cls = '') => '<svg viewBox="0 0 24 24"' + (cls ? ' class="' + cls + '"' : '') + ' aria-hidden="true"><path d="' + SUIT_SVG[su] + '"/></svg>';
function solitaireBoard(el) {
  const b = base(el);
  const A = RULES.solitaire;
  let T, sel = null, lastCard = null;
  el.className = 'sol-lesson lp-board';
  el.innerHTML = '<div class="sl-top"></div><div class="sl-tab"></div>';
  // card width comes from the CSS (--cw, sized to the table with container units)
  const face = (n) => {
    const code = A.cardCode(n);
    return '<button type="button" class="' + faceClass(n) + ' face' + (sel === code ? ' sel' : '') + (lastCard === code ? ' moved' : '') + '" data-at="' + code + '" data-mark="' + (b.marks[code] || '') + '" aria-label="' + code + '">' +
      faceHTML(n) + '</button>';
  };
  const slot = (at, inner, label) => '<button type="button" class="sl-slot" data-at="' + at + '" data-mark="' + (b.marks[at] || '') + '" aria-label="' + label + '">' + (inner || '') + '</button>';
  function render() {
    const k = T.k;
    const top = (arr) => arr[arr.length - 1];
    let h = '<div class="sl-pile">' + (k.stock.length ? '<button type="button" class="pc back" data-at="stock" data-mark="' + (b.marks.stock || '') + '" aria-label="Deck, ' + k.stock.length + ' cards"></button>' : slot('stock', '<svg viewBox="0 0 24 24" class="recycle" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>', 'Deck: turn the pile over')) + '</div>';
    h += '<div class="sl-pile">' + (k.waste.length ? face(top(k.waste)) : slot('waste', '', 'Waste pile, empty')) + '</div><div></div>';
    k.found.forEach((f, su) => { h += '<div class="sl-pile sl-found" data-mark="' + (b.marks.f || '') + '">' + (f.length ? face(top(f)) : slot('f', suitIcon(su), 'Foundation')) + '</div>'; });
    el.querySelector('.sl-top').innerHTML = h;
    el.querySelector('.sl-tab').innerHTML = k.tab.map((pile, col) => {
      let y = 0, cards = '';
      pile.forEach((x, idx) => {
        cards += '<div class="sl-card" style="top:calc(var(--cw) * ' + y.toFixed(2) + ')">' + (x.up ? face(x.c) : '<span class="pc back" aria-label="Face-down card"></span>') + '</div>';
        if (idx < pile.length - 1) y += x.up ? 0.38 : 0.16;
      });
      return '<div class="sl-col" style="height:calc(var(--cw) * ' + (y + 1.4).toFixed(2) + ')">' + slot('t' + (col + 1), '', 'Column ' + (col + 1) + (pile.length ? '' : ', empty')) + cards + '</div>';
    }).join('');
  }
  // where a tap on a card or slot would send the selected card
  function destFor(at) {
    if (at === 'f' || /^(A|[2-9]|10|J|Q|K)[SHDC]$/.test(at) && T.k.found.some((f) => f.length && A.cardCode(f[f.length - 1]) === at)) return 'f';
    if (/^t[1-7]$/.test(at)) return at;
    const col = T.k.tab.findIndex((p) => p.some((x) => x.up && A.cardCode(x.c) === at));
    return col >= 0 ? 't' + (col + 1) : null;
  }
  function doMove(x, fromPerson) {
    const prev = { T, lastCard };
    const r = A.apply(T, x);
    T = r.s; sel = null;
    lastCard = x.draw ? null : x.name.split('-')[0];
    sound(x.draw ? 'card' : r.f.found ? 'found' : 'card');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) {
      setTimeout(() => { T = prev.T; lastCard = prev.lastCard; render(); }, 650);
    }
    return r.f;
  }
  function tap(at) {
    if (b.tapFn) return b.tapFn(at);
    if (!b.live) return;
    const all = A.list(T);
    if (at === 'stock') { const d = all.find((x) => x.draw); if (d) doMove(d, true); return; }
    if (sel) {
      const dest = destFor(at);
      const m = dest && all.find((x) => x.name === sel + '-' + dest);
      if (m) return doMove(m, true);
    }
    sel = all.some((x) => x.name.startsWith(at + '-')) && sel !== at ? at : null;
    if (sel) sound('select');
    render();
  }
  el.addEventListener('click', (e) => { const t = e.target.closest('[data-at]'); if (t) tap(t.dataset.at); });
  return Object.assign(b, {
    set(p) { T = A.load(p); sel = null; lastCard = null; render(); },
    play(name) { const x = A.find(T, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(T).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; if (!on) sel = null; render(); },
    side: () => 0
  });
}


// ---------- Hex ----------
// The same rhombus of hexagons as the game page, drawn in SVG. Cells are named column a… row 1… from the top.
function hexBoard(el) {
  const b = base(el);
  const A = RULES.hex;
  let S, last = null, line = new Set();
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('role', 'group');
  el.className = 'hxw lp-board hx-lesson';
  el.textContent = '';
  el.appendChild(svg);
  const board = hexBoardSvg(svg);
  svg.addEventListener('click', (e) => { const h = e.target.closest('.hx'); if (h) tap(Number(h.dataset.i)); });
  svg.addEventListener('keydown', (e) => { const h = e.target.closest('.hx'); if (h && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tap(Number(h.dataset.i)); } });
  function render() {
    const n = S.n, can = new Set(b.live ? A.list(S).map((x) => x.i) : []);
    const markOf = (i) => b.marks[A.name(i, n)] || '';
    board.draw({
      n, b: S.b, last: last == null ? -1 : last, win: line.size ? [...line] : null, turn: 0,
      cell: (i, v) => {
        const mark = markOf(i), open = can.has(i) || b.tapFn;
        return (open ? 'data-can ' : '') + 'data-mark="' + mark + '" tabindex="' + (open ? 0 : -1) + '" role="button" aria-label="' + A.name(i, n) + (v === 1 ? ', black' : v === 2 ? ', white' : ', empty') + (mark ? ', ' + mark : '') + '"';
      },
      after: (i, v, x, y) => {
        const mark = markOf(i);
        if (mark === 'hint') return v ? '' : '<circle cx="' + x.toFixed(3) + '" cy="' + y.toFixed(3) + '" r=".3" class="hx-hint"/>';
        // drawn above the cells, so a mark isn't hidden by its neighbours
        return mark ? '<circle cx="' + x.toFixed(3) + '" cy="' + y.toFixed(3) + '" r=".62" class="hx-mark mk-' + mark + '"/>' : '';
      }
    });
  }
  function doMove(x, fromPerson) {
    const prev = { S, last, line };
    const r = A.apply(S, x);
    S = r.s; last = x.i; line = new Set(r.line || []);
    sound('place');
    render();
    popIn(svg.querySelector('[data-i="' + x.i + '"]'), 200);
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { ({ S, last, line } = prev); render(); }, 650);
    return r.f;
  }
  function tap(i) {
    if (b.tapFn) return b.tapFn(A.name(i, S.n));
    if (!b.live || S.b[i]) return;
    doMove({ name: A.name(i, S.n), i }, true);
  }
  return Object.assign(b, {
    set(p) { S = A.load(p); last = null; line = new Set(); render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; render(); },
    side: () => S.side
  });
}


// ---------- Nine Men's Morris ----------
// The game's board in SVG. Tap to place; tap a piece, then where it goes; after a mill, tap the piece to remove.
function morrisBoard(el) {
  const b = base(el);
  const A = RULES.morris;
  let S, sel = null, pending = null, last = -1;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'nm-board');
  svg.setAttribute('viewBox', MORRIS.VIEW);
  svg.setAttribute('role', 'group');
  el.className = 'lp-board nm-lesson';
  el.textContent = '';
  el.appendChild(svg);
  svg.addEventListener('click', (e) => { const g = e.target.closest('.pt'); if (g) tap(Number(g.dataset.i)); });
  svg.addEventListener('keydown', (e) => { const g = e.target.closest('.pt'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tap(Number(g.dataset.i)); } });
  const legal = () => (b.live ? A.list(S) : []);
  function render() {
    const moves = legal();
    // while a removal is being chosen, show the piece already moved
    const pm = pending ? moves.find((m) => m.name.startsWith(pending + 'x')) : null;
    const shown = S.b.slice();
    if (pm) { if (pm.from != null) shown[pm.from] = 0; shown[pm.to] = S.side; }
    const takes = new Set(pending ? moves.filter((m) => m.name.startsWith(pending + 'x')).map((m) => m.take) : []);
    const placing = S.hand[S.side] > 0;
    const targets = new Set(pending ? [] : placing ? moves.map((m) => m.to) : sel != null ? moves.filter((m) => m.from === sel).map((m) => m.to) : []);
    let h = MORRIS.LINES;
    MORRIS.XY.forEach(([x, y], i) => {
      const v = shown[i], nm = A.name(i), mark = b.marks[nm] || '';
      h += MORRIS.point(i, v, (targets.has(i) ? ' tgt' : '') + (takes.has(i) ? ' take' : '') + (sel === i ? ' sel' : '') + (last === i ? ' last' : ''),
        'data-mark="' + mark + '" tabindex="0" aria-label="' + nm + ', ' + MORRIS.colourName(v) + '"', mark ? '<circle cx="' + x + '" cy="' + y + '" r=".42" class="mk mk-' + mark + '"/>' : '');
    });
    svg.innerHTML = h;
  }
  function doMove(x, fromPerson) {
    const prev = { S, last }, shown = pending;   // while choosing a removal, the piece is already drawn moved
    const r = A.apply(S, x);
    S = r.s; last = x.to; sel = null; pending = null;
    sound(x.take != null ? 'capture' : 'place');
    render();
    const piece = svg.querySelector('.pt[data-i="' + x.to + '"] .pc1, .pt[data-i="' + x.to + '"] .pc2');
    if (!shown) { if (x.from != null) slideIn(piece, svg.querySelector('.pt[data-i="' + x.from + '"] .spot'), 230); else popIn(piece, 220); }
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { ({ S, last } = prev); render(); }, 650);
    return r.f;
  }
  function tap(i) {
    if (b.tapFn) return b.tapFn(A.name(i));
    if (!b.live) return;
    const moves = A.list(S);
    if (pending) {
      const m = moves.find((x) => x.name.startsWith(pending + 'x') && x.take === i);
      if (m) doMove(m, true);
      return;
    }
    let cands;
    if (S.hand[S.side] > 0) cands = moves.filter((m) => m.to === i);
    else if (S.b[i] === S.side) { sel = moves.some((m) => m.from === i) ? i : null; if (sel != null) sound('select'); render(); return; }
    else if (sel != null) cands = moves.filter((m) => m.from === sel && m.to === i);
    else return;
    if (!cands.length) return;
    if (cands[0].take == null) return doMove(cands[0], true);
    pending = cands[0].name.split('x')[0];   // a mill: now pick the piece to remove
    sel = null;
    sound('king');
    render();
  }
  return Object.assign(b, {
    set(p) { S = A.load(p); sel = null; pending = null; last = -1; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; sel = null; pending = null; render(); },
    side: () => S.side
  });
}


// ---------- Dots and Boxes ----------
// Tap between two dots to draw a line. Boxes you close get a black stone; your opponent's a white one.
function dotsBoard(el) {
  const b = base(el);
  const A = RULES.dots;
  let S, last = null;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'db-board');
  svg.setAttribute('role', 'group');
  el.className = 'lp-board db-lesson';
  el.textContent = '';
  el.appendChild(svg);
  svg.addEventListener('click', (e) => { const l = e.target.closest('[data-id]'); if (l) tap(l.dataset.id); });
  svg.addEventListener('keydown', (e) => { const l = e.target.closest('[data-id]'); if (l && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tap(l.dataset.id); } });
  function render() {
    const n = S.n;
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.innerHTML = dotsSvg({
      n, lines: S.lines, owner: S.owner, last, tab: () => 0,
      markBox: (r, c) => b.marks['b:' + r + ':' + c] || '', markLine: (id) => b.marks[id] || ''
    });
    svg.classList.toggle('wait', !b.live && !b.tapFn);
  }
  function doMove(x, fromPerson) {
    const prev = { S, last };
    const r = A.apply(S, x);
    S = r.s; last = x.name;
    sound(r.f.box ? 'found' : 'place');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { ({ S, last } = prev); render(); }, 650);
    return r.f;
  }
  function tap(id) {
    if (b.tapFn) return b.tapFn(id);
    if (!b.live || S.lines.has(id)) return;
    doMove({ name: id }, true);
  }
  return Object.assign(b, {
    set(p) { S = A.load(p); last = null; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; render(); },
    side: () => S.side
  });
}


// ---------- Card tables: Spades and Hearts tricks, Gin Rummy hands, FreeCell ----------
function cardFace(n, code, b, extra = '', tag = 'button') {
  return '<' + tag + (tag === 'button' ? ' type="button"' : '') + ' class="' + faceClass(n) + ' face' + extra + '" data-at="' + code + '" data-mark="' + (b.marks[code] || '') + '" aria-label="' + code + '">' +
    faceHTML(n) + '</' + tag + '>';
}
const SEATS = ['West', 'North', 'East'];
function tricksBoard(el) {
  const b = base(el);
  const A = RULES.tricks;
  let S, played = null;
  el.className = 'card-lesson lp-board';
  function render() {
    const legal = new Set(b.live ? A.list(S).map((x) => x.name) : []);
    // the players before you, in order, finishing with the one on your right
    const seats = SEATS.slice(3 - (S.trick.length - (played != null ? 1 : 0)));
    let trick = '';
    S.trick.forEach((c, k) => {
      const mine = played != null && k === S.trick.length - 1;
      trick += '<div class="cl-play"><small>' + (mine ? 'You' : seats[k] || '') + '</small>' + cardFace(c, A.cardCode(c), b, mine ? ' moved' : '', 'span') + '</div>';
    });
    const note = S.game === 'spades' ? 'Spades are trumps' + (S.broken ? ' · spades broken' : '') : 'Hearts' + (S.broken ? ' · hearts broken' : '') + (S.first ? ' · first trick' : '');
    el.innerHTML = '<p class="cl-note">' + note + '</p><div class="cl-trick">' + (trick || '<p class="cl-empty">You lead this trick</p>') + '</div>' +
      '<div class="cl-hand">' + S.hand.slice().sort((x, y) => Math.floor(x / 13) - Math.floor(y / 13) || ((y % 13 || 13) - (x % 13 || 13))).map((c) => { const code = A.cardCode(c); return cardFace(c, code, b, legal.has(code) ? ' can' : b.live ? ' dim' : ''); }).join('') + '</div>';
  }
  function doMove(x, fromPerson) {
    const prev = { S, played };
    const r = A.apply(S, x);
    S = r.s; played = x.c;
    sound('card');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { ({ S, played } = prev); render(); }, 650);
    return r.f;
  }
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-at]'); if (!t) return;
    if (b.tapFn) return b.tapFn(t.dataset.at);
    if (!b.live) return;
    const x = A.find(S, t.dataset.at);
    if (x) doMove(x, true);
  });
  return Object.assign(b, {
    set(p) { S = A.load(p); played = null; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; render(); },
    side: () => 0
  });
}
function ginBoard(el) {
  const b = base(el);
  const A = RULES.gin;
  let S, discarded = null;
  el.className = 'card-lesson lp-board';
  function render() {
    const order = S.hand.slice().sort((x, y) => Math.floor(x / 13) - Math.floor(y / 13) || (x % 13) - (y % 13));
    const dead = A.deadwood(S.hand.map(A.cardCode).join(' '));
    el.innerHTML = '<p class="cl-note">' + (S.hand.length === 11 ? 'Your hand after drawing: discard one card' : 'Your hand · deadwood ' + dead) + '</p>' +
      (discarded != null ? '<div class="cl-trick"><div class="cl-play"><small>Discard</small>' + cardFace(discarded, A.cardCode(discarded), b, ' moved', 'span') + '</div></div>' : '') +
      '<div class="cl-hand">' + order.map((c) => cardFace(c, A.cardCode(c), b, b.live || b.tapFn ? ' can' : '')).join('') + '</div>';
  }
  function doMove(x, fromPerson) {
    const prev = { S, discarded };
    const r = A.apply(S, x);
    S = r.s; discarded = x.c;
    sound('card');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { ({ S, discarded } = prev); render(); }, 650);
    return r.f;
  }
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-at]'); if (!t) return;
    if (b.tapFn) return b.tapFn(t.dataset.at);
    if (!b.live) return;
    const x = A.find(S, t.dataset.at);
    if (x) doMove(x, true);
  });
  return Object.assign(b, {
    set(p) { S = A.load(p); discarded = null; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; render(); },
    side: () => 0
  });
}
function freecellBoard(el) {
  const b = base(el);
  const A = RULES.freecell;
  let S, sel = null, lastCard = null;
  el.className = 'sol-lesson fc-lesson lp-board';
  el.innerHTML = '<div class="sl-top"></div><div class="sl-tab"></div>';
  const slot = (at, inner, label) => '<button type="button" class="sl-slot" data-at="' + at + '" data-mark="' + (b.marks[at] || '') + '" aria-label="' + label + '">' + (inner || '') + '</button>';
  const face = (n) => { const code = A.cardCode(n); return cardFace(n, code, b, (sel === code ? ' sel' : '') + (lastCard === code ? ' moved' : '')); };
  function render() {
    let h = '';
    S.cells.forEach((c, k) => { h += '<div class="sl-pile">' + (c != null ? face(c) : slot('c' + (k + 1), '', 'Free cell, empty')) + '</div>'; });
    S.found.forEach((k, su) => { h += '<div class="sl-pile sl-found">' + (k ? cardFace(su * 13 + k - 1, A.cardCode(su * 13 + k - 1), b, '', 'span') : slot('f', suitIcon(su), 'Foundation')) + '</div>'; });
    el.querySelector('.sl-top').innerHTML = h;
    el.querySelector('.sl-tab').innerHTML = S.tab.map((pile, col) => {
      let cards = '';
      pile.forEach((c, k) => { cards += '<div class="sl-card" style="top:calc(var(--cw) * ' + (k * 0.38).toFixed(2) + ')">' + face(c) + '</div>'; });
      return '<div class="sl-col" style="height:calc(var(--cw) * ' + (Math.max(0, pile.length - 1) * 0.38 + 1.4).toFixed(2) + ')">' + slot('t' + (col + 1), '', 'Column ' + (col + 1) + (pile.length ? '' : ', empty')) + cards + '</div>';
    }).join('');
  }
  function destFor(at) {
    if (at === 'f' || S.found.some((k, su) => k && A.cardCode(su * 13 + k - 1) === at)) return 'f';
    if (/^c[1-4]$/.test(at) || S.cells.some((c) => c != null && A.cardCode(c) === at)) return 'c';
    if (/^t[1-8]$/.test(at)) return at;
    const col = S.tab.findIndex((p) => p.some((c) => A.cardCode(c) === at));
    return col >= 0 ? 't' + (col + 1) : null;
  }
  function doMove(x, fromPerson) {
    const prev = { S, lastCard };
    const r = A.apply(S, x);
    S = r.s; sel = null; lastCard = x.name.split('-')[0];
    sound(r.f.found ? 'found' : 'card');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { ({ S, lastCard } = prev); render(); }, 650);
    return r.f;
  }
  function tap(at) {
    if (b.tapFn) return b.tapFn(at);
    if (!b.live) return;
    const all = A.list(S);
    if (sel) {
      const dest = destFor(at);
      const m = dest && all.find((x) => x.name === sel + '-' + dest);
      if (m) return doMove(m, true);
    }
    sel = all.some((x) => x.name.startsWith(at + '-')) && sel !== at ? at : null;
    if (sel) sound('select');
    render();
  }
  el.addEventListener('click', (e) => { const t = e.target.closest('[data-at]'); if (t) tap(t.dataset.at); });
  return Object.assign(b, {
    set(p) { S = A.load(p); sel = null; lastCard = null; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; if (!on) sel = null; render(); },
    side: () => 0
  });
}


// ---------- Boards for looking and tapping: dice, Mines, Picture Logic, Cryptogram ----------
// They show a position, take marks, and report taps (tap steps); there are no moves to make.
function lookBoard(el, kind, A, paint) {
  const b = base(el);
  let S;
  el.addEventListener('click', (e) => { const t = e.target.closest('[data-at]'); if (t && b.tapFn) b.tapFn(t.dataset.at); });
  const render = () => { el.innerHTML = paint(S, b); };
  return Object.assign(b, {
    set(p) { S = A.load(p); render(); },
    play: () => null,
    moves: () => [],
    mark(map) { b.marks = map || {}; render(); },
    interactive() { render(); },
    side: () => 0
  });
}
const PIP_AT = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const dieHtml = (v, at, mark, extra = '') => '<button type="button" class="die plain' + extra + '" data-at="' + at + '" data-mark="' + (mark || '') + '" aria-label="Die showing ' + v + '"><span class="face">' +
  Array.from({ length: 9 }, (_, k) => '<i' + (PIP_AT[v].includes(k) ? ' class="on"' : '') + '></i>').join('') + '</span></button>';
function diceBoard(el) {
  el.className = 'lp-board dice-lesson';
  return lookBoard(el, 'dice', RULES.dice, (S, b) =>
    (S.label ? '<p class="cl-note">' + S.label + '</p>' : '') +
    '<div class="dl-row">' + S.dice.map((v, k) => dieHtml(v, 'd' + (k + 1), b.marks['d' + (k + 1)])).join('') + '</div>' +
    (S.kept.length ? '<p class="cl-note">Set aside</p><div class="dl-row">' + S.kept.map((v) => dieHtml(v, '', '', ' held')).join('') + '</div>' : '') +
    (S.card ? cardHtml(S, b) : ''));
}
// Five Dice's scorecard, small: filled boxes, and in the open ones what the dice would score
function cardHtml(S, b) {
  const box = (c) => {
    const done = S.card[c.id] != null, v = done ? S.card[c.id] : S.scores ? D5.scoreFor(c.id, S.dice, S.card) : '';
    return '<button type="button" class="d5-box' + (done ? ' done' : '') + '" data-at="' + c.id + '" data-mark="' + (b.marks[c.id] || '') + '" aria-label="' + c.name + ': ' + (done ? v + ' scored' : 'open' + (S.scores ? ', would score ' + v : '')) + '"><span>' + c.name + '</span><b>' + v + '</b></button>';
  };
  const up = D5.upperTotal(S.card);
  return '<div class="d5-card"><div>' + D5.CATS.filter((c) => c.upper).map(box).join('') + '<p class="d5-bonus"><span>Bonus</span><b>' + (up >= D5.UPPER_TARGET ? '35' : up + '/63') + '</b></p></div><div>' + D5.CATS.filter((c) => !c.upper).map(box).join('') + '</div></div>';
}
const FLAG_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4"/><path class="cloth" d="M6 4h11l-3 4 3 4H6z"/></svg>';
function minesBoard(el) {
  el.className = 'lp-board mines-lesson';
  return lookBoard(el, 'mines', RULES.mines, (S, b) => {
    const cols = S.rows[0].length;
    let h = '<div class="mines" style="--cols:' + cols + ';--fs:clamp(14px, 4vw, 22px)">';
    S.rows.forEach((row, r) => [...row].forEach((ch, c) => {
      const at = 'r' + (r + 1) + 'c' + (c + 1), open = /[0-8]/.test(ch);
      h += '<button type="button" class="mn' + (open ? ' open' : '') + (ch === 'F' ? ' flag' : '') + (open && ch !== '0' ? ' n' + ch : '') + '" data-at="' + at + '" data-mark="' + (b.marks[at] || '') + '" aria-label="Row ' + (r + 1) + ', column ' + (c + 1) + ', ' + (ch === '.' ? 'hidden' : ch === 'F' ? 'flagged' : ch === '0' ? 'empty' : ch) + '">' + (ch === 'F' ? FLAG_SVG : open && ch !== '0' ? ch : '') + '</button>';
    }));
    return h + '</div>';
  });
}
function nonogramBoard(el) {
  el.className = 'lp-board pic-lesson';
  return lookBoard(el, 'nonogram', RULES.nonogram, (S, b) => {
    const n = S.cols.length;
    let h = '<div class="pic" style="--n:' + n + '"><div class="pic-corner"></div>';
    S.cols.forEach((c) => { h += '<div class="pic-clue col">' + c.split(/\s+/).map((x) => '<span>' + x + '</span>').join('') + '</div>'; });
    S.rows.forEach((clue, r) => {
      h += '<div class="pic-clue row">' + clue.split(/\s+/).map((x) => '<span>' + x + '</span>').join('') + '</div>';
      [...S.grid[r]].forEach((ch, c) => {
        const at = 'r' + (r + 1) + 'c' + (c + 1);
        h += '<button type="button" class="pic-cell' + (ch === '#' ? ' on' : ch === 'x' ? ' x' : '') + '" data-at="' + at + '" data-mark="' + (b.marks[at] || '') + '" aria-label="Row ' + (r + 1) + ', column ' + (c + 1) + (ch === '#' ? ', filled' : ch === 'x' ? ', crossed out' : '') + '"></button>';
      });
    });
    return h + '</div>';
  });
}
function cryptogramBoard(el) {
  el.className = 'lp-board cg-board cg-lesson';
  return lookBoard(el, 'cryptogram', RULES.cryptogram, (S, b) => '<div class="cg-text">' + S.text.split(' ').map((w) => '<span class="cg-word">' + [...w].map((ch) => {
    if (!/[A-Z]/.test(ch)) return '<span class="cg-punct">' + ch + '</span>';
    return '<button type="button" class="cg-cell" data-at="' + ch + '" data-mark="' + (b.marks[ch] || '') + '" aria-label="Code letter ' + ch + (S.key[ch] ? ', ' + S.key[ch] : '') + '"><b>' + (S.key[ch] || '') + '</b><small>' + ch + '</small></button>';
  }).join('') + '</span>').join('') + '</div>');
}


function spiderBoard(el) {
  const b = base(el);
  const A = RULES.spider;
  let S, sel = null, lastCard = null;
  el.className = 'sol-lesson sp-lesson lp-board';
  el.innerHTML = '<div class="sp-top"></div><div class="sl-tab"></div>';
  const slot = (at, label) => '<button type="button" class="sl-slot" data-at="' + at + '" data-mark="' + (b.marks[at] || '') + '" aria-label="' + label + '"></button>';
  function render() {
    el.querySelector('.sp-top').innerHTML = '<button type="button" class="btn btn-outline sp-deal" data-at="deal" data-mark="' + (b.marks.deal || '') + '"' + (S.deals ? '' : ' disabled') + '>Deal a row (' + S.deals + ' left)</button><span class="cl-note">Complete runs: ' + S.done + ' of 8</span>';
    el.querySelector('.sl-tab').innerHTML = S.tab.map((pile, col) => {
      let y = 0, cards = '';
      pile.forEach((x, idx) => {
        const code = A.cardCode(x.c);
        cards += '<div class="sl-card" style="top:calc(var(--cw) * ' + y.toFixed(2) + ')">' + (x.up ? cardFace(x.c, code, b, (sel === code ? ' sel' : '') + (lastCard === code ? ' moved' : '')) : '<span class="pc back" aria-label="Face-down card"></span>') + '</div>';
        if (idx < pile.length - 1) y += x.up ? 0.34 : 0.14;
      });
      return '<div class="sl-col" style="height:calc(var(--cw) * ' + (y + 1.4).toFixed(2) + ')">' + slot('t' + (col + 1), 'Column ' + (col + 1) + (pile.length ? '' : ', empty')) + cards + '</div>';
    }).join('');
  }
  function destFor(at) {
    if (/^t([1-9]|10)$/.test(at)) return at;
    const col = S.tab.findIndex((p) => p.some((x) => x.up && A.cardCode(x.c) === at));
    return col >= 0 ? 't' + (col + 1) : null;
  }
  function doMove(x, fromPerson) {
    const prev = { S, lastCard };
    const r = A.apply(S, x);
    S = r.s; sel = null; lastCard = x.deal ? null : x.name.split('-')[0];
    sound(r.f.complete ? 'found' : 'card');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { ({ S, lastCard } = prev); render(); }, 650);
    return r.f;
  }
  function tap(at) {
    if (b.tapFn) return b.tapFn(at);
    if (!b.live) return;
    const all = A.list(S);
    if (at === 'deal') { const d = all.find((x) => x.deal); if (d) doMove(d, true); return; }
    if (sel) {
      const dest = destFor(at);
      const m = dest && all.find((x) => x.name === sel + '-' + dest);
      if (m) return doMove(m, true);
    }
    sel = all.some((x) => x.name.startsWith(at + '-')) && sel !== at ? at : null;
    if (sel) sound('select');
    render();
  }
  el.addEventListener('click', (e) => { const t = e.target.closest('[data-at]'); if (t) tap(t.dataset.at); });
  return Object.assign(b, {
    set(p) { S = A.load(p); sel = null; lastCard = null; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; if (!on) sel = null; render(); },
    side: () => 0
  });
}

// ---------- Slide & Merge ----------
// Slide with the arrow buttons, the arrow keys or a swipe, as in the game.
const MG_ARROW = { left: 'M15 5l-7 7 7 7', up: 'M5 15l7-7 7 7', down: 'M5 9l7 7 7-7', right: 'M9 5l7 7-7 7' };
function mergeBoard(el) {
  const b = base(el);
  const A = RULES.merge;
  let S, last = null, touch = null;
  el.className = 'lp-board merge-lesson';
  function render() {
    const legal = b.live ? A.list(S).map((x) => x.name) : [];
    let h = '<div class="mgl-board">';
    S.g.forEach((row, r) => row.forEach((v, c) => {
      const at = 'r' + (r + 1) + 'c' + (c + 1);
      h += '<button type="button" class="mgl-cell' + (v ? ' mg-tile' + (last && last[r][c] !== v ? ' pop' : '') : '') + '"' + (v ? ' data-v="' + Math.min(v, 4096) + '"' : '') + ' data-at="' + at + '" data-mark="' + (b.marks[at] || '') + '"' + (b.tapFn ? '' : ' tabindex="-1"') + ' aria-label="Row ' + (r + 1) + ', column ' + (c + 1) + (v ? ', ' + v : ', empty') + '">' + (v || '') + '</button>';
    }));
    h += '</div><div class="mgl-pad">';
    for (const d in MG_ARROW) h += '<button type="button" class="btn btn-outline" data-at="' + d + '" data-mark="' + (b.marks[d] || '') + '" aria-label="Slide ' + d + '"' + (b.live && !legal.includes(d) ? ' aria-disabled="true"' : b.live ? '' : ' disabled') + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + MG_ARROW[d] + '"/></svg></button>';
    el.innerHTML = h + '</div>';
  }
  function doMove(x, fromPerson) {
    const prev = S, r = A.apply(S, x);
    last = S.g; S = r.s;
    sound(r.f.merged ? 'capture' : 'move');
    render();
    last = null;
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { S = prev; render(); }, 650);
    return r.f;
  }
  function go(dir) {
    if (!b.live) return;
    const x = A.find(S, dir);
    if (x) doMove(x, true);
  }
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-at]');
    if (!t) return;
    if (MG_ARROW[t.dataset.at]) { const d = t.dataset.at; go(d); el.querySelector('[data-at="' + d + '"]')?.focus({ preventScroll: true }); } else if (b.tapFn) b.tapFn(t.dataset.at);
  });
  el.addEventListener('pointerdown', (e) => { touch = { x: e.clientX, y: e.clientY }; });
  el.addEventListener('pointerup', (e) => {
    if (!touch) return;
    const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
    touch = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= 24) go(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
  });
  document.addEventListener('keydown', (e) => {
    if (!el.isConnected || !b.live || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea')) return;
    const d = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
    if (d) { e.preventDefault(); go(d); }
  });
  return Object.assign(b, {
    set(p) { S = A.load(p); last = null; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; render(); },
    side: () => 0
  });
}

// ---------- Sliding Tiles ----------
// Tap a tile in line with the gap, or use the arrow keys, as in the game. Tiles keep their element, so they slide.
function tilesBoard(el) {
  const b = base(el);
  const A = RULES.tiles;
  let S, els = [], gap;
  el.className = 'lp-board tiles-lesson';
  function build() {
    el.innerHTML = '<div class="stl-board" style="--n:' + S.n + '"></div>';
    const box = el.firstChild;
    els = [];
    for (let v = 0; v < S.n * S.n; v++) {
      const t = document.createElement('button');
      t.type = 'button';
      t.className = v ? 'st-tile' : 'st-tile stl-gap';
      t.dataset.at = v ? 't' + v : 'gap';
      t.textContent = v || '';
      box.appendChild(t);
      els[v] = t;
    }
    gap = els[0];
  }
  function render() {
    const can = b.live ? A.list(S).map((x) => x.name) : [];
    S.t.forEach((v, i) => {
      const t = els[v], r = Math.floor(i / S.n), c = i % S.n, name = t.dataset.at;
      t.style.transform = 'translate(' + c * 100 + '%,' + r * 100 + '%)';
      t.classList.toggle('home', v === i + 1);
      t.classList.toggle('can', can.includes(name));
      t.dataset.mark = b.marks[name] || '';
      t.tabIndex = can.includes(name) || b.tapFn ? 0 : -1;
      t.setAttribute('aria-label', (v ? 'Tile ' + v : 'Gap') + ', row ' + (r + 1) + ', column ' + (c + 1) + (can.includes(name) ? ', can slide' : ''));
    });
    gap.disabled = !b.tapFn;
  }
  function doMove(x, fromPerson) {
    const prev = S, r = A.apply(S, x);
    S = r.s;
    if (fromPerson) b.marks = {};
    sound('move');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { S = prev; render(); }, 650);
    return r.f;
  }
  const go = (name) => { const x = b.live && A.find(S, name); if (x) doMove(x, true); return !!x; };
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-at]');
    if (!t) return;
    if (b.tapFn) return b.tapFn(t.dataset.at);
    if (b.live && !go(t.dataset.at)) { t.classList.remove('shake'); void t.offsetWidth; t.classList.add('shake'); sound('error'); }
  });
  document.addEventListener('keydown', (e) => {
    if (!el.isConnected || !b.live || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea')) return;
    const n = S.n, i = S.t.indexOf(0), r = Math.floor(i / n), c = i % n;
    const from = { ArrowLeft: c < n - 1 ? i + 1 : -1, ArrowRight: c ? i - 1 : -1, ArrowUp: r < n - 1 ? i + n : -1, ArrowDown: r ? i - n : -1 }[e.key];
    if (from === undefined) return;
    e.preventDefault();
    if (from >= 0) go('t' + S.t[from]);
  });
  return Object.assign(b, {
    set(p) { const was = S && S.n; S = A.load(p); if (was !== S.n) build(); render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    hint() { const way = A.solve(S, 200000); return way && way[0]; },
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; render(); },
    side: () => 0
  });
}

// ---------- Golf, TriPeaks and Pyramid ----------
// One table for the three: tap a card to play it, or in Pyramid two cards that make 13; tap the deck to draw.
function peaksBoard(el, game) {
  const b = base(el);
  const A = RULES[game], pyr = game === 'pyramid', step = game === 'golf' ? 0.42 : pyr ? 0.66 : 0.72;
  let S, sel = null, lastCard = null;
  el.className = 'sol-lesson pk-lesson lp-board pk-' + game;
  el.innerHTML = '<div class="pk-area"></div><div class="pk-foot"></div>';
  const live = (id, i) => (i < 0 ? S.waste.slice(-2).includes(id) : A.free(S, i));
  function render() {
    const back = '<span class="pc back"></span>';
    let low = 0;
    const cards = S.cards.map((c, i) => {
      if (S.gone[i]) return '';
      const code = A.cardCode(c.id), up = game !== 'tripeaks' || A.free(S, i), y = c.y * step;
      low = Math.max(low, y);
      return '<div class="sl-card" style="left:calc(var(--cw) * ' + c.x + ');top:calc(var(--cw) * ' + y.toFixed(2) + ')">' +
        (up ? cardFace(c.id, code, b, (sel === code ? ' sel' : '') + (A.free(S, i) ? '' : ' covered')) : back) + '</div>';
    }).join('');
    const area = el.querySelector('.pk-area');
    if (game === 'golf') area.style.width = 'calc(var(--cw) * ' + (Math.max(...S.cards.map((c) => c.x)) + 1) + ')';   // a small table sits in the middle
    area.style.height = 'calc(var(--cw) * ' + (low + 1.4).toFixed(2) + ')';
    area.innerHTML = cards;
    // the waste: in Pyramid its top two cards are both in play, so both show
    const w = S.waste.slice(pyr ? -2 : -1), n = S.stock.length, again = !n && S.passes && S.waste.length;
    el.querySelector('.pk-foot').innerHTML =
      '<button type="button" class="pk-deck' + (n ? ' pc back' : ' sl-slot') + '" data-at="draw" data-mark="' + (b.marks.draw || '') + '" aria-label="Deck: ' + (n ? n + ' left, tap to draw' : again ? 'turn the waste over' : 'empty') + '"' + (n || again || b.tapFn ? '' : ' disabled') + '>' + (n || !again ? '' : '↻') + '</button>' +
      '<div class="pk-waste">' + (w.length ? w.map((id) => { const code = A.cardCode(id); return cardFace(id, code, b, (sel === code ? ' sel' : '') + (lastCard === code ? ' moved' : '')); }).join('') : '<span class="sl-slot" aria-label="No waste cards"></span>') + '</div>' +
      '<span class="cl-note">' + (n ? 'Deck: ' + n + (n === 1 ? ' card' : ' cards') : again ? 'Tap to go through the deck again' : 'The deck is empty') + '</span>';
  }
  const shake = (at) => { const t = el.querySelector('[data-at="' + at + '"]'); if (t) { t.classList.remove('shake'); void t.offsetWidth; t.classList.add('shake'); } sound('error'); };
  function doMove(x, fromPerson) {
    const prev = { S, lastCard }, r = A.apply(S, x);
    S = r.s; sel = null; lastCard = S.waste.length ? A.cardCode(S.waste[S.waste.length - 1]) : null;
    if (fromPerson) b.marks = {};
    sound(x.draw ? 'card' : 'found');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { ({ S, lastCard } = prev); render(); }, 650);
    return r.f;
  }
  function tap(at) {
    if (b.tapFn) return b.tapFn(at);
    if (!b.live) return;
    const all = A.list(S), one = all.find((x) => x.name === at);
    if (one) return doMove(one, true);
    if (!pyr || at === 'draw') return shake(at);
    if (sel && sel !== at) {
      const m = all.find((x) => x.name === sel + '+' + at || x.name === at + '+' + sel);
      if (m) return doMove(m, true);
      sel = null; render();
      return shake(at);
    }
    const i = S.cards.findIndex((c, k) => !S.gone[k] && A.cardCode(c.id) === at), id = i >= 0 ? S.cards[i].id : S.waste.find((c) => A.cardCode(c) === at);
    if (!live(id, i)) return shake(at);
    sel = sel === at ? null : at;
    sound('select');
    render();
  }
  el.addEventListener('click', (e) => { const t = e.target.closest('[data-at]'); if (t) { const at = t.dataset.at; tap(at); el.querySelector('[data-at="' + at + '"]')?.focus({ preventScroll: true }); } });
  return Object.assign(b, {
    set(p) { S = A.load(p); sel = null; lastCard = null; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    hint() { const way = A.solve(S); return way && way[0]; },
    hintText: (name) => (name === 'draw' ? (S.stock.length ? 'Draw a card from the deck.' : 'Turn the deck over.') : name.includes('+') ? 'Take the two marked cards.' : 'Play the marked card.'),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; if (!on) sel = null; render(); },
    side: () => 0
  });
}

// ---------- Tile Match ----------
// Tap two free tiles with the same picture, as in the game. Free tiles are lit, blocked ones dim.
function tileMatchBoard(el) {
  const b = base(el);
  const A = RULES.tilematch;
  let S, sel = null;
  el.className = 'lp-board tm-lesson';
  function render() {
    el.innerHTML = '<div class="tm-wrap" style="--span:' + S.cols + '"><div class="tm-board" style="--cols:' + S.cols + ';--rows:' + S.rows + '">' + S.slots.map((t, i) => {
      if (!S.present[i]) return '';
      const free = A.free(S, i);
      return '<button type="button" class="tm-tile z' + t.z + (free ? ' free' : '') + (sel === t.name ? ' sel' : '') + '" data-at="' + t.name + '" data-mark="' + (b.marks[t.name] || '') + '" style="--x:' + t.x + ';--y:' + t.y + ';--z:' + t.z + ';z-index:' + (t.z * 100 + Math.round(t.y * 2) * 10 + Math.round(t.x)) + '" aria-label="' + TILE_NAMES[t.f] + (free ? ', free' : ', blocked') + (sel === t.name ? ', selected' : '') + '">' + tileFace(t.f) + '</button>';
    }).join('') + '</div></div>';
  }
  const shake = (at) => { const t = el.querySelector('[data-at="' + at + '"]'); if (t) t.classList.add('shake'); sound('error'); };
  function doMove(x, fromPerson) {
    const prev = S, r = A.apply(S, x);
    S = r.s; sel = null;
    if (fromPerson) b.marks = {};
    sound('capture');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { S = prev; render(); }, 650);
    return r.f;
  }
  function tap(at) {
    if (b.tapFn) return b.tapFn(at);
    if (!b.live) return;
    const i = S.slots.findIndex((t) => t.name === at);
    if (!A.free(S, i)) return shake(at);
    const m = sel && A.list(S).find((x) => x.name === sel + '+' + at || x.name === at + '+' + sel);
    if (m) return doMove(m, true);
    sel = sel === at ? null : at;   // a different picture: that one is picked up instead, as in the game
    sound('select');
    render();
  }
  el.addEventListener('click', (e) => { const t = e.target.closest('[data-at]'); if (t) { const at = t.dataset.at; tap(at); el.querySelector('[data-at="' + at + '"]')?.focus({ preventScroll: true }); } });
  return Object.assign(b, {
    set(p) { S = A.load(p); sel = null; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    hint() { const way = A.solve(S); return way && way[0]; },
    hintText: () => 'Take the two marked tiles.',
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; if (!on) sel = null; render(); },
    side: () => 0
  });
}

// ---------- Crazy Eights ----------
// Tap a card to play it, the deck to draw; an eight asks which suit to follow.
const SUIT_WORD = ['spades', 'hearts', 'diamonds', 'clubs'];
function eightsBoard(el) {
  const b = base(el);
  const A = RULES.eights;
  let S, choosing = null, played = null;
  el.className = 'card-lesson ce-lesson lp-board';
  const ic = (s) => suitIcon(s, 'ce-ic' + (s === 1 || s === 2 ? ' red' : ''));
  function render() {
    const wild = S.top % 13 === 7;
    el.innerHTML = '<div class="cel-others">' + S.others.map((n, k) => '<div><span class="cel-fan">' + '<span class="pc back"></span>'.repeat(Math.min(n, 7)) + '</span><p class="cl-note">' + (S.others.length > 1 ? 'Player ' + (k + 2) : 'Computer') + ' · ' + n + (n === 1 ? ' card' : ' cards') + '</p></div>').join('') + '</div>' +
      '<div class="cel-mid"><button type="button" class="pc back" data-at="draw" data-mark="' + (b.marks.draw || '') + '" aria-label="Draw pile: tap to draw a card"></button>' + cardFace(S.top, A.cardCode(S.top), b, played ? ' moved' : '') +
      (wild ? '<span class="ce-suit" aria-label="Suit to follow: ' + SUIT_WORD[S.suit] + '">' + ic(S.suit) + SUIT_WORD[S.suit] + '</span>' : '') + '</div>' +
      (choosing != null ? '<div class="cel-pick" role="group" aria-label="Choose the suit to follow"><span class="cl-note">Which suit next?</span>' + SUIT_WORD.map((w, s) => '<button type="button" class="btn btn-outline" data-suit="' + s + '" aria-label="' + w + '">' + ic(s) + '</button>').join('') + '</div>' : '') +
      '<div class="cl-hand">' + S.hand.map((c) => cardFace(c, A.cardCode(c), b, (b.live ? ' can' : '') + (choosing === c ? ' sel' : ''))).join('') + '</div>';
  }
  const shake = (at) => { const t = el.querySelector('.cl-hand [data-at="' + at + '"]'); if (t) { t.classList.remove('shake'); void t.offsetWidth; t.classList.add('shake'); } sound('error'); };
  function doMove(x, fromPerson) {
    const prev = { S, played }, r = A.apply(S, x);
    S = r.s; choosing = null; played = !x.draw;
    if (fromPerson) b.marks = {};
    sound(r.f.eight ? 'king' : x.draw ? 'flip' : 'card');
    render();
    if (fromPerson && b.moveFn && b.moveFn(x.name, r.f) === false) setTimeout(() => { ({ S, played } = prev); render(); }, 800);
    return r.f;
  }
  el.addEventListener('click', (e) => {
    const su = e.target.closest('[data-suit]');
    if (su && choosing != null) return doMove(A.list(S).find((x) => x.card === choosing && x.u === Number(su.dataset.suit)), true);
    const t = e.target.closest('[data-at]');
    if (!t) return;
    const at = t.dataset.at;
    if (b.tapFn) return b.tapFn(at);
    if (!b.live) return;
    const all = A.list(S), m = all.find((x) => x.name === at);
    if (m) return doMove(m, true);
    const c = S.hand.find((x) => A.cardCode(x) === at);
    if (c == null) return;
    if (c % 13 !== 7) return shake(at);
    choosing = choosing === c ? null : c;
    sound('select');
    render();
    el.querySelector('[data-suit]')?.focus({ preventScroll: true });
  });
  return Object.assign(b, {
    set(p) { S = A.load(p); choosing = null; played = null; render(); },
    play(name) { const x = A.find(S, name); return x ? doMove(x, false) : null; },
    moves: () => A.list(S).map((x) => x.name),
    mark(map) { b.marks = map || {}; render(); },
    interactive(on) { b.live = on; if (!on) choosing = null; render(); },
    side: () => 0
  });
}

// Boards in files of their own, fetched before a lesson that needs them starts
const MORE = {};
export async function readyBoard(kind) {
  if (kind === 'letters' && !MORE.letters) { const m = await import('./lesson-letters.js'); MORE.letters = (el) => m.lettersBoard(el, { base, sound }); }
}

export function makeBoard(kind, el) {
  const board = MORE[kind] ? MORE[kind](el) : kind === 'eights' ? eightsBoard(el) : kind === 'golf' || kind === 'tripeaks' || kind === 'pyramid' ? peaksBoard(el, kind) : kind === 'tilematch' ? tileMatchBoard(el) : kind === 'chess' ? chessBoard(el) : kind === 'checkers' ? checkersBoard(el) : kind === 'russian-checkers' ? checkersBoard(el, RK) : kind === 'brazilian-checkers' ? checkersBoard(el, BK) : kind === 'hex' ? hexBoard(el) : kind === 'morris' ? morrisBoard(el) : kind === 'dots' ? dotsBoard(el) : kind === 'tricks' ? tricksBoard(el) : kind === 'gin' ? ginBoard(el) : kind === 'freecell' ? freecellBoard(el) : kind === 'spider' ? spiderBoard(el) : kind === 'dice' ? diceBoard(el) : kind === 'mines' ? minesBoard(el) : kind === 'nonogram' ? nonogramBoard(el) : kind === 'merge' ? mergeBoard(el) : kind === 'tiles' ? tilesBoard(el) : kind === 'cryptogram' ? cryptogramBoard(el) : kind === 'mancala' ? mancalaBoard(el) : kind === 'sudoku' ? sudokuBoard(el) : kind === 'backgammon' ? backgammonBoard(el) : kind === 'solitaire' ? solitaireBoard(el) : ruleBoard(kind, el);
  board.onMove = (fn) => { board.moveFn = fn; };
  // boards that disable squares outside tap mode need a repaint when tap mode starts or ends
  board.onTap = (fn) => { const was = !!board.tapFn; board.tapFn = fn; if (was !== !!fn) board.mark(board.marks); };
  return board;
}
