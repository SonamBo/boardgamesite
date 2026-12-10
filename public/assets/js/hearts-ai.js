// Hearts computer players, without page code (hearts.js uses them; tests can run them in Node).
// Cards are 0–51: suit = floor(c / 13) (0 spades, 1 hearts, 2 diamonds, 3 clubs), rank = c % 13 + 1.
import { suit } from './cards.js';
import { trickWinner, rankHi } from './tricks.js';

export const QS = 11;              // queen of spades
export const TWO_C = 3 * 13 + 1;   // two of clubs
export const pts = (c) => (suit(c) === 1 ? 1 : c === QS ? 13 : 0);
const hi = (a) => a.slice().sort((x, y) => rankHi(y) - rankHi(x));
const lo = (a) => hi(a).reverse();

// The cards a hand may play: follow suit; no points on the first trick if avoidable; the 2♣ opens;
// hearts can't be led until broken (unless that's all you have).
export function legalCards(h, trick, broken, firstTrick) {
  if (trick.length) {
    const follow = h.filter((c) => suit(c) === suit(trick[0].card));
    if (follow.length) return follow;
    if (firstTrick) { const safe = h.filter((c) => !pts(c)); if (safe.length) return safe; }
    return h;
  }
  if (firstTrick) return h.includes(TWO_C) ? [TWO_C] : h;
  if (!broken) { const nh = h.filter((c) => suit(c) !== 1); if (nh.length) return nh; }
  return h;
}

// Medium's rules: duck under the winning card when it can, dump points when it can't follow.
// qsOut: the queen of spades is still in someone else's hand.
export function rulePlay(opts, trick, qsOut) {
  if (!trick.length) {
    // lead low from the suit where we're safest; avoid leading high spades while the queen is out
    const pool = opts.filter((c) => !(suit(c) === 0 && qsOut && rankHi(c) >= 12) && c !== QS);
    return lo(pool.length ? pool : opts)[0];
  }
  const led = suit(trick[0].card);
  const following = opts.every((c) => suit(c) === led);
  const win = trick.reduce((b, p) => (suit(p.card) === led && rankHi(p.card) > rankHi(b) ? p.card : b), trick[0].card);
  const trickPts = trick.reduce((a, p) => a + pts(p.card), 0);
  if (following) {
    const under = opts.filter((c) => rankHi(c) < rankHi(win));
    if (under.length) return hi(under)[0];
    // must win: if last to play and nothing nasty, win big; else win as low as we can
    if (trick.length === 3 && trickPts === 0) return hi(opts.filter((c) => c !== QS))[0] ?? hi(opts)[0];
    return lo(opts.filter((c) => c !== QS))[0] ?? opts[0];
  }
  // can't follow: dump the queen, then high hearts, then the highest card
  if (opts.includes(QS)) return QS;
  const hearts = hi(opts.filter((c) => suit(c) === 1));
  if (hearts.length) return hearts[0];
  return hi(opts)[0];
}

// Hard: for each card it could play, deal the cards it hasn't seen to the other players at random (keeping
// to the suits each has shown it lacks), play the hand out with Medium's rules all round, and pick the card
// that costs it the fewest points compared with the others. It knows only what a player at the table knows.
//   seat, hand: who is playing and their cards      trick: [{ seat, card }] so far
//   counts[s]: cards in each player's hand           seen: cards already played (Set)
//   voids[s]: suits player s has shown they lack (Set)   broken, firstTrick: the round's state
export function hardPlay({ seat, hand, trick, counts, seen, voids, broken, firstTrick, rollouts = 60, rnd = Math.random }) {
  const opts = legalCards(hand, trick, broken, firstTrick);
  if (opts.length === 1) return opts[0];
  const known = new Set([...seen, ...hand, ...trick.map((p) => p.card)]);
  const unseen = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) unseen.push(c);
  let best = opts[0], bestV = Infinity;
  for (const card of opts) {
    let total = 0;
    for (let r = 0; r < rollouts; r++) {
      const hands = deal(unseen, seat, hand, counts, voids, rnd);
      hands[seat] = hand.filter((c) => c !== card);
      total += playOut(hands, trick.concat([{ seat, card }]), seat, broken || suit(card) === 1, firstTrick, seen);
    }
    if (total < bestV) { bestV = total; best = card; }
  }
  return best;
}

// share the unseen cards among the other three players, respecting known voids where possible
function deal(unseen, seat, hand, counts, voids, rnd) {
  const pool = unseen.slice();
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const hands = [[], [], [], []];
  for (let s = 0; s < 4; s++) {
    if (s === seat) continue;
    for (let k = pool.length - 1; k >= 0 && hands[s].length < counts[s]; k--) {
      if (voids[s].has(suit(pool[k]))) continue;
      hands[s].push(pool[k]); pool.splice(k, 1);
    }
  }
  // anyone still short takes what's left (the voids were a guess too far)
  for (let s = 0; s < 4; s++) while (s !== seat && hands[s].length < counts[s] && pool.length) hands[s].push(pool.pop());
  return hands;
}

// Play the round to the end with Medium's rules; returns `me`'s points minus the average of the others'
// (shooting the moon counted).
function playOut(hands, trick, me, broken, firstTrick, seen) {
  const got = [0, 0, 0, 0];
  let qsGone = seen.has(QS) || trick.some((p) => p.card === QS);
  let turn = (trick[trick.length - 1].seat + 1) % 4;
  for (let guard = 0; guard < 60; guard++) {
    if (trick.length === 4) {
      const w = trickWinner(trick);
      got[w] += trick.reduce((a, p) => a + pts(p.card), 0);
      trick = []; firstTrick = false; turn = w;
      if (!hands[turn].length) break;
    }
    const opts = legalCards(hands[turn], trick, broken, firstTrick);
    if (!opts.length) break;
    const c = rulePlay(opts, trick, !qsGone && !hands[turn].includes(QS));
    hands[turn] = hands[turn].filter((x) => x !== c);
    trick = trick.concat([{ seat: turn, card: c }]);
    if (suit(c) === 1) broken = true;
    if (c === QS) qsGone = true;
    turn = (turn + 1) % 4;
  }
  const moon = got.findIndex((g) => g === 26);
  if (moon >= 0) for (let s = 0; s < 4; s++) got[s] = s === moon ? 0 : 26;
  return got[me] - (got.reduce((a, g) => a + g, 0) - got[me]) / 3;
}
