// Five in a Row computer players, without page code (five-in-a-row.js uses them through think-worker.js; tests
// run them in Node). A 15×15 board: b[i] is 0 (empty), 1 or 2; i = row * 15 + column.
//   Easy    sees one move ahead, often overlooks your open three, and plays one of its best few points
//   Medium  a short search, with some turns played on a quick look, so it can miss a double threat
//   Hard    searches as deep as it can in about a second
// Every level takes a five, and stops yours.
export const N = 15;
const SIZE = N * N, DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const idx = (r, c) => (r >= 0 && c >= 0 && r < N && c < N ? r * N + c : -1);

// the five (or more) in a row through point i for player p, or null
export function lineAt(b, i, p) {
  const r = Math.floor(i / N), c = i % N;
  for (const [dr, dc] of DIRS) {
    const line = [i];
    for (const s of [1, -1]) { let k = 1; while (true) { const j = idx(r + dr * k * s, c + dc * k * s); if (j < 0 || b[j] !== p) break; line.push(j); k++; } }
    if (line.length >= 5) return line;
  }
  return null;
}

// ---------- The board as windows ----------
// A window is five points in a line. A window with stones of one colour only can still become that player's
// five, and is worth more the fuller it is. So lines with a gap (X_XX) count just like solid ones.
const WINDOWS = [], THROUGH = Array.from({ length: SIZE }, () => []);
for (const [dr, dc] of DIRS) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
  if (idx(r + 4 * dr, c + 4 * dc) < 0) continue;
  const w = [0, 1, 2, 3, 4].map((k) => idx(r + k * dr, c + k * dc));
  w.forEach((i) => THROUGH[i].push(WINDOWS.length));
  WINDOWS.push(w);
}
// the points within two of each point: only points near a stone are worth looking at
const AROUND = Array.from({ length: SIZE }, (_, i) => {
  const out = [], r = Math.floor(i / N), c = i % N;
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const j = idx(r + y, c + x); if (j >= 0 && j !== i) out.push(j); }
  return out;
});
// what a point is worth, by how many stones its windows already hold: to build on your own, or to block
const BUILD = [7, 35, 800, 15000, 800000], BLOCK = [0, 15, 400, 1800, 100000];
const HOLDS = [0, 1, 12, 90, 700, 0];   // what a window is worth when judging a whole position
const WIN = 1e7;

// The position being searched. put() and take() keep the counts and the score up to date.
const b = new Int8Array(SIZE), near = new Int16Array(SIZE);
const count = [null, new Int8Array(WINDOWS.length), new Int8Array(WINDOWS.length)];
let score = 0;   // player 1's windows minus player 2's
let hashA = 0, hashB = 0;
const KEYA = new Int32Array(SIZE * 2), KEYB = new Int32Array(SIZE * 2);
{ let s = 12345; const r = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s | 0; }; for (let i = 0; i < SIZE * 2; i++) { KEYA[i] = r(); KEYB[i] = r(); } }
function change(i, p, d) {
  const one = count[1], two = count[2], mine = count[p];
  for (const w of THROUGH[i]) {
    score -= (two[w] ? 0 : HOLDS[one[w]]) - (one[w] ? 0 : HOLDS[two[w]]);
    mine[w] += d;
    score += (two[w] ? 0 : HOLDS[one[w]]) - (one[w] ? 0 : HOLDS[two[w]]);
  }
  for (const j of AROUND[i]) near[j] += d;
  hashA ^= KEYA[i * 2 + p - 1]; hashB ^= KEYB[i * 2 + p - 1];
}
const put = (i, p) => { b[i] = p; change(i, p, 1); };
const take = (i) => { const p = b[i]; b[i] = 0; change(i, p, -1); };
function load(from) {
  b.fill(0); near.fill(0); count[1].fill(0); count[2].fill(0);
  score = 0; hashA = 0; hashB = 0;
  for (let i = 0; i < SIZE; i++) if (from[i]) put(i, from[i]);
}

