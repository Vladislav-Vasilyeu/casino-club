import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";
export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;
// One lock serializes wallet/table transitions across HTTP, sockets and timers.
export function atomic<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(724019)`;
      return fn(tx);
    },
    { maxWait: 15000, timeout: 15000 },
  );
}
export async function ledger(
  tx: Tx,
  userId: string,
  amount: number,
  kind: string,
  detail: string,
) {
  if (!Number.isSafeInteger(amount)) throw new Error("Недопустимая сумма");
  if (amount < 0) {
    const updated = await tx.user.updateMany({
      where: { id: userId, balance: { gte: -amount } },
      data: { balance: { increment: amount } },
    });
    if (!updated.count) throw new Error("Недостаточно фишек");
  } else if (amount > 0)
    await tx.user.update({
      where: { id: userId },
      data: { balance: { increment: amount } },
    });
  await tx.ledger.create({ data: { userId, amount, kind, detail } });
}
export const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
