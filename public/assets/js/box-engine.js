// Box Pusher's rules and solver, shared by the page (hints, "this box is stuck"), its worker and the tests.
// A level is a map of rows joined with '|': '#' wall, '.' target, '$' box, '*' box on a target, '@' player, '+' player on a target.
export function parse(map) {
  const rows = map.split('|'), H = rows.length, W = Math.max(...rows.map((r) => r.length));
  const L = { W, H, walls: new Set(), goals: new Set(), boxes: [], player: 0 };
  rows.forEach((row, r) => {
    for (let c = 0; c < W; c++) {
      const ch = row[c] || ' ', i = r * W + c;
      if (ch === '#') L.walls.add(i);
      if (ch === '.' || ch === '*' || ch === '+') L.goals.add(i);
      if (ch === '$' || ch === '*') L.boxes.push(i);
      if (ch === '@' || ch === '+') L.player = i;
    }
  });
  return L;
}
export const steps = (W) => ({ up: -W, down: W, left: -1, right: 1 });

// The squares a box can still reach a target from: found by pulling a box away from every target.
export function liveSquares(L) {
  const live = new Set(L.goals), todo = [...live], D = Object.values(steps(L.W)), size = L.W * L.H;
  while (todo.length) {
    const i = todo.pop();
    for (const d of D) {
      const a = i - d, b = i - 2 * d;
      if (a < 0 || a >= size || b < 0 || b >= size || L.walls.has(a) || L.walls.has(b) || live.has(a)) continue;
      live.add(a); todo.push(a);
    }
  }
  return live;
}

// The shortest walk from the player to a square, as directions; null when boxes or walls are in the way.
export function walk(L, boxes, player, to) {
  const from = new Map([[player, null]]), D = Object.entries(steps(L.W)), full = new Set(boxes);
  for (let q = [player]; q.length;) {
    const next = [];
    for (const i of q) {
      if (i === to) {
        const path = [];
        for (let e = from.get(i); e; e = from.get(e.at)) path.unshift(e.dir);
        return path;
      }
      for (const [dir, d] of D) {
        const j = i + d;
        if (!L.walls.has(j) && !full.has(j) && !from.has(j)) { from.set(j, { at: i, dir }); next.push(j); }
      }
    }
    q = next;
  }
  return null;
}

// Fewest pushes from here: [{ box, dir }, …], null when it can't be solved any more, undefined when it's too much to search.
export function solve(L, boxes = L.boxes, player = L.player, limit = 400000) {
  const { W, H, walls, goals } = L, size = W * H, live = liveSquares(L), D = Object.entries(steps(W));
  const wall = new Uint8Array(size), alive = new Uint8Array(size), goal = new Uint8Array(size), at = new Uint8Array(size);
  walls.forEach((i) => { wall[i] = 1; }); live.forEach((i) => { alive[i] = 1; }); goals.forEach((i) => { goal[i] = 1; });
  if (boxes.some((i) => !alive[i])) return null;
  let mark = new Uint32Array(size), turn = 0;
  const stack = new Int32Array(size);
  const flood = (bx, p) => {   // marks what the player can reach; returns the smallest square, so equal regions compare equal
    turn++;
    let top = 0, low = p;
    stack[top++] = p; mark[p] = turn;
    for (const b of bx) at[b] = 1;
    while (top) {
      const i = stack[--top];
      if (i < low) low = i;
      for (const [, d] of D) { const j = i + d; if (!wall[j] && !at[j] && mark[j] !== turn) { mark[j] = turn; stack[top++] = j; } }
    }
    for (const b of bx) at[b] = 0;
    return low;
  };
  const start = boxes.slice().sort((a, b) => a - b);
  const key = (bx, low) => String.fromCharCode(...bx, low);
  const seen = new Set([key(start, flood(start, player))]);
  let layer = [{ bx: start, p: player, up: null, move: null }];
  while (layer.length) {
    const next = [];
    for (const s of layer) {
      if (s.bx.every((i) => goal[i])) {
        const out = [];
        for (let e = s; e.move; e = e.up) out.unshift(e.move);
        return out;
      }
      flood(s.bx, s.p);
      const here = turn, reach = mark.slice();
      for (const b of s.bx) at[b] = 1;
      const tries = [];
      for (const b of s.bx) for (const [dir, d] of D) if (reach[b - d] === here && !wall[b + d] && !at[b + d] && alive[b + d]) tries.push([b, dir, d]);
      for (const b of s.bx) at[b] = 0;
      for (const [b, dir, d] of tries) {
        const bx = s.bx.map((x) => (x === b ? b + d : x)).sort((x, y) => x - y);
        const k = key(bx, flood(bx, b));
        if (seen.has(k)) continue;
        seen.add(k);
        next.push({ bx, p: b, up: s, move: { box: b, dir } });
      }
    }
    if (seen.size > limit) return undefined;
    layer = next;
  }
  return null;
}