// would p, playing i, have two different points to make five at next? (an open four, or two fours)
function makesOpenFour(i, p) {
  const mine = count[p], theirs = count[3 - p];
  let a = -1;
  for (const w of THROUGH[i]) if (mine[w] === 3 && !theirs[w]) for (const j of WINDOWS[w]) if (j !== i && !b[j]) { if (a < 0) a = j; else if (j !== a) return true; }
  return false;
}
// What p, to move, can do: `five` a point that wins now; `stop`, `stop2` points where the opponent would make
// five; `open` a point that makes an unstoppable four; `threat` the opponent has such a point; and `list`,
// the points worth trying as [point, worth, answers a threat].
function look(p) {
  const mine = count[p], theirs = count[3 - p], list = [];
  let stop = -1, stop2 = -1, open = -1, threat = false;
  for (let i = 0; i < SIZE; i++) {
    if (b[i] || !near[i]) continue;
    let v = 0, m3 = 0, t3 = 0;
    for (const w of THROUGH[i]) {
      const x = mine[w], y = theirs[w];
      if (!y) { if (x === 4) return { five: i }; v += BUILD[x]; if (x === 3) m3++; }
      if (y && !x) { v += BLOCK[y]; if (y === 4) { if (stop < 0) stop = i; else if (stop !== i) stop2 = i; } else if (y === 3) t3++; }
    }
    if (open < 0 && m3 > 1 && makesOpenFour(i, p)) open = i;
    if (t3 > 1 && makesOpenFour(i, 3 - p)) { threat = true; v += 30000; }
    list.push([i, v, m3 + t3 > 0]);
  }
  return { five: -1, stop, stop2, open, threat, list };
}

