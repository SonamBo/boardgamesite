// Golf Solitaire: clear seven columns by playing cards one higher or lower than the waste card. Nothing goes on a King.
import { cardGame } from './peaks.js';
import { stackUp } from './cards.js';

// best and average scores are kept apart for Easy, where Kings and Aces join up and rounds go lower
const easyOn = () => readJSON('bgs-golf-level', 'classic') === 'easy';
const LOWK = (easy) => (easy ? 'bgs-golf-low-easy' : 'bgs-golf-low');
const SCORESK = (easy) => (easy ? 'bgs-golf-scores-easy' : 'bgs-golf-scores');   // { n: rounds finished, sum: their scores }
const readJSON = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
// Classic: one higher or lower, nothing on a King. Easy: Kings and Aces join up (K on A, A on K, Q on K, 2 on A).
const ok = (a, top, rank, wrap) => {
  const d = Math.abs(rank(a) - rank(top));
  return wrap ? d === 1 || d === 12 : rank(top) !== 13 && d === 1;
};

cardGame({
  slug: 'golf', key: 'bgs-golf-stats', save: 'bgs-golf-game', cols: 7, maxCw: 96, scale: 0.9,
  // deals stay random: Golf is played for your best score. Easy lets Kings and Aces join up.
  levels: ['easy', 'classic'], defaultLevel: 1,
  levelNotes: { easy: 'Easy: Kings and Aces connect', classic: 'Classic: nothing goes on a King' },
  emptyDeck: 'The deck is empty. Golf has no second pass',
  intro: 'Play a column’s bottom card one higher or lower than the waste card',
  // Golf is scored like golf: what counts is your score, so the record leads with the best and the average
  recordText: (s, b, store) => {
    const e = easyOn(), low = store.get(LOWK(e), null), sc = readJSON(SCORESK(e), { n: 0, sum: 0 });
    if (low == null) return '0 rounds played' + (e ? ' on Easy' : '');
    return 'best score ' + low + (sc.n ? ' · average ' + (Math.round((sc.sum / sc.n) * 10) / 10) + ' over ' + sc.n + (sc.n === 1 ? ' round' : ' rounds') : '') + ' · ' + (s.won || 0) + ' cleared';
  },
  deal: (d, level) => ({ cols: Array.from({ length: 7 }, (_, i) => d.slice(i * 5, i * 5 + 5)), stock: d.slice(36), waste: [d[35]], wrap: level === 'easy' }),
  canDraw: (S) => S.stock.length > 0,
  draw: (S) => { S.waste.push(S.stock.pop()); },
  layout(S, L) {
    const out = [], fu = stackUp(Math.round(L.cw * 0.9)), gap = Math.round(L.cw * 0.1);   // cards are drawn at 90%
    S.cols.forEach((col, i) => col.forEach((id, k) => out.push({ id, x: L.left + i * L.cw + gap / 2, y: k * fu, up: true, z: 1 + k, tab: k === col.length - 1 })));
    return out;
  },
  bottomY: (L) => stackUp(Math.round(L.cw * 0.9)) * 4 + L.ch + Math.round(L.ch * 0.4),
  stockX: 2,
  hint: (S, g) => S.cols.filter((c) => c.length && ok(c[c.length - 1], S.waste[S.waste.length - 1], g.rank, S.wrap)).map((c) => c[c.length - 1]),
  afterRender(g) { document.getElementById('left').textContent = String(g.S.cols.flat().length); },
  tap(id, g) {
    const S = g.S, i = S.cols.findIndex((c) => c[c.length - 1] === id);
    if (i < 0) return;
    const top = S.waste[S.waste.length - 1];
    if (!ok(id, top, g.rank, S.wrap)) { g.shake(id); g.status(g.rank(top) === 13 && !S.wrap ? 'Nothing can go on a King. Draw a card' : 'Play a card one above or below the waste', 'neutral'); return; }
    g.push(); g.start();
    S.cols[i].pop(); S.waste.push(id);
    g.play('found');
    g.after();
  },
  check(S, g) {
    const left = S.cols.flat().length;
    const top = S.waste[S.waste.length - 1];
    const any = S.cols.some((c) => c.length && ok(c[c.length - 1], top, g.rank, S.wrap));
    if (!left || (!any && !S.stock.length)) {
      const LOW = LOWK(!!S.wrap), SCORES = SCORESK(!!S.wrap);
      const low = readJSON(LOW, null);
      const best = low == null || left < low;
      if (best) try { localStorage.setItem(LOW, JSON.stringify(left)); } catch (e) { /* ignore */ }
      // the round's score counts once in the average; after an Undo and a better finish, the better score replaces it
      const sc = readJSON(SCORES, { n: 0, sum: 0 });
      if (g.scored == null) { sc.n++; sc.sum += left; } else sc.sum += left - g.scored;
      g.scored = left;
      try { localStorage.setItem(SCORES, JSON.stringify(sc)); } catch (e) { /* ignore */ }
      if (!left) g.finish(true, 'Every column cleared!', 'A perfect round of Golf.');
      else {
        // a trophy for a low score or for beating your best; a first round has no best to beat
        const record = best && low != null, good = record || left <= 10;
        g.finish(false, (record ? 'New best score: ' : good ? 'Good round: ' : 'Score: ') + left,
          left + (left === 1 ? ' card' : ' cards') + ' left. Like golf, lower is better.' + (low != null && !best ? ' Your best is ' + low + '.' : ''), good ? 'win' : 'draw');
      }
      return true;
    }
    return false;
  },
  nearWin: (S) => S.cols.flat().length <= 5
});
