// Spades scoring for one round, team by team (team 0: seats 0 and 2, team 1: seats 1 and 3).
// - A nil bid (0) scores +100 if that player takes no tricks, −100 if they take any.
// - The team's bid is the sum of its other bids. Make it: 10 a trick bid, plus 1 for each extra trick (a bag).
//   Miss it: minus 10 a trick bid.
// - Tricks taken by a nil bidder don't help the partner's bid; they count as bags (1 point each).
// - Every 10 bags a team has collected costs it 100 points (and 10 bags come off its count).
export function scoreRound(bids, tricks, bagsBefore) {
  return [0, 1].map((t) => {
    const seats = [t, t + 2];
    const nils = seats.filter((s) => bids[s] === 0).map((s) => ({ seat: s, took: tricks[s], pts: tricks[s] === 0 ? 100 : -100 }));
    const bidders = seats.filter((s) => bids[s] > 0);
    const bid = bidders.reduce((a, s) => a + bids[s], 0);
    const won = bidders.reduce((a, s) => a + tricks[s], 0);
    const made = won >= bid;
    const over = bid && made ? won - bid : 0;
    const nilBags = nils.reduce((a, n) => a + n.took, 0);
    const newBags = over + nilBags;
    const contract = !bid ? 0 : made ? 10 * bid + over : -10 * bid;
    let bags = bagsBefore[t] + newBags, penalty = 0;
    while (bags >= 10) { bags -= 10; penalty -= 100; }
    const nilPts = nils.reduce((a, n) => a + n.pts, 0);
    return { bid, won, made, contract, nils, nilPts, nilBags, newBags, bags, penalty, add: contract + nilBags + nilPts + penalty };
  });
}