// ---------- Search ----------
// Negamax with alpha-beta. A forced reply (stopping a five) doesn't use up depth, so a run of fours is followed
// to its end. Against an open three every answer that could work is tried: a four of its own, or a point in one
// of the opponent's lines of three. So a win by threats is only claimed when there is no defence.
const TABLE = 1 << 17;
const tKey = new Int32Array(TABLE), tDepth = new Int8Array(TABLE), tKind = new Int8Array(TABLE), tScore = new Int32Array(TABLE), tMove = new Int16Array(TABLE);
let nodes = 0, stopAt = Infinity, out = false;
function negamax(p, depth, alpha, beta, ply) {
  if ((++nodes & 127) === 0 && Date.now() > stopAt) out = true;
  if (out) return 0;
  const s = look(p);
  if (s.five >= 0) return WIN - ply;
  if (s.stop2 >= 0) return -WIN + ply + 1;
  if (s.stop >= 0) {
    if (ply > 40) return 0;
    put(s.stop, p);
    const v = -negamax(3 - p, depth, -beta, -alpha, ply + 1);
    take(s.stop);
    return v;
  }
  if (s.open >= 0) return WIN - ply - 2;
  if (!s.list.length) return 0;
  if (depth <= 0) return (p === 1 ? score : -score) + 60 - (s.threat ? 500 : 0);
  const key = hashA ^ p, at = hashB & (TABLE - 1);
  let first = -1;
  if (tKey[at] === key) {
    first = tMove[at];
    if (tDepth[at] >= depth) { const v = tScore[at], k = tKind[at]; if (k === 0 || (k === 1 && v >= beta) || (k === 2 && v <= alpha)) return v; }
  }
  s.list.sort((x, y) => y[1] - x[1]);
  let tries = (s.threat ? s.list.filter((x) => x[2]) : s.list.slice(0, depth >= 4 ? 12 : 9)).map((x) => x[0]);
  if (first >= 0 && !b[first] && near[first]) tries = [first, ...tries.filter((i) => i !== first)];
  let best = -Infinity, move = -1;
  const from = alpha;
  for (const i of tries) {
    put(i, p);
    const v = -negamax(3 - p, depth - 1, -beta, -alpha, ply + 1);
    take(i);
    if (out) return 0;
    if (v > best) { best = v; move = i; }
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  tKey[at] = key; tDepth[at] = depth; tScore[at] = best; tMove[at] = move; tKind[at] = best >= beta ? 1 : best <= from ? 2 : 0;
  return best;
}
const begin = (from, timeMs) => { load(from); tKey.fill(0); tDepth.fill(-1); nodes = 0; out = false; stopAt = Date.now() + timeMs; };

// The move for p, looking one deeper each round until the time or `maxDepth` is up. exact: score every move in
// full, and choose at random among those nearly as good as the best (for a varied opening).
function search(from, p, { timeMs = Infinity, maxDepth = 20, exact = false, rnd = Math.random } = {}) {
  begin(from, timeMs);
  const s = look(p);
  if (s.five >= 0) return s.five;
  if (s.stop >= 0) return s.stop;
  if (s.open >= 0) return s.open;
  s.list.sort((x, y) => y[1] - x[1]);
  let tries = (s.threat ? s.list.filter((x) => x[2]) : s.list.slice(0, 16)).map((x) => ({ i: x[0], v: 0 }));
  if (!tries.length) return b.indexOf(0);
  for (let d = 1; d <= maxDepth; d++) {
    let alpha = -Infinity;
    const done = [];
    for (const { i } of tries) {
      put(i, p);
      const v = -negamax(3 - p, d - 1, -Infinity, exact ? Infinity : -alpha, 1);
      take(i);
      if (out) break;
      done.push({ i, v });
      if (v > alpha) alpha = v;
    }
    if (out) {
      // a round cut short: the last round's best move was tried first, so anything that beat it is better
      const top = done.reduce((x, y) => (y.v > x.v ? y : x), done[0] || { v: -Infinity });
      if (done.length > 1 && top !== done[0]) return top.i;
      break;
    }
    tries = done.sort((x, y) => y.v - x.v);
    if (Math.abs(tries[0].v) > WIN / 2) break;
  }
  if (exact) { const good = tries.filter((x) => x.v > tries[0].v - 25); return good[Math.floor(rnd() * good.length)].i; }
  return tries[0].i;
}

// ---------- One move ahead (Easy, and some of Medium's turns) ----------
// `sees`: whether it notices the opponent's open three this turn. few: how many of its best points to choose from.
function quickLook(from, p, rnd, sees, few) {
  load(from);
  const s = look(p);
  if (s.five >= 0) return s.five;
  if (s.stop >= 0) return s.stop;
  if (s.open >= 0 && sees) return s.open;
  const mine = count[p], theirs = count[3 - p];
  const list = s.list.map(([i]) => {
    let build = 0, block = 0;
    for (const w of THROUGH[i]) { if (!theirs[w]) build += BUILD[mine[w]]; if (!mine[w] && theirs[w]) block += BLOCK[theirs[w]]; }
    if (sees && makesOpenFour(i, 3 - p)) block += 30000;
    else if (!sees) { build = Math.min(build, 4000); block = Math.min(block, 900); }
    return { i, v: build + block };
  }).sort((x, y) => y.v - x.v).slice(0, few);
  const good = list.filter((x) => x.v >= list[0].v * 0.45);
  return good[Math.floor(rnd() ** 1.7 * good.length)].i;
}

const EASY_SEES = 0.7, MEDIUM_QUICK = 0.3;
const HARD_MS = 1000, HINT_MS = 500;

// Computer move. lvl: 'easy', 'medium', 'hard', or 'hint' (a good move for the person, in half a second).
export function pickSpot(from, p, lvl = 'medium', rnd = Math.random, timeMs = 0) {
  const stones = from.reduce((k, x) => k + (x ? 1 : 0), 0), mid = (SIZE - 1) / 2;
  if (!stones) return mid;
  if (stones === 1) {
    // the second stone goes beside the first, on the side with more room
    const at = from.findIndex((x) => x), out2 = (i) => Math.max(Math.abs(Math.floor(i / N) - 7), Math.abs(i % N - 7));
    const beside = AROUND[at].filter((i) => Math.max(Math.abs(Math.floor(i / N) - Math.floor(at / N)), Math.abs(i % N - at % N)) === 1);
    const room = beside.filter((i) => at === mid || out2(i) <= out2(at));
    return room[Math.floor(rnd() * room.length)];
  }
  if (lvl === 'easy') return quickLook(from, p, rnd, rnd() < EASY_SEES, 5);
  if (lvl === 'medium') return rnd() < MEDIUM_QUICK ? quickLook(from, p, rnd, true, 2) : search(from, p, { maxDepth: 2, exact: stones < 6, rnd });
  if (stones < 4) return search(from, p, { maxDepth: 4, exact: true, rnd });
  return search(from, p, { timeMs: timeMs || (lvl === 'hint' ? HINT_MS : HARD_MS) });
}

// For the game review: the best move and the move played, each with p's score after it, best first. Both are
// searched to the same depth, so the two scores can be compared.
export function analyseMove(from, p, played, timeMs = 900) {
  const best = pickSpot(from, p, 'hard', () => 0, timeMs * 0.5);
  const moves = best === played ? [played] : [best, played];
  begin(from, timeMs * 0.5);
  let scores = moves.map(() => 0), before = null;
  for (let d = 1; d <= 12; d++) {
    const now = [];
    for (const i of moves) {
      put(i, p);
      now.push(lineAt(b, i, p) ? WIN : -negamax(3 - p, d, -Infinity, Infinity, 1));
      take(i);
    }
    if (out) break;
    // whoever moves last in a search looks better than they are: average the last two depths to even that out
    scores = now.map((v, k) => (before && Math.max(Math.abs(v), Math.abs(before[k])) < WIN / 2 ? (v + before[k]) / 2 : v));
    before = now;
    if (now.every((v) => Math.abs(v) > WIN / 2)) break;
  }
  return moves.map((i, k) => ({ i, score: scores[k] })).sort((x, y) => y.score - x.score || (x.i === best ? -1 : 1));
}
