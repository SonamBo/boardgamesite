// Crazy Eights computer players. Cards are 0-51: suit = floor(c / 13), rank = c % 13 + 1 (as in cards.js).
const suit = (c) => Math.floor(c / 13), rank = (c) => (c % 13) + 1;
const counts = (hand) => [0, 1, 2, 3].map((x) => hand.filter((c) => suit(c) === x && rank(c) !== 8).length);
export const bestSuit = (hand) => { const k = counts(hand); return k.indexOf(Math.max(...k)); };
function shuffle(a, r = Math.random) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// Medium: keep the eights, play from the suit it holds most of.
export function mediumPick(hand, opts) {
  const k = counts(hand), plain = opts.filter((c) => rank(c) !== 8);
  const pick = plain.length ? plain.slice().sort((a, b) => k[suit(b)] - k[suit(a)] || rank(b) - rank(a))[0] : opts[0];
  return [pick, bestSuit(hand.filter((c) => c !== pick))];
}

// What a sensible player does (used for hints, and for everyone in Hard's look-ahead): keep the eights,
// and play the card that leaves the most cards able to follow it, by suit or by number.
export function sensiblePick(hand, opts) {
  const plain = opts.filter((c) => rank(c) !== 8);
  const after = (c) => { const h = hand.filter((x) => x !== c); return counts(h)[suit(c)] * 2 + h.filter((x) => rank(x) === rank(c)).length; };
  const pick = plain.length ? plain.slice().sort((a, b) => after(b) - after(a))[0] : opts[0];
  return [pick, bestSuit(hand.filter((c) => c !== pick))];
}

// Hard: for every card it could play (and every suit after an eight), it deals the cards it hasn't seen
// at random to the others (the next player gets none of a suit they had to draw on), plays the game out
// with sensible play all round, and picks the move that wins most often. It only knows what a player at
// the table would know: its own hand, the discards, how many cards each player holds, who had to draw.
// sizes[k]: cards held by the player k seats after it. voids: suits the next player couldn't follow.
export function hardPick({ hand, opts, discard, sizes, voids, rollouts = 150 }) {
  const cands = [];
  for (const c of opts) for (const su of rank(c) === 8 ? [0, 1, 2, 3] : [suit(c)]) cands.push([c, su]);
  if (cands.length === 1) return cands[0];
  if (opts.length === hand.length && hand.length === 1) return cands[0];
  const seen = new Set([...hand, ...discard]);
  const unseen = [];
  for (let c = 0; c < 52; c++) if (!seen.has(c)) unseen.push(c);
  const n = sizes.length;
  let best = cands[0], bestV = -1;
  for (const [c, su] of cands) {
    let v = 0;
    for (let r = 0; r < rollouts; r++) {
      const u = shuffle(unseen.slice());
      const hands = [hand.filter((x) => x !== c)];
      for (let k = 1; k < n; k++) {
        const h = [];
        for (let j = u.length - 1; j >= 0 && h.length < sizes[k]; j--) {
          const x = u[j];
          if (k === 1 && voids.has(suit(x)) && rank(x) !== 8 && Math.random() < 0.9) continue;
          h.push(x); u.splice(j, 1);
        }
        while (h.length < sizes[k] && u.length) h.push(u.pop());
        hands.push(h);
      }
      v += playout(hands, u, discard.concat([c]), rank(c) === 8 ? su : suit(c), 1 % n);
    }
    if (v > bestV) { bestV = v; best = [c, su]; }
  }
  return best;
}
// 1 if player 0 goes out first
function playout(hands, pile, discard, current, turn) {
  const n = hands.length;
  let top = discard[discard.length - 1];
  for (let t = 0; t < 200; t++) {
    const s = turn, fits = (c) => rank(c) === 8 || suit(c) === current || rank(c) === rank(top);
    let opts = hands[s].filter(fits);
    if (!opts.length && pile.length) { const c = pile.pop(); hands[s].push(c); if (fits(c)) opts = [c]; }
    if (opts.length) {
      const [c, ns] = sensiblePick(hands[s], opts);
      hands[s] = hands[s].filter((x) => x !== c); top = c; current = rank(c) === 8 ? ns : suit(c);
      if (!hands[s].length) return s === 0 ? 1 : 0;
    }
    turn = (turn + 1) % n;
  }
  return 0.5;
}
