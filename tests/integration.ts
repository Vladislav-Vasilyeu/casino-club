import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
const source = process.env.DATABASE_URL;
if (!source) throw new Error("DATABASE_URL required");
const schema = `casino_test_${randomUUID().replaceAll("-", "")}`;
const target = new URL(source);
target.searchParams.set("schema", schema);
process.env.DATABASE_URL = target.href;
const migration = spawnSync(
  process.execPath,
  ["node_modules/prisma/build/index.js", "migrate", "deploy"],
  { env: process.env, encoding: "utf8" },
);
if (migration.status !== 0)
  throw new Error(migration.stderr + migration.stdout);
const { db, atomic, ledger } = await import("../server/db.js");
const {
  bonus,
  initializeTables,
  playSolo,
  playBlackjack,
  playPoker,
  profile,
  pokerViews,
  tickPoker,
} = await import("../server/services.js");
const { json } = await import("../server/db.js");
const { start } = await import("../server/games/poker.js");
const { pokerPresence, POKER_LEASE_MS, POKER_EXIT_GRACE_MS } =
  await import("../server/poker-presence.js");
const { rouletteState, rouletteCommand, tickRoulette } =
  await import("../server/roulette.js");
import type { Table } from "../server/games/poker.js";
import type { BJView } from "../shared/types.js";
test("PostgreSQL: wallets, idempotency, games, tables and recovery", async (t) => {
  try {
    await initializeTables();
    for (const id of ["a", "b", "c"])
      await atomic(async (tx) => {
        await tx.user.create({ data: { id, name: id } });
        await tx.ledger.create({
          data: { userId: id, amount: 10000, kind: "welcome", detail: "test" },
        });
      });
    await t.test(
      "concurrent bonus claims credit once; retry uses saved result",
      async () => {
        const ids = [randomUUID(), randomUUID()];
        const results = await Promise.allSettled(
          ids.map((id) => bonus("a", id)),
        );
        assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
        const successful = results.findIndex((r) => r.status === "fulfilled");
        await bonus("a", ids[successful]);
        assert.equal((await profile("a")).balance, 11000);
        assert.equal(
          await db.ledger.count({ where: { userId: "a", kind: "bonus" } }),
          1,
        );
      },
    );
    await t.test("concurrent repeated spin settles exactly once", async () => {
      const d = { requestId: randomUUID(), kind: "slots", bet: 100 };
      const results = await Promise.all([playSolo("a", d), playSolo("a", d)]);
      assert.deepEqual(results[0], results[1]);
      assert.equal(
        await db.game.count({ where: { userId: "a", kind: "slots" } }),
        1,
      );
      await assert.rejects(playSolo("a", { ...d, bet: 200 }));
    });
    await t.test(
      "overdraft and malformed bets roll back completely",
      async () => {
        await assert.rejects(
          atomic((tx) => ledger(tx, "a", -100000000, "test", "test")),
        );
        await assert.rejects(async () =>
          playSolo("a", {
            requestId: randomUUID(),
            kind: "roulette",
            bets: [{ type: "number", value: 37, amount: 100 }],
          }),
        );
        await assert.rejects(async () =>
          playSolo("a", {
            requestId: randomUUID(),
            kind: "roulette",
            bets: [
              { type: "red", amount: 1000 },
              { type: "black", amount: 10 },
            ],
          }),
        );
        assert.equal(await db.ledger.count({ where: { kind: "test" } }), 0);
      },
    );
    await t.test(
      "blackjack persists private state and cannot settle twice",
      async () => {
        const d = (await playSolo("b", {
          requestId: randomUUID(),
          kind: "blackjack",
          bet: 100,
        })) as { game: BJView };
        const g = await db.game.findUniqueOrThrow({ where: { id: d.game.id } });
        assert.equal(g.userId, "b");
        assert.equal("deck" in d.game, false);
        if (d.game.active) {
          assert.equal(d.game.dealer[1], null);
          await assert.rejects(
            playBlackjack("a", d.game.id, {
              requestId: randomUUID(),
              action: "stand",
            }),
          );
          const cmd = { requestId: randomUUID(), action: "stand" };
          const r = await playBlackjack("b", d.game.id, cmd);
          assert.deepEqual(await playBlackjack("b", d.game.id, cmd), r);
          await assert.rejects(
            playBlackjack("b", d.game.id, {
              requestId: randomUUID(),
              action: "stand",
            }),
          );
        }
      },
    );
    await t.test(
      "poker join/cashout has no chip loss; one seat per account",
      async () => {
        const d = {
          requestId: randomUUID(),
          op: "join",
          tableId: "green",
          buyIn: 1000,
        };
        await playPoker("a", d);
        const balance = (await profile("a")).balance;
        await playPoker("a", d);
        assert.equal((await profile("a")).balance, balance);
        await assert.rejects(
          playPoker("a", {
            ...d,
            requestId: randomUUID(),
            tableId: "gold",
            buyIn: 2000,
          }),
        );
        await playPoker("b", { ...d, requestId: randomUUID() });
      },
    );
    await t.test(
      "poker version/ownership checks and restart restore all stakes",
      async () => {
        await atomic(async (tx) => {
          const row = await tx.pokerTable.findUniqueOrThrow({
            where: { id: "green" },
          });
          const state = row.state as unknown as Table;
          start(state);
          await tx.pokerTable.update({
            where: { id: "green" },
            data: { state: json(state) },
          });
        });
        const table = (await pokerViews("a")).find((x) => x.id === "green")!;
        await initializeTables(false);
        const coldStart = (await pokerViews("a")).find(
          (x) => x.id === "green",
        )!;
        assert.deepEqual(
          coldStart,
          table,
          "A second serverless instance must preserve the live hand",
        );
        await assert.rejects(
          playPoker(table.turn!, {
            requestId: randomUUID(),
            op: "action",
            tableId: "green",
            version: table.version - 1,
            action: "call",
          }),
        );
        await assert.rejects(
          playPoker("c", {
            requestId: randomUUID(),
            op: "action",
            tableId: "green",
            version: table.version,
            action: "call",
          }),
        );
        const opponent = table.players.find((p) => p.id !== table.turn)!.id;
        await playPoker(opponent, {
          requestId: randomUUID(),
          op: "leave",
          tableId: "green",
        });
        await initializeTables();
        const recovered = (await pokerViews("a")).find(
          (x) => x.id === "green",
        )!;
        assert.equal(recovered.phase, "waiting");
        assert.equal(recovered.players.length, 1);
        assert.equal(recovered.players[0].stack, 1000);
        await playPoker(recovered.players[0].id, {
          requestId: randomUUID(),
          op: "leave",
          tableId: "green",
        });
        assert.equal(
          (await pokerViews("a")).find((x) => x.id === "green")!.players.length,
          0,
        );
      },
    );
    await t.test(
      "maintenance and block stop new play but allow active settlement",
      async () => {
        await db.setting.upsert({
          where: { key: "maintenance" },
          create: { key: "maintenance", value: "true" },
          update: { value: "true" },
        });
        await assert.rejects(
          playSolo("c", { requestId: randomUUID(), kind: "slots", bet: 10 }),
        );
        await db.setting.update({
          where: { key: "maintenance" },
          data: { value: "false" },
        });
        const { game } = (await playSolo("c", {
          requestId: randomUUID(),
          kind: "blackjack",
          bet: 10,
        })) as { game: BJView };
        await db.user.update({ where: { id: "c" }, data: { blocked: true } });
        await assert.rejects(
          playSolo("c", { requestId: randomUUID(), kind: "slots", bet: 10 }),
        );
        if (game.active)
          await playBlackjack("c", game.id, {
            requestId: randomUUID(),
            action: "stand",
          });
      },
    );
    await t.test(
      "timeout folds/checks; chip conservation after full hand",
      async () => {
        for (const id of ["a", "b"])
          await playPoker(id, {
            requestId: randomUUID(),
            op: "join",
            tableId: "green",
            buyIn: 1000,
          });
        await atomic(async (tx) => {
          const row = await tx.pokerTable.findUniqueOrThrow({
            where: { id: "green" },
          });
          const state = row.state as unknown as Table;
          start(state);
          state.deadline = Date.now() - 1;
          await tx.pokerTable.update({
            where: { id: "green" },
            data: { state: json(state) },
          });
        });
        assert.equal(await tickPoker(), true);
        const table = (await pokerViews("a")).find((x) => x.id === "green")!;
        assert.equal(table.phase, "showdown");
        assert.equal(
          table.players.reduce((s, p) => s + p.stack, 0),
          2000,
        );
        for (const id of ["a", "b"])
          await playPoker(id, {
            requestId: randomUUID(),
            op: "leave",
            tableId: "green",
          });
      },
    );
    let rouletteFixture: {
      id: string;
      closesAt: number;
      revealAt: number;
      endsAt: number;
      clock: number;
      balance: number;
    };
    await t.test(
      "shared roulette round: splits/corners, idempotency, hidden outcome and cumulative limit",
      async () => {
        let clock = Date.now() + 60000;
        let state = await rouletteState("a", clock);
        if (state.round.phase !== "betting") {
          clock = state.round.endsAt + 1;
          state = await rouletteState("a", clock);
        }
        const other = await rouletteState("b", clock);
        assert.equal(state.round.id, other.round.id);
        assert.equal(state.round.landing, null);
        assert.equal(state.round.result, null);
        await db.rouletteRound.update({
          where: { id: state.round.id },
          data: { number: 5 },
        });
        rouletteFixture = {
          ...state.round,
          clock,
          balance: state.profile.balance,
        };
        const d = {
          requestId: randomUUID(),
          roundId: state.round.id,
          op: "add",
          bets: [
            { type: "split", numbers: [4, 5], amount: 10 },
            { type: "corner", numbers: [4, 5, 7, 8], amount: 20 },
            { type: "number", value: 5, amount: 10 },
          ],
        };
        const [a, b] = await Promise.all([
          rouletteCommand("a", d, clock),
          rouletteCommand("a", d, clock),
        ]);
        assert.deepEqual(a, b);
        assert.equal((await profile("a")).balance, state.profile.balance - 40);
        await rouletteCommand(
          "b",
          {
            requestId: randomUUID(),
            roundId: state.round.id,
            op: "add",
            bets: [{ type: "number", value: 6, amount: 10 }],
          },
          clock,
        );
        await assert.rejects(
          rouletteCommand(
            "a",
            {
              requestId: randomUUID(),
              roundId: state.round.id,
              op: "add",
              bets: [{ type: "red", amount: 980 }],
            },
            clock,
          ),
        );
        assert.equal((await rouletteState("a", clock)).mine.stake, 40);
        await assert.rejects(async () =>
          rouletteCommand(
            "a",
            {
              requestId: randomUUID(),
              roundId: state.round.id,
              op: "add",
              bets: [{ type: "split", numbers: [3, 4], amount: 10 }],
            },
            clock,
          ),
        );
        assert.equal(
          (await rouletteState("a", clock)).history.some(
            (h) => h.id === state.round.id,
          ),
          false,
        );
      },
    );
    await t.test(
      "roulette closes at deadline and settles all users once after animation",
      async () => {
        const f = rouletteFixture;
        for (const op of ["add", "undo", "clear"])
          await assert.rejects(
            rouletteCommand(
              "a",
              {
                requestId: randomUUID(),
                roundId: f.id,
                op,
                ...(op === "add"
                  ? { bets: [{ type: "red", amount: 10 }] }
                  : {}),
              },
              f.closesAt,
            ),
          );
        const spinning = await rouletteState("a", f.closesAt);
        assert.equal(spinning.round.phase, "spinning");
        assert.equal(spinning.round.landing, 5);
        assert.equal(spinning.round.result, null);
        assert.equal(spinning.mine.payout, null);
        await rouletteState("a", f.revealAt - 1);
        assert.equal((await profile("a")).balance, f.balance - 40);
        const [a, b] = await Promise.all([
          rouletteState("a", f.revealAt),
          rouletteState("b", f.revealAt),
        ]);
        assert.equal(a.round.phase, "result");
        assert.equal(a.mine.payout, 720);
        assert.equal(b.mine.payout, 0);
        assert.equal(a.history[0].number, 5);
        assert.equal(a.profile.balance, f.balance - 40 + 720);
        await tickRoulette(f.revealAt + 1);
        assert.equal((await profile("a")).balance, f.balance + 680);
        assert.equal(
          await db.ledger.count({
            where: {
              userId: "a",
              detail: { contains: `Рулетка #${f.id.slice(0, 6)}: выпало` },
            },
          }),
          1,
        );
      },
    );
    await t.test(
      "roulette next round, undo/clear refunds and maintenance restrictions",
      async () => {
        const f = rouletteFixture;
        const clock = f.endsAt + 1;
        const next = await rouletteState("a", clock);
        assert.notEqual(next.round.id, f.id);
        assert.equal(next.round.phase, "betting");
        assert.equal(next.previousBets.length, 3);
        const balance = next.profile.balance;
        const id = next.round.id;
        await rouletteCommand(
          "a",
          {
            requestId: randomUUID(),
            roundId: id,
            op: "add",
            bets: [
              { type: "number", value: 1, amount: 10 },
              { type: "split", numbers: [1, 2], amount: 20 },
            ],
          },
          clock,
        );
        await rouletteCommand(
          "a",
          { requestId: randomUUID(), roundId: id, op: "undo" },
          clock,
        );
        assert.equal((await rouletteState("a", clock)).mine.stake, 10);
        assert.equal((await profile("a")).balance, balance - 10);
        await db.setting.upsert({
          where: { key: "maintenance" },
          create: { key: "maintenance", value: "true" },
          update: { value: "true" },
        });
        await assert.rejects(
          rouletteCommand(
            "a",
            {
              requestId: randomUUID(),
              roundId: id,
              op: "add",
              bets: [{ type: "red", amount: 10 }],
            },
            clock,
          ),
        );
        const clear = { requestId: randomUUID(), roundId: id, op: "clear" };
        await rouletteCommand("a", clear, clock);
        await rouletteCommand("a", clear, clock);
        assert.equal((await profile("a")).balance, balance);
        await db.setting.update({
          where: { key: "maintenance" },
          data: { value: "false" },
        });
        await assert.rejects(
          rouletteCommand(
            "c",
            {
              requestId: randomUUID(),
              roundId: id,
              op: "add",
              bets: [{ type: "red", amount: 10 }],
            },
            clock,
          ),
        );
      },
    );
    await t.test(
      "split persists two hands, debits once on retry and pays only once after both",
      async () => {
        await db.user.create({ data: { id: "split-test", name: "Split" } });
        await db.ledger.create({
          data: {
            userId: "split-test",
            amount: 10000,
            kind: "welcome",
            detail: "test",
          },
        });
        await atomic((tx) =>
          ledger(tx, "split-test", -100, "blackjack", "test stake"),
        );
        const card = (rank: number) => ({ rank, suit: 0 });
        const saved = await db.game.create({
          data: {
            userId: "split-test",
            kind: "blackjack",
            state: json({
              player: [card(8), card(8)],
              dealer: [card(10), card(7)],
              deck: [card(3), card(2), card(10)],
              bet: 100,
              active: true,
              payout: 0,
              result: "",
            }),
          },
        });
        const cmd = { requestId: randomUUID(), action: "split" };
        const d = (await playBlackjack("split-test", saved.id, cmd)) as {
          game: BJView;
        };
        assert.deepEqual(await playBlackjack("split-test", saved.id, cmd), d);
        assert.equal((await profile("split-test")).balance, 9800);
        assert.equal(d.game.hands.length, 2);
        assert.equal(d.game.dealer[1], null);
        await assert.rejects(
          playBlackjack("split-test", saved.id, {
            requestId: randomUUID(),
            action: "split",
          }),
        );
        assert.equal((await profile("split-test")).balance, 9800);
        const first = (await playBlackjack("split-test", saved.id, {
          requestId: randomUUID(),
          action: "stand",
        })) as { game: BJView };
        assert.equal(first.game.currentHand, 1);
        assert.equal(first.game.payout, 0);
        const last = { requestId: randomUUID(), action: "double" };
        const end = (await playBlackjack("split-test", saved.id, last)) as {
          game: BJView;
        };
        assert.equal(end.game.payout, 200);
        assert.equal((await profile("split-test")).balance, 9900);
        await playBlackjack("split-test", saved.id, last);
        assert.equal((await profile("split-test")).balance, 9900);
      },
    );
    await t.test(
      "private rooms require invitations, hide hands, survive cold starts and close only empty",
      async () => {
        for (const id of ["room-owner", "room-friend", "room-outsider"]) {
          await db.user.create({ data: { id, name: id } });
          await db.ledger.create({
            data: {
              userId: id,
              amount: 10000,
              kind: "welcome",
              detail: "test",
            },
          });
        }
        const cmd = {
          requestId: randomUUID(),
          op: "create",
          name: "Friends",
          big: 20,
        };
        const d = (await playPoker("room-owner", cmd)) as {
          table: import("../shared/types.js").PokerView;
        };
        assert.deepEqual(await playPoker("room-owner", cmd), d);
        const tableId = d.table.id;
        assert.equal(d.table.custom, true);
        assert.equal(
          (await pokerViews("room-outsider")).some((t) => t.id === tableId),
          false,
        );
        await assert.rejects(
          playPoker("room-outsider", {
            requestId: randomUUID(),
            op: "join",
            tableId,
            buyIn: 1000,
          }),
        );
        await playPoker("room-friend", {
          requestId: randomUUID(),
          op: "invite",
          code: d.table.inviteCode,
        });
        assert.equal(
          (await pokerViews("room-friend")).some((t) => t.id === tableId),
          true,
        );
        for (const id of ["room-owner", "room-friend"])
          await playPoker(id, {
            requestId: randomUUID(),
            op: "join",
            tableId,
            buyIn: 1000,
          });
        await assert.rejects(
          playPoker("room-owner", {
            requestId: randomUUID(),
            op: "close",
            tableId,
          }),
        );
        await atomic(async (tx) => {
          const row = await tx.pokerTable.findUniqueOrThrow({
            where: { id: tableId },
          });
          const t = row.state as unknown as Table;
          start(t);
          await tx.pokerTable.update({
            where: { id: tableId },
            data: { state: json(t) },
          });
        });
        await initializeTables(false);
        let v = (await pokerViews("room-owner")).find((t) => t.id === tableId)!;
        assert.equal(
          v.players
            .find((p) => p.id === "room-friend")!
            .cards.every((c) => c === null),
          true,
        );
        assert.equal(
          v.players.find((p) => p.id === "room-owner")!.cards.every(Boolean),
          true,
        );
        await playPoker(v.turn!, {
          requestId: randomUUID(),
          op: "action",
          tableId,
          version: v.version,
          action: "fold",
        });
        for (const id of ["room-owner", "room-friend"])
          await playPoker(id, {
            requestId: randomUUID(),
            op: "leave",
            tableId,
          });
        await assert.rejects(
          playPoker("room-friend", {
            requestId: randomUUID(),
            op: "close",
            tableId,
          }),
        );
        await playPoker("room-owner", {
          requestId: randomUUID(),
          op: "close",
          tableId,
        });
        assert.equal(
          await db.pokerTable.findUnique({ where: { id: tableId } }),
          null,
        );
        await assert.rejects(
          playPoker("room-friend", {
            requestId: randomUUID(),
            op: "invite",
            code: d.table.inviteCode,
          }),
        );
      },
    );
    await t.test(
      "presence: closing one window preserves another; closing both refunds exactly once",
      async () => {
        const id = "presence-multi";
        await db.user.create({ data: { id, name: id } });
        await db.ledger.create({
          data: { userId: id, amount: 10000, kind: "welcome", detail: "test" },
        });
        const room = (await playPoker(id, {
          requestId: randomUUID(),
          op: "create",
          name: "Multi window",
          big: 20,
        })) as { table: import("../shared/types.js").PokerView };
        const tableId = room.table.id;
        const a = randomUUID(),
          b = randomUUID(),
          clock = Date.now();
        await pokerPresence(
          id,
          { clientId: a, sequence: 1, mode: "active" },
          clock,
        );
        await pokerPresence(
          id,
          { clientId: b, sequence: 1, mode: "active" },
          clock,
        );
        await playPoker(id, {
          requestId: randomUUID(),
          op: "join",
          tableId,
          buyIn: 1000,
        });
        await pokerPresence(
          id,
          { clientId: a, sequence: 2, mode: "close" },
          clock,
        );
        await tickPoker(clock + POKER_EXIT_GRACE_MS + 1);
        assert.equal((await profile(id)).tableId, tableId);
        await pokerPresence(
          id,
          { clientId: b, sequence: 2, mode: "close" },
          clock + 10000,
        );
        await tickPoker(clock + 10000 + POKER_EXIT_GRACE_MS + 1);
        assert.equal((await profile(id)).tableId, null);
        assert.equal((await profile(id)).balance, 10000);
        await tickPoker(clock + 20000);
        assert.equal(
          await db.ledger.count({
            where: { userId: id, kind: "poker_cashout" },
          }),
          1,
        );
      },
    );
    await t.test(
      "presence: resume supersedes delayed close; missing heartbeat expires a seat",
      async () => {
        const id = "presence-resume";
        await db.user.create({ data: { id, name: id } });
        await db.ledger.create({
          data: { userId: id, amount: 10000, kind: "welcome", detail: "test" },
        });
        const room = (await playPoker(id, {
          requestId: randomUUID(),
          op: "create",
          name: "Resume test",
          big: 20,
        })) as { table: import("../shared/types.js").PokerView };
        const tableId = room.table.id;
        const clientId = randomUUID(),
          clock = Date.now();
        await pokerPresence(
          id,
          { clientId, sequence: 1, mode: "active" },
          clock,
        );
        await playPoker(id, {
          requestId: randomUUID(),
          op: "join",
          tableId,
          buyIn: 1000,
        });
        await pokerPresence(
          id,
          { clientId, sequence: 3, mode: "active" },
          clock + 4000,
        );
        await pokerPresence(
          id,
          { clientId, sequence: 2, mode: "close" },
          clock + 5000,
        );
        await tickPoker(clock + 10000);
        assert.equal((await profile(id)).tableId, tableId);
        await assert.rejects(
          pokerPresence(
            "a",
            { clientId, sequence: 4, mode: "active" },
            clock + 10000,
          ),
        );
        await tickPoker(clock + 4000 + POKER_LEASE_MS + 1);
        assert.equal((await profile(id)).tableId, null);
        assert.equal((await profile(id)).balance, 10000);
      },
    );
    await t.test(
      "presence: all-in stays in the hand, then cashes out; disconnected seats never start another hand",
      async () => {
        const ids = [
            "presence-allin",
            "presence-opponent1",
            "presence-opponent2",
          ],
          clock = Date.now();
        const clients = ids.map(() => randomUUID());
        for (let i = 0; i < ids.length; i++) {
          await db.user.create({ data: { id: ids[i], name: ids[i] } });
          await db.ledger.create({
            data: {
              userId: ids[i],
              amount: 10000,
              kind: "welcome",
              detail: "test",
            },
          });
          await pokerPresence(
            ids[i],
            { clientId: clients[i], sequence: 1, mode: "active" },
            clock,
          );
        }
        const created = (await playPoker(ids[0], {
          requestId: randomUUID(),
          op: "create",
          name: "Presence test",
          big: 20,
        })) as { table: import("../shared/types.js").PokerView };
        const tableId = created.table.id;
        for (let i = 0; i < ids.length; i++) {
          if (i)
            await playPoker(ids[i], {
              requestId: randomUUID(),
              op: "invite",
              code: created.table.inviteCode,
            });
          await playPoker(ids[i], {
            requestId: randomUUID(),
            op: "join",
            tableId,
            buyIn: i === 0 ? 400 : 1000,
          });
        }
        await atomic(async (tx) => {
          const row = await tx.pokerTable.findUniqueOrThrow({
            where: { id: tableId },
          });
          const t = row.state as unknown as Table;
          start(t, clock);
          await tx.pokerTable.update({
            where: { id: tableId },
            data: { state: json(t) },
          });
        });
        let v = (await pokerViews(ids[0])).find((t) => t.id === tableId)!;
        assert.equal(v.turn, ids[0]);
        await playPoker(ids[0], {
          requestId: randomUUID(),
          op: "action",
          tableId,
          version: v.version,
          action: "raise",
          raiseTo: 400,
        });
        await pokerPresence(
          ids[0],
          { clientId: clients[0], sequence: 2, mode: "close" },
          clock,
        );
        await tickPoker(clock + POKER_EXIT_GRACE_MS + 1);
        v = (await pokerViews(ids[0])).find((t) => t.id === tableId)!;
        const absent = v.players.find((p) => p.id === ids[0])!;
        assert.equal(absent.leaving, true);
        assert.equal(absent.folded, false);
        assert.equal(absent.stack, 0);
        for (let i = 0; i < 20 && v.turn; i++) {
          await playPoker(v.turn, {
            requestId: randomUUID(),
            op: "action",
            tableId,
            version: v.version,
            action:
              v.players.find((p) => p.id === v.turn)!.bet < v.currentBet
                ? "call"
                : "check",
          });
          v = (await pokerViews(v.turn)).find((t) => t.id === tableId)!;
        }
        assert.equal(v.phase, "showdown");
        await tickPoker(clock + POKER_EXIT_GRACE_MS + 1);
        assert.equal((await profile(ids[0])).tableId, null);
        await tickPoker(clock + POKER_LEASE_MS + 1);
        for (const id of ids) assert.equal((await profile(id)).tableId, null);
        const total = await db.user.aggregate({
          where: { id: { in: ids } },
          _sum: { balance: true },
        });
        assert.equal(total._sum.balance, 30000);
        for (const id of ids)
          assert.equal(
            await db.ledger.count({
              where: { userId: id, kind: "poker_cashout" },
            }),
            1,
          );
        await playPoker(ids[0], {
          requestId: randomUUID(),
          op: "close",
          tableId,
        });
      },
    );
    await t.test(
      "presence: legacy disconnected players fold and cash out without starting another hand",
      async () => {
        const ids = ["presence-legacy1", "presence-legacy2"],
          clock = Date.now();
        for (const id of ids) {
          await db.user.create({ data: { id, name: id } });
          await db.ledger.create({
            data: {
              userId: id,
              amount: 10000,
              kind: "welcome",
              detail: "test",
            },
          });
        }
        const room = (await playPoker(ids[0], {
          requestId: randomUUID(),
          op: "create",
          name: "Legacy exit",
          big: 20,
        })) as { table: import("../shared/types.js").PokerView };
        const tableId = room.table.id;
        await playPoker(ids[1], {
          requestId: randomUUID(),
          op: "invite",
          code: room.table.inviteCode,
        });
        for (const id of ids)
          await playPoker(id, {
            requestId: randomUUID(),
            op: "join",
            tableId,
            buyIn: 1000,
          });
        let handId: string | null = null;
        await atomic(async (tx) => {
          const row = await tx.pokerTable.findUniqueOrThrow({
            where: { id: tableId },
          });
          const t = row.state as unknown as Table;
          for (const p of t.players) delete p.presenceUntil;
          start(t, clock);
          handId = t.handId;
          await tx.pokerTable.update({
            where: { id: tableId },
            data: { state: json(t) },
          });
        });
        await tickPoker(clock); // Old seats without presence are retired once.
        await tickPoker(clock + 1);
        for (const id of ids) assert.equal((await profile(id)).tableId, null);
        await tickPoker(clock + 120000);
        const v = (await pokerViews(ids[0])).find((t) => t.id === tableId)!;
        assert.equal(v.handId, handId);
        assert.equal(v.players.length, 0);
        const total = await db.user.aggregate({
          where: { id: { in: ids } },
          _sum: { balance: true },
        });
        assert.equal(total._sum.balance, 20000);
        for (const id of ids)
          assert.equal(
            await db.ledger.count({
              where: { userId: id, kind: "poker_cashout" },
            }),
            1,
          );
      },
    );
    await t.test("ledger totals equal wallet balances", async () => {
      for (const u of await db.user.findMany()) {
        const sum = await db.ledger.aggregate({
          where: { userId: u.id },
          _sum: { amount: true },
        });
        assert.equal(u.balance, sum._sum.amount);
      }
    });
  } finally {
    // The schema is a fresh UUID generated above, never the application's schema.
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await db.$disconnect();
  }
});
