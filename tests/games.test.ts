import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomInt } from "node:crypto";
import { deck, score, evaluate, compare } from "../server/games/cards.js";
import {
  blackjackAction,
  blackjackView,
  newBlackjack,
  roulette,
  slots,
  type Blackjack,
} from "../server/games/solo.js";
import {
  action,
  distribute,
  live,
  newTable,
  recover,
  start,
  view,
  type Player,
} from "../server/games/poker.js";
import { verifyTelegram } from "../server/telegram.js";
import type { Card } from "../shared/types.js";
const cards = (ranks: number[], suit = 0): Card[] =>
  ranks.map((rank) => ({ rank, suit }));
const player = (id: string, seat: number, stack = 1000): Player => ({
  id,
  name: id,
  seat,
  stack,
  bet: 0,
  total: 0,
  cards: [],
  folded: false,
  acted: false,
  facedBet: 0,
  leaving: false,
  status: "",
  initial: stack,
});
test("shuffle preserves every card and six-deck counts", () => {
  const d = deck();
  assert.equal(d.length, 52);
  assert.equal(new Set(d.map((c) => `${c.rank}:${c.suit}`)).size, 52);
  const six = deck(6);
  assert.equal(six.length, 312);
  assert.equal(six.filter((c) => c.rank === 14 && c.suit === 0).length, 6);
});
test("aces soften correctly", () => {
  assert.equal(score(cards([14, 14, 9])), 21);
  assert.equal(score(cards([14, 14, 14, 10])), 13);
  assert.equal(score(cards([13, 12, 2])), 22);
});
test("natural blackjack pays 3:2, ties refund, dealer natural loses", () => {
  const deal = (p: number[], d: number[]) =>
    newBlackjack(10, cards([...d].reverse().concat([...p].reverse())));
  const win = deal([14, 13], [10, 9]);
  assert.equal(win.active, false);
  assert.equal(win.payout, 25);
  assert.equal(deal([14, 13], [14, 12]).payout, 10);
  assert.equal(deal([10, 9], [14, 13]).payout, 0);
});
test("blackjack hides hole card and deck; stand on soft 17", () => {
  const g: Blackjack = {
    player: cards([10, 8]),
    dealer: cards([14, 6]),
    deck: cards([2]),
    bet: 100,
    active: true,
    result: "",
    payout: 0,
  };
  assert.equal(blackjackView("x", g).dealer[1], null);
  assert.equal("deck" in blackjackView("x", g), false);
  blackjackAction(g, "stand");
  assert.equal(g.dealer.length, 2);
  assert.equal(g.payout, 200);
  assert.equal(g.active, false);
});
test("blackjack double draws once and pays doubled stake", () => {
  const g: Blackjack = {
    player: cards([5, 6]),
    dealer: cards([10, 7]),
    deck: cards([10]),
    bet: 100,
    active: true,
    result: "",
    payout: 0,
  };
  blackjackAction(g, "double");
  assert.equal(g.bet, 200);
  assert.equal(g.player.length, 3);
  assert.equal(g.payout, 400);
  assert.throws(() => blackjackAction(g, "hit"));
});
test("blackjack bust loses stake; pushing returns it", () => {
  const g: Blackjack = {
    player: cards([10, 6]),
    dealer: cards([10, 7]),
    deck: cards([10]),
    bet: 100,
    active: true,
    result: "",
    payout: 0,
  };
  blackjackAction(g, "hit");
  assert.equal(g.payout, 0);
  assert.equal(g.active, false);
  const h = { ...g, hands: undefined, player: cards([10, 7]), active: true };
  blackjackAction(h, "stand");
  assert.equal(h.payout, 100);
});
test("zero only pays straight-up; outside categories and total payout", () => {
  assert.equal(
    roulette(
      [
        { type: "red", amount: 10 },
        { type: "even", amount: 10 },
        { type: "number", value: 0, amount: 10 },
      ],
      0,
    ).payout,
    360,
  );
  assert.equal(
    roulette(
      [
        { type: "number", value: 36, amount: 10 },
        { type: "red", amount: 10 },
        { type: "high", amount: 10 },
        { type: "dozen", value: 3, amount: 10 },
        { type: "column", value: 3, amount: 10 },
      ],
      36,
    ).payout,
    460,
  );
});
test("roulette enumerates full wheel payout expectations", () => {
  for (const type of ["red", "black", "even", "odd", "low", "high"] as const) {
    const paid = Array.from(
      { length: 37 },
      (_, n) => roulette([{ type, amount: 10 }], n).payout,
    ).reduce((a, b) => a + b, 0);
    assert.equal(paid, 360);
  }
  for (const type of ["dozen", "column"] as const)
    for (let value = 1; value <= 3; value++) {
      assert.equal(
        Array.from(
          { length: 37 },
          (_, n) => roulette([{ type, value, amount: 10 }], n).payout,
        ).reduce((a, b) => a + b, 0),
        360,
      );
    }
});
test("slots exhaustive 216 outcomes match published return", () => {
  let payout = 0,
    wins = 0;
  for (let a = 0; a < 6; a++)
    for (let b = 0; b < 6; b++)
      for (let c = 0; c < 6; c++) {
        const r = slots(10, [a, b, c]);
        payout += r.payout;
        if (r.payout) wins++;
      }
  assert.equal(wins, 6);
  assert.equal(payout, 1780);
  assert.equal(slots(10, [5, 5, 5]).payout, 1000);
  assert.equal(slots(10, [5, 4, 5]).payout, 0);
});
test("poker evaluates wheel, full house, quads and best seven", () => {
  assert.deepEqual(evaluate(cards([14, 2, 3, 4, 5])), [8, 5]);
  assert.deepEqual(
    evaluate([...cards([14, 14, 14]), ...cards([13, 13], 1)]),
    [6, 14, 13],
  );
  assert.equal(evaluate([...cards([9, 9, 9]), ...cards([9, 14], 1)])[0], 7);
  assert.equal(
    evaluate([...cards([14, 13, 12, 11, 10]), ...cards([2, 3], 1)])[0],
    8,
  );
  assert.ok(compare([2, 14, 13, 9], [2, 14, 12, 13]) > 0);
});
test("heads-up blinds and turns; reject wrong player", () => {
  const t = newTable("x", 10, 20);
  t.players = [player("a", 0), player("b", 1)];
  start(t);
  assert.equal(t.dealer, 0);
  assert.equal(t.turn, "a");
  assert.equal(t.players[0].bet, 10);
  assert.equal(t.players[1].bet, 20);
  assert.throws(() => action(t, "b", "check"));
  action(t, "a", "call");
  action(t, "b", "check");
  assert.equal(t.phase, "flop");
  assert.equal(t.turn, "b");
  assert.equal(t.board.length, 3);
  assert.equal(
    view(t, "a").players[1].cards.every((c) => c === null),
    true,
  );
});
test("fold finishes and preserves total chips", () => {
  const t = newTable("x", 10, 20);
  t.players = [player("a", 0), player("b", 1)];
  start(t);
  action(t, "a", "fold");
  assert.equal(t.phase, "showdown");
  assert.equal(
    t.players.reduce((s, p) => s + p.stack, 0),
    2000,
  );
  assert.equal(t.players[0].stack, 990);
  assert.equal(t.players[1].stack, 1010);
  assert.ok(view(t, "a").players[1].cards.every((c) => c === null));
});
test("all-in runs out board without phantom turns", () => {
  const t = newTable("x", 10, 20);
  t.players = [player("a", 0), player("b", 1)];
  start(t);
  action(t, "a", "raise", 1000);
  action(t, "b", "call");
  assert.equal(t.phase, "showdown");
  assert.equal(t.board.length, 5);
  assert.equal(t.turn, null);
  assert.equal(
    t.players.reduce((s, p) => s + p.stack, 0),
    2000,
  );
});
test("short all-in does not reopen raise for prior caller", () => {
  const t = newTable("x", 10, 20);
  t.players = [player("a", 0, 1000), player("b", 1, 130), player("c", 2, 1000)];
  start(t);
  action(t, "a", "raise", 100);
  action(t, "b", "raise", 130);
  action(t, "c", "call");
  assert.equal(t.turn, "a");
  assert.equal(view(t, "a").canRaise, false);
  assert.throws(() => action(t, "a", "raise", 300));
  action(t, "a", "call");
  assert.equal(t.phase, "flop");
});
test("side pots and uncalled excess are returned correctly", () => {
  const t = newTable("x", 10, 20);
  t.board = [...cards([2, 4, 6], 0), ...cards([8, 10], 1)];
  t.players = [player("a", 0, 0), player("b", 1, 0), player("c", 2, 0)];
  Object.assign(t.players[0], { cards: cards([14, 14], 2), total: 100 });
  Object.assign(t.players[1], { cards: cards([13, 13], 2), total: 200 });
  Object.assign(t.players[2], { cards: cards([12, 12], 2), total: 300 });
  distribute(t);
  assert.deepEqual(
    t.players.map((p) => p.stack),
    [300, 200, 100],
  );
});
test("odd split chip goes clockwise after dealer", () => {
  const t = newTable("x", 10, 20);
  t.dealer = 0;
  t.board = cards([10, 11, 12, 13, 14], 0);
  t.players = [player("a", 0, 0), player("b", 1, 0), player("c", 2, 0)];
  for (const p of t.players) {
    p.total = 1;
    p.cards = cards([2, 3], 2);
  }
  t.players[2].folded = true;
  distribute(t);
  assert.deepEqual(
    t.players.map((p) => p.stack),
    [1, 2, 0],
  );
});
test("restart restores pre-blind stacks", () => {
  const t = newTable("x", 10, 20);
  t.players = [player("a", 0), player("b", 1)];
  start(t);
  action(t, "a", "raise", 200);
  recover(t);
  assert.equal(t.phase, "waiting");
  assert.equal(t.turn, null);
  assert.deepEqual(
    t.players.map((p) => p.stack),
    [1000, 1000],
  );
  assert.equal(
    t.players.reduce((s, p) => s + p.total, 0),
    0,
  );
});
test("many simulated hands conserve all chips", () => {
  for (let run = 0; run < 100; run++) {
    const t = newTable("x", 10, 20);
    t.players = Array.from({ length: 2 + (run % 5) }, (_, i) =>
      player(String(i), i, 1000),
    );
    start(t);
    let moves = 0;
    while (live(t)) {
      const p = t.players.find((p) => p.id === t.turn)!;
      if (run % 3 === 0 && moves === 0)
        action(t, p.id, "raise", p.stack + p.bet);
      else action(t, p.id, t.currentBet > p.bet ? "call" : "check");
      if (++moves > 200) throw new Error("Партия не завершилась");
    }
    assert.equal(
      t.players.reduce((s, p) => s + p.stack, 0),
      t.players.length * 1000,
    );
  }
});
test("random legal folds, raises and all-ins conserve unequal stacks", () => {
  for (let run = 0; run < 1500; run++) {
    const t = newTable("x", 10, 20);
    t.players = Array.from({ length: 2 + (run % 5) }, (_, i) =>
      player(String(i), i, 20 + randomInt(2000)),
    );
    const total = t.players.reduce((s, p) => s + p.stack, 0);
    start(t);
    let moves = 0;
    while (live(t)) {
      const p = t.players.find((p) => p.id === t.turn)!;
      const v = view(t, p.id);
      const choice = randomInt(6);
      if (choice === 0) action(t, p.id, "fold");
      else if (choice === 1 && v.canRaise)
        action(t, p.id, "raise", v.maxRaiseTo);
      else if (choice === 2 && v.canRaise && v.minRaiseTo <= v.maxRaiseTo)
        action(t, p.id, "raise", v.minRaiseTo);
      else action(t, p.id, t.currentBet > p.bet ? "call" : "check");
      if (++moves > 200) throw new Error("Партия не завершилась");
      assert.ok(t.players.every((p) => p.stack >= 0));
    }
    assert.equal(
      t.players.reduce((s, p) => s + p.stack, 0),
      total,
    );
  }
});
test("Telegram signature accepts signed identity, rejects tampering and stale auth", () => {
  const now = Date.now();
  const p = new URLSearchParams({
    auth_date: String(Math.floor(now / 1000)),
    query_id: "test",
    user: JSON.stringify({ id: 42, first_name: "Test" }),
  });
  const check = [...p.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  p.set(
    "hash",
    createHmac(
      "sha256",
      createHmac("sha256", "WebAppData").update("secret").digest(),
    )
      .update(check)
      .digest("hex"),
  );
  assert.equal(verifyTelegram(p.toString(), "secret", now).id, "42");
  assert.throws(() => verifyTelegram(p.toString(), "wrong", now));
  assert.throws(() => verifyTelegram(p.toString(), "secret", now + 3601000));
  p.set("user", JSON.stringify({ id: 43, first_name: "Test" }));
  assert.throws(() => verifyTelegram(p.toString(), "secret", now));
});
