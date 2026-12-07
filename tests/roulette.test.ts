import test from "node:test";
import assert from "node:assert/strict";
import {
  betKey,
  betMultiplier,
  coveredNumbers,
  INSIDE_SPOTS,
  isCorner,
  isSplit,
  WHEEL_ORDER,
} from "../shared/roulette.js";
import { roulette } from "../server/games/solo.js";
import {
  rouletteBetSchema,
  rouletteCommandSchema,
} from "../server/roulette-schema.js";
test("European wheel contains all 37 pockets once in the traditional order", () => {
  assert.equal(WHEEL_ORDER.length, 37);
  assert.equal(new Set(WHEEL_ORDER).size, 37);
  assert.deepEqual(WHEEL_ORDER.slice(0, 5), [0, 32, 15, 19, 4]);
  assert.deepEqual(
    [...WHEEL_ORDER].sort((a, b) => a - b),
    Array.from({ length: 37 }, (_, i) => i),
  );
});
test("split and corner geometry reject wrapping rows and non-adjacent cells", () => {
  for (const n of [
    [1, 2],
    [2, 3],
    [1, 4],
    [33, 36],
    [0, 1],
    [0, 2],
    [0, 3],
  ])
    assert.ok(isSplit(n));
  for (const n of [
    [3, 4],
    [1, 3],
    [0, 4],
    [2, 2],
    [-1, 2],
    [36, 39],
  ])
    assert.equal(isSplit(n), false);
  for (const n of [
    [1, 2, 4, 5],
    [2, 3, 5, 6],
    [32, 33, 35, 36],
    [0, 1, 2, 3],
  ])
    assert.ok(isCorner(n));
  for (const n of [
    [3, 4, 6, 7],
    [1, 2, 3, 4],
    [1, 1, 4, 5],
    [34, 35, 37, 38],
  ])
    assert.equal(isCorner(n), false);
});
test("every edge and corner hotspot maps to a valid unique real-table bet", () => {
  assert.equal(INSIDE_SPOTS.filter((s) => s.type === "split").length, 60);
  assert.equal(INSIDE_SPOTS.filter((s) => s.type === "corner").length, 23);
  assert.equal(new Set(INSIDE_SPOTS.map(betKey)).size, 83);
  for (const spot of INSIDE_SPOTS) {
    assert.equal(
      rouletteBetSchema.safeParse({ ...spot, amount: 10 }).success,
      true,
    );
    for (const p of [spot.x, spot.y, spot.mobileX, spot.mobileY])
      assert.ok(p >= 0 && p <= 100);
  }
});
test("all split/corner outcomes pay 17:1 or 8:1 plus original stake", () => {
  for (const spot of INSIDE_SPOTS) {
    let payout = 0;
    for (let n = 0; n <= 36; n++) {
      const result = roulette(
        [{ type: spot.type, numbers: spot.numbers, amount: 10 }],
        n,
      );
      assert.equal(
        result.payout,
        spot.numbers.includes(n) ? 10 * betMultiplier(spot.type) : 0,
      );
      payout += result.payout;
    }
    assert.equal(payout, 360);
  }
  assert.equal(
    roulette([{ type: "corner", numbers: [0, 1, 2, 3], amount: 20 }], 0).payout,
    180,
  );
  assert.equal(
    roulette([{ type: "split", numbers: [0, 3], amount: 10 }], 0).payout,
    180,
  );
});
test("outside coverage excludes zero and combined winning bets add up", () => {
  assert.equal(coveredNumbers({ type: "red" }).includes(0), false);
  assert.equal(
    roulette(
      [
        { type: "split", numbers: [4, 5], amount: 10 },
        { type: "corner", numbers: [4, 5, 7, 8], amount: 20 },
        { type: "number", value: 5, amount: 10 },
      ],
      5,
    ).payout,
    720,
  );
});
test("bet validation rejects invented geometry, fractional chips and missing values", () => {
  for (const bet of [
    { type: "split", numbers: [3, 4], amount: 10 },
    { type: "corner", numbers: [1, 2, 3, 4], amount: 10 },
    { type: "number", amount: 10 },
    { type: "number", value: 37, amount: 10 },
    { type: "red", amount: 15 },
    { type: "split", numbers: [1, 1], amount: 10 },
  ])
    assert.equal(rouletteBetSchema.safeParse(bet).success, false);
  assert.equal(
    rouletteCommandSchema.safeParse({
      requestId: "bad",
      roundId: "bad",
      op: "add",
      bets: [],
    }).success,
    false,
  );
});
