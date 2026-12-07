import { z } from "zod";
import { isCorner, isSplit } from "../shared/roulette.js";
const amount = z.number().int().min(10).max(1000).multipleOf(10);
const numbers = z.array(z.number().int().min(0).max(36));
export const rouletteBetSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("number"),
    value: z.number().int().min(0).max(36),
    amount,
  }),
  z.object({
    type: z.enum(["dozen", "column"]),
    value: z.number().int().min(1).max(3),
    amount,
  }),
  z.object({
    type: z.enum(["red", "black", "even", "odd", "low", "high"]),
    amount,
  }),
  z.object({
    type: z.literal("split"),
    numbers: numbers
      .length(2)
      .refine(isSplit, "Ребро должно соединять два соседних числа")
      .transform((n) => n.sort((a, b) => a - b)),
    amount,
  }),
  z.object({
    type: z.literal("corner"),
    numbers: numbers
      .length(4)
      .refine(isCorner, "Угол должен соединять четыре соседних числа")
      .transform((n) => n.sort((a, b) => a - b)),
    amount,
  }),
]);
const requestId = z.string().uuid();
const roundId = z.string().uuid();
export const rouletteCommandSchema = z.discriminatedUnion("op", [
  z.object({
    requestId,
    roundId,
    op: z.literal("add"),
    bets: z.array(rouletteBetSchema).min(1).max(100),
  }),
  z.object({ requestId, roundId, op: z.enum(["undo", "clear"]) }),
]);
