import { randomInt } from "node:crypto";
import type { RouletteRound } from "@prisma/client";
import type { RouletteBet, RouletteState } from "../shared/types.js";
import { atomic, json, ledger, type Tx } from "./db.js";
import { mutation, profile, canStart } from "./services.js";
import { roulette } from "./games/solo.js";
import { rouletteCommandSchema } from "./roulette-schema.js";
import { betLabel } from "../shared/roulette.js";

function duration(key: string, fallback: number, min: number, max: number) {
  const n = Number(process.env[key] ?? fallback);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error(`Invalid ${key}`);
  return n;
}
const BET_MS = duration("ROULETTE_BET_SECONDS", 20, 10, 120) * 1000;
const SPIN_MS = duration("ROULETTE_SPIN_SECONDS", 8, 4, 30) * 1000;
const RESULT_MS = duration("ROULETTE_RESULT_SECONDS", 5, 3, 15) * 1000;
const CYCLE_MS = BET_MS + SPIN_MS + RESULT_MS;
export function roundPhase(
  r: Pick<RouletteRound, "closesAt" | "revealAt">,
  now: number,
): RouletteState["round"]["phase"] {
  return now < r.closesAt.getTime()
    ? "betting"
    : now < r.revealAt.getTime()
      ? "spinning"
      : "result";
}
async function settle(tx: Tx, r: RouletteRound) {
  if (r.settled) return;
  for (const wager of await tx.rouletteWager.findMany({
    where: { roundId: r.id },
  })) {
    const result = roulette(wager.bets as unknown as RouletteBet[], r.number);
    if (wager.stake > 0)
      await ledger(
        tx,
        wager.userId,
        result.payout,
        "roulette",
        `Рулетка #${r.id.slice(0, 6)}: выпало ${r.number}. Возврат ${result.payout} из ставки ${wager.stake}`,
      );
    await tx.rouletteWager.update({
      where: { id: wager.id },
      data: { payout: result.payout },
    });
  }
  await tx.rouletteRound.update({
    where: { id: r.id },
    data: { settled: true },
  });
  r.settled = true;
}
async function advance(tx: Tx, now: number) {
  let changed = false;
  for (const old of await tx.rouletteRound.findMany({
    where: { settled: false, revealAt: { lte: new Date(now) } },
  })) {
    await settle(tx, old);
    changed = true;
  }
  let round = await tx.rouletteRound.findFirst({
    where: { opensAt: { lte: new Date(now) }, endsAt: { gt: new Date(now) } },
    orderBy: { opensAt: "desc" },
  });
  if (!round) {
    const previous = await tx.rouletteRound.findFirst({
      orderBy: { opensAt: "desc" },
    });
    const opensAt = Math.max(
      Math.floor(now / CYCLE_MS) * CYCLE_MS,
      previous?.endsAt.getTime() ?? 0,
    );
    round = await tx.rouletteRound.create({
      data: {
        opensAt: new Date(opensAt),
        closesAt: new Date(opensAt + BET_MS),
        revealAt: new Date(opensAt + BET_MS + SPIN_MS),
        endsAt: new Date(opensAt + CYCLE_MS),
        number: randomInt(37),
      },
    });
    changed = true;
    if (round.revealAt.getTime() <= now) await settle(tx, round);
  }
  return { round, changed };
}
async function snapshot(
  tx: Tx,
  userId: string,
  r: RouletteRound,
  now: number,
): Promise<RouletteState> {
  const [mine, history, previous, me, maintenance] = await Promise.all([
    tx.rouletteWager.findUnique({
      where: { roundId_userId: { roundId: r.id, userId } },
    }),
    tx.rouletteRound.findMany({
      where: { settled: true, revealAt: { lte: new Date(now) } },
      orderBy: { revealAt: "desc" },
      take: 20,
      select: { id: true, number: true, revealAt: true },
    }),
    tx.rouletteWager.findFirst({
      where: {
        userId,
        roundId: { not: r.id },
        stake: { gt: 0 },
        round: { settled: true },
      },
      orderBy: { createdAt: "desc" },
    }),
    profile(userId, tx),
    tx.setting.findUnique({ where: { key: "maintenance" } }),
  ]);
  const phase = roundPhase(r, now);
  return {
    serverNow: now,
    round: {
      id: r.id,
      opensAt: r.opensAt.getTime(),
      closesAt: r.closesAt.getTime(),
      revealAt: r.revealAt.getTime(),
      endsAt: r.endsAt.getTime(),
      phase,
      landing: phase === "betting" ? null : r.number,
      result: phase === "result" ? r.number : null,
    },
    mine: {
      bets: (mine?.bets as unknown as RouletteBet[]) ?? [],
      stake: mine?.stake ?? 0,
      payout: mine?.payout ?? null,
    },
    history: history.map((h) => ({ ...h, revealAt: h.revealAt.getTime() })),
    previousBets: (previous?.bets as unknown as RouletteBet[]) ?? [],
    profile: me,
    maintenance: maintenance?.value === "true",
  };
}
export function rouletteState(userId: string, clock?: number) {
  return atomic(async (tx) => {
    const now = clock ?? Date.now();
    const { round } = await advance(tx, now);
    return snapshot(tx, userId, round, now);
  });
}
export function rouletteCommand(
  userId: string,
  input: unknown,
  clock?: number,
) {
  const d = rouletteCommandSchema.parse(input);
  return mutation(
    userId,
    d.requestId,
    { scope: "roulette", ...d },
    async (tx) => {
      const now = clock ?? Date.now();
      const { round } = await advance(tx, now);
      if (round.id !== d.roundId || roundPhase(round, now) !== "betting")
        throw new Error("Прием ставок завершен. Дождитесь следующего раунда");
      const existing = await tx.rouletteWager.findUnique({
        where: { roundId_userId: { roundId: round.id, userId } },
      });
      const old = (existing?.bets as unknown as RouletteBet[]) ?? [];
      let bets: RouletteBet[];
      if (d.op === "add") {
        await canStart(tx);
        bets = [...old, ...d.bets];
        if (bets.length > 100 || bets.reduce((s, b) => s + b.amount, 0) > 1000)
          throw new Error("Не больше 1 000 фишек за раунд");
        const stake = d.bets.reduce((s, b) => s + b.amount, 0);
        await ledger(
          tx,
          userId,
          -stake,
          "roulette",
          `Рулетка #${round.id.slice(0, 6)}: ${d.bets.length === 1 ? betLabel(d.bets[0]) : "набор ставок"}`,
        );
      } else {
        if (!existing || !old.length) throw new Error("Нет ставок для отмены");
        bets = d.op === "clear" ? [] : old.slice(0, -1);
        const refund =
          old.reduce((s, b) => s + b.amount, 0) -
          bets.reduce((s, b) => s + b.amount, 0);
        await ledger(
          tx,
          userId,
          refund,
          "roulette_refund",
          `Рулетка #${round.id.slice(0, 6)}: отмена ставки`,
        );
      }
      const stake = bets.reduce((s, b) => s + b.amount, 0);
      await tx.rouletteWager.upsert({
        where: { roundId_userId: { roundId: round.id, userId } },
        create: { roundId: round.id, userId, bets: json(bets), stake },
        update: { bets: json(bets), stake },
      });
      return snapshot(tx, userId, round, now);
    },
    d.op !== "add",
  );
}
let nextTickAt = 0;
export function tickRoulette(clock?: number): Promise<boolean> {
  const now = clock ?? Date.now();
  if (clock === undefined && now < nextTickAt) return Promise.resolve(false);
  return atomic(async (tx) => {
    const { round, changed } = await advance(tx, now);
    const phase = roundPhase(round, now);
    if (clock === undefined)
      nextTickAt =
        phase === "betting"
          ? round.closesAt.getTime()
          : phase === "spinning"
            ? round.revealAt.getTime()
            : round.endsAt.getTime();
    return changed;
  });
}
