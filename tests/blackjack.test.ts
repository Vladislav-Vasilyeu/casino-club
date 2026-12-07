import test from "node:test";
import assert from "node:assert/strict";
import {
  blackjackAction,
  blackjackView,
  blackjackCost,
  type Blackjack,
} from "../server/games/solo.js";
const cards = (ranks: number[]) => ranks.map((rank) => ({ rank, suit: 0 }));
const fixture = (player = [8, 8], shoe = [10, 3, 2, 10]): Blackjack => ({
  player: cards(player),
  dealer: cards([10, 7]),
  deck: cards(shoe),
  bet: 100,
  active: true,
  payout: 0,
  result: "",
});
test("split costs one stake, plays two independent hands and settles only at the end", () => {
  let g = fixture();
  assert.equal(blackjackCost(g, "split"), 100);
  blackjackAction(g, "split");
  assert.equal(g.bet, 200);
  assert.equal(g.hands!.length, 2);
  assert.equal(g.currentHand, 0);
  assert.equal(g.payout, 0);
  assert.equal(blackjackView("x", g).dealerTotal, 10);
  blackjackAction(g, "stand");
  assert.equal(g.currentHand, 1);
  assert.equal(g.active, true);
  assert.equal(g.payout, 0);
  g = JSON.parse(JSON.stringify(g)); // Resume persisted second hand, no shared references.
  blackjackAction(g, "double");
  assert.equal(g.bet, 300);
  assert.equal(g.hands![0].cards.length, 2);
  assert.equal(g.hands![1].cards.length, 3);
  assert.equal(g.active, false);
  assert.equal(g.payout, 200); // First hand 18 wins, second 13 loses.
  assert.equal(blackjackView("x", g).dealerTotal, 17);
  assert.throws(() => blackjackAction(g, "stand"));
});
test("split aces draw once each; 21 is paid even money, not a natural", () => {
  const g = fixture([14, 14], [10, 10]);
  blackjackAction(g, "split");
  assert.equal(g.active, false);
  assert.deepEqual(
    g.hands!.map((h) => h.cards.length),
    [2, 2],
  );
  assert.equal(g.payout, 400);
});
test("split rejects non-pairs and resplitting; face cards share ten value", () => {
  assert.throws(() => blackjackAction(fixture([8, 9]), "split"));
  const g = fixture([10, 13], [8, 8]);
  blackjackAction(g, "split");
  assert.equal(blackjackView("x", g).canSplit, false);
  assert.throws(() => blackjackAction(g, "split"));
});
test("busting one split hand advances; both bust without drawing dealer cards", () => {
  const g = fixture([8, 8], [10, 10, 10, 10]);
  blackjackAction(g, "split");
  blackjackAction(g, "hit");
  assert.equal(g.active, true);
  assert.equal(g.currentHand, 1);
  blackjackAction(g, "hit");
  assert.equal(g.active, false);
  assert.equal(g.payout, 0);
  assert.equal(g.dealer.length, 2);
});
test("legacy active saved hand upgrades without revealing dealer or shoe", () => {
  const g = fixture([5, 6], [10]);
  const v = blackjackView("x", g);
  assert.equal(v.dealer[1], null);
  assert.equal(v.cardsRemaining, 1);
  assert.equal("deck" in v, false);
  assert.equal(v.hands.length, 1);
  blackjackAction(g, "double");
  assert.equal(g.payout, 400);
});
