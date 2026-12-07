import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { User } from "@prisma/client";
import type { Profile } from "../shared/types.js";
import { atomic, db, json, ledger, type Tx } from "./db.js";
import { adminIds } from "./auth.js";
import { POKER_LEASE_MS } from "./poker-presence.js";
import {
  blackjackAction,
  blackjackCost,
  blackjackView,
  newBlackjack,
  slots,
  type Blackjack,
} from "./games/solo.js";
import {
  action,
  live,
  newTable,
  recover,
  start,
  view,
  type Table,
} from "./games/poker.js";
export const requestId = z.string().uuid();
const stake = z.number().int().min(10).max(1000).multipleOf(10);
export const soloSchema = z.discriminatedUnion("kind", [
  z.object({ requestId, kind: z.literal("blackjack"), bet: stake }),
  z.object({
    requestId,
    kind: z.literal("slots"),
    bet: z.union([
      z.literal(10),
      z.literal(20),
      z.literal(50),
      z.literal(100),
      z.literal(200),
      z.literal(500),
      z.literal(1000),
    ]),
  }),
]);
export const bjSchema = z.object({
  requestId,
  action: z.enum(["hit", "stand", "double", "split"]),
});
export const pokerSchema = z.discriminatedUnion("op", [
  z.object({
    requestId,
    op: z.literal("create"),
    name: z.string().trim().min(2).max(32),
    big: z.union([z.literal(20), z.literal(100), z.literal(500)]),
  }),
  z.object({
    requestId,
    op: z.literal("invite"),
    code: z.string().regex(/^[a-f0-9]{24}$/),
  }),
  z.object({ requestId, op: z.literal("close"), tableId: z.string().max(30) }),
  z.object({
    requestId,
    op: z.literal("join"),
    tableId: z.string().max(30),
    buyIn: z.number().int().positive(),
  }),
  z.object({ requestId, op: z.literal("leave"), tableId: z.string().max(30) }),
  z.object({
    requestId,
    op: z.literal("action"),
    tableId: z.string().max(30),
    version: z.number().int().nonnegative(),
    action: z.enum(["fold", "check", "call", "raise"]),
    raiseTo: z.number().int().positive().optional(),
  }),
]);
async function tableStates(tx: Tx) {
  return (await tx.pokerTable.findMany()).map(
    (r) => r.state as unknown as Table,
  );
}
export async function profile(userId: string, tx: Tx = db): Promise<Profile> {
  const u = await tx.user.findUniqueOrThrow({ where: { id: userId } });
  const tables = await tableStates(tx);
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    photo: u.photo,
    balance: u.balance,
    bonusAt: u.bonusAt?.toISOString() ?? null,
    admin: adminIds.has(u.id),
    blocked: u.blocked,
    tableId:
      tables.find((t) => t.players.some((p) => p.id === u.id))?.id ?? null,
  };
}
export async function mutation(
  userId: string,
  id: string,
  payload: unknown,
  fn: (tx: Tx, u: User) => Promise<unknown>,
  allowBlocked = false,
) {
  requestId.parse(id);
  const signature = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
  return atomic(async (tx) => {
    const old = await tx.request.findUnique({
      where: { userId_id: { userId, id } },
    });
    if (old) {
      const saved = old.response as { signature: string; data: unknown };
      if (saved.signature !== signature)
        throw new Error("Идентификатор запроса уже использован");
      return saved.data;
    }
    const u = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    if (!allowBlocked && u.blocked) throw new Error("Аккаунт заблокирован");
    const data = await fn(tx, u);
    await tx.request.create({
      data: { userId, id, response: json({ signature, data }) },
    });
    return data;
  });
}
export async function canStart(tx: Tx) {
  if (
    (await tx.setting.findUnique({ where: { key: "maintenance" } }))?.value ===
    "true"
  )
    throw new Error("Техническое обслуживание. Попробуйте позже");
}
export function bonus(userId: string, id: string) {
  return mutation(userId, id, { op: "bonus" }, async (tx, u) => {
    if (u.bonusAt && Date.now() - u.bonusAt.getTime() < 86400000)
      throw new Error("Следующий бонус еще не доступен");
    await tx.user.update({
      where: { id: userId },
      data: { bonusAt: new Date() },
    });
    await ledger(tx, userId, 1000, "bonus", "Ежедневный бонус");
    return { profile: await profile(userId, tx) };
  });
}
export function playSolo(userId: string, input: unknown) {
  const data = soloSchema.parse(input);
  return mutation(
    userId,
    data.requestId,
    { op: "solo", ...data },
    async (tx) => {
      await canStart(tx);
      if (await tx.game.findFirst({ where: { userId, active: true } }))
        throw new Error("Сначала завершите Blackjack");
      if (data.kind === "blackjack") {
        const state = newBlackjack(data.bet);
        await ledger(tx, userId, -data.bet, "blackjack", "Blackjack: ставка");
        if (state.payout)
          await ledger(tx, userId, state.payout, "blackjack", state.result);
        const game = await tx.game.create({
          data: {
            userId,
            kind: "blackjack",
            state: json(state),
            active: state.active,
          },
        });
        return {
          game: blackjackView(game.id, state),
          profile: await profile(userId, tx),
        };
      }
      const result = slots(data.bet);
      await ledger(tx, userId, -result.stake, data.kind, "Ставка");
      if (result.payout)
        await ledger(
          tx,
          userId,
          result.payout,
          data.kind,
          "Выплата, включая возврат ставки",
        );
      await tx.game.create({
        data: { userId, kind: data.kind, active: false, state: json(result) },
      });
      return { result, profile: await profile(userId, tx) };
    },
  );
}
export function playBlackjack(userId: string, gameId: string, input: unknown) {
  const data = bjSchema.parse(input);
  return mutation(
    userId,
    data.requestId,
    { op: "blackjackAction", gameId, ...data },
    async (tx) => {
      const game = await tx.game.findFirst({
        where: { id: gameId, userId, kind: "blackjack", active: true },
      });
      if (!game) throw new Error("Нет активной раздачи");
      const state = game.state as unknown as Blackjack;
      const cost = blackjackCost(state, data.action);
      if (cost)
        await ledger(
          tx,
          userId,
          -cost,
          "blackjack",
          data.action === "split"
            ? "Сплит: вторая рука"
            : "Удвоение ставки руки",
        );
      blackjackAction(state, data.action);
      if (state.payout)
        await ledger(tx, userId, state.payout, "blackjack", state.result);
      await tx.game.update({
        where: { id: gameId },
        data: { active: state.active, state: json(state) },
      });
      return {
        game: blackjackView(gameId, state),
        profile: await profile(userId, tx),
      };
    },
    true,
  );
}
export async function soloState(userId: string) {
  const g = await db.game.findFirst({
    where: { userId, kind: "blackjack" },
    orderBy: { createdAt: "desc" },
  });
  return g ? blackjackView(g.id, g.state as unknown as Blackjack) : null;
}
async function save(tx: Tx, t: Table) {
  await tx.pokerTable.update({ where: { id: t.id }, data: { state: json(t) } });
}
async function recordFinish(tx: Tx, t: Table, wasLive: boolean) {
  if (wasLive && t.phase === "showdown")
    for (const p of t.players)
      await ledger(
        tx,
        p.id,
        0,
        "poker_hand",
        `Раздача ${t.handId?.slice(0, 8)}: ${p.stack - p.initial >= 0 ? "+" : ""}${p.stack - p.initial} за столом. ${p.status}`,
      );
}
async function removeLeaving(tx: Tx, t: Table) {
  for (const p of [...t.players])
    if (
      p.leaving ||
      p.stack < t.big ||
      (await tx.user.findUniqueOrThrow({ where: { id: p.id } })).blocked
    ) {
      await ledger(tx, p.id, p.stack, "poker_cashout", `Выход: ${t.name}`);
      t.players = t.players.filter((x) => x.id !== p.id);
      t.version++;
    }
}
export async function pokerViews(userId: string) {
  return (await tableStates(db))
    .filter(
      (t) =>
        !t.ownerId ||
        t.ownerId === userId ||
        t.members?.includes(userId) ||
        t.players.some((p) => p.id === userId),
    )
    .sort((a, b) => a.big - b.big)
    .map((t) => view(t, userId));
}
export function playPoker(userId: string, input: unknown) {
  const d = pokerSchema.parse(input);
  return mutation(
    userId,
    d.requestId,
    { scope: "poker", ...d },
    async (tx, u) => {
      if (d.op === "create") {
        if (u.blocked) throw new Error("Аккаунт заблокирован");
        await canStart(tx);
        const existing = (await tableStates(tx)).filter(
          (t) => t.ownerId === userId,
        );
        if (existing.length >= 5)
          throw new Error("Можно создать до пяти комнат");
        const id = `room-${randomBytes(10).toString("hex")}`;
        const t = newTable(id, d.big / 2, d.big);
        t.name = d.name;
        t.ownerId = userId;
        t.inviteCode = randomBytes(12).toString("hex");
        t.members = [userId];
        await tx.pokerTable.create({ data: { id, state: json(t) } });
        return { table: view(t, userId), profile: await profile(userId, tx) };
      }
      if (d.op === "invite") {
        if (u.blocked) throw new Error("Аккаунт заблокирован");
        const t = (await tableStates(tx)).find((t) => t.inviteCode === d.code);
        if (!t) throw new Error("Приглашение не найдено");
        t.members = [...new Set([...(t.members ?? []), userId])];
        t.version++;
        await save(tx, t);
        return { table: view(t, userId), profile: await profile(userId, tx) };
      }
      const row = await tx.pokerTable.findUnique({ where: { id: d.tableId } });
      if (!row) throw new Error("Стол не найден");
      const t = row.state as unknown as Table;
      if (
        t.ownerId &&
        t.ownerId !== userId &&
        !t.members?.includes(userId) &&
        !t.players.some((p) => p.id === userId)
      )
        throw new Error("Для этой комнаты нужно приглашение");
      if (d.op === "close") {
        if (t.ownerId !== userId)
          throw new Error("Закрыть комнату может только создатель");
        if (t.players.length || live(t))
          throw new Error("Сначала все игроки должны выйти из комнаты");
        await tx.pokerTable.delete({ where: { id: t.id } });
        return {
          table: view(t, userId),
          closed: true,
          profile: await profile(userId, tx),
        };
      }
      if (d.op === "join") {
        if (u.blocked) throw new Error("Аккаунт заблокирован");
        await canStart(tx);
        if (
          (await tableStates(tx)).some((x) =>
            x.players.some((p) => p.id === userId),
          )
        )
          throw new Error("Вы уже за столом");
        if (live(t) || t.phase === "showdown")
          throw new Error("Дождитесь окончания раздачи");
        if (t.players.length >= 6) throw new Error("Стол заполнен");
        if (d.buyIn < t.big * 20 || d.buyIn > t.big * 100)
          throw new Error(`Вход: ${t.big * 20}–${t.big * 100} фишек`);
        await ledger(tx, userId, -d.buyIn, "poker_buyin", `Вход: ${t.name}`);
        const seat = [0, 1, 2, 3, 4, 5].find(
          (s) => !t.players.some((p) => p.seat === s),
        )!;
        t.players.push({
          id: userId,
          name: u.name,
          seat,
          stack: d.buyIn,
          bet: 0,
          total: 0,
          cards: [],
          folded: false,
          acted: false,
          facedBet: 0,
          leaving: false,
          status: "Готов",
          initial: d.buyIn,
          presenceUntil: Date.now() + POKER_LEASE_MS,
        });
        if (t.players.length >= 2 && !t.deadline)
          t.deadline = Date.now() + 5000;
        t.version++;
      } else {
        const me = t.players.find((p) => p.id === userId);
        if (!me) throw new Error("Вы не за этим столом");
        if (d.op === "leave") {
          me.leaving = true;
          if (!live(t)) await removeLeaving(tx, t);
          t.version++;
        } else {
          if (me.leaving) throw new Error("Выход из-за стола уже запланирован");
          if (d.version !== t.version)
            throw new Error("Состояние стола изменилось. Обновите действие");
          if (t.deadline && Date.now() > t.deadline)
            throw new Error("Время хода истекло");
          const wasLive = live(t);
          action(t, userId, d.action, d.raiseTo);
          await recordFinish(tx, t, wasLive);
        }
      }
      await save(tx, t);
      return { table: view(t, userId), profile: await profile(userId, tx) };
    },
    true,
  );
}
export async function initializeTables(recoverActive = true) {
  await atomic(async (tx) => {
    for (const [id, small, big] of [
      ["green", 10, 20],
      ["gold", 50, 100],
      ["high", 250, 500],
    ] as const) {
      const row = await tx.pokerTable.findUnique({ where: { id } });
      if (!row)
        await tx.pokerTable.create({
          data: { id, state: json(newTable(id, small, big)) },
        });
    }
    if (recoverActive) {
      for (const t of await tableStates(tx)) {
        if (live(t)) {
          recover(t);
          for (const p of t.players)
            await ledger(
              tx,
              p.id,
              0,
              "poker_recovery",
              "Перезапуск: незавершенная раздача отменена, стек восстановлен",
            );
        }
        await removeLeaving(tx, t);
        await save(tx, t);
      }
    }
  });
}
export async function tickPoker(now = Date.now()): Promise<boolean> {
  return atomic(async (tx) => {
    let changed = false;
    const tables = await tableStates(tx);
    const leases = await tx.pokerPresence.findMany({
      where: {
        userId: { in: tables.flatMap((t) => t.players.map((p) => p.id)) },
      },
    });
    const onlineUntil = new Map<string, number>();
    for (const row of leases)
      onlineUntil.set(
        row.userId,
        Math.max(onlineUntil.get(row.userId) ?? 0, row.expiresAt.getTime()),
      );
    for (const t of tables) {
      let dirty = false;
      for (const p of t.players) {
        if (p.presenceUntil === undefined) {
          // Seats from before presence tracking have no evidence of activity.
          // Retire them once, instead of replaying new hands while nobody is here.
          p.presenceUntil = now;
          dirty = true;
        }
        const expiry = onlineUntil.get(p.id) ?? p.presenceUntil;
        if (!p.leaving && expiry <= now) {
          p.leaving = true;
          p.status = "Вышел из приложения";
          t.version++;
          dirty = true;
        }
      }
      // Deadlines are absolute and stored in PostgreSQL. Catch up after a
      // serverless instance was suspended without granting extra turn time.
      // Bound the work so a long offline period cannot monopolize the lock.
      for (let step = 0; step < 16; step++) {
        const before = JSON.stringify(t);
        const version = t.version;
        if (live(t)) {
          const p = t.players.find((p) => p.id === t.turn)!;
          if (!p?.leaving && (!t.deadline || now < t.deadline)) break;
          action(
            t,
            p.id,
            p.leaving ? "fold" : p.bet === t.currentBet ? "check" : "fold",
            undefined,
            p.leaving ? now : t.deadline!,
          );
          await recordFinish(tx, t, true);
        } else {
          await removeLeaving(tx, t);
          if (t.phase === "showdown") {
            if (!t.deadline || now < t.deadline) {
              if (before !== JSON.stringify(t)) dirty = true;
              break;
            }
            const endedAt = t.deadline;
            t.phase = "waiting";
            t.deadline = endedAt + 5000;
            t.board = [];
            t.players.forEach((p) => {
              p.cards = [];
              p.total = 0;
              p.bet = 0;
              p.status = "Готов";
            });
            t.version++;
          }
          if (t.phase === "waiting") {
            if (t.players.length < 2) t.deadline = null;
            else if (
              (await tx.setting.findUnique({ where: { key: "maintenance" } }))
                ?.value === "true"
            )
              t.deadline = null;
            else if (!t.deadline) t.deadline = now + 5000;
            else if (now >= t.deadline) start(t, t.deadline);
          }
        }
        if (before !== JSON.stringify(t)) {
          if (t.version === version) t.version++;
          dirty = true;
        }
        if (live(t) && t.players.find((p) => p.id === t.turn)?.leaving)
          continue;
        if (!t.deadline || t.deadline > now) break;
      }
      if (dirty) {
        await save(tx, t);
        changed = true;
      }
    }
    return changed;
  });
}
