import { z } from "zod";
import { atomic } from "./db.js";

export const POKER_LEASE_MS = 45_000;
export const POKER_EXIT_GRACE_MS = 8_000;
const schema = z.object({
  clientId: z.string().uuid(),
  sequence: z.number().int().min(0).max(2147483647),
  mode: z.enum(["active", "away", "close"]),
});
// Persisted leases work across Vercel instances; an older, delayed pagehide
// request cannot override a newer foreground heartbeat from the same document.
export function pokerPresence(
  userId: string,
  input: unknown,
  now = Date.now(),
) {
  const d = schema.parse(input);
  return atomic(async (tx) => {
    const old = await tx.pokerPresence.findUnique({
      where: { clientId: d.clientId },
    });
    if (old && old.userId !== userId) throw new Error("Недопустимый клиент");
    if (!old || old.sequence < d.sequence) {
      const expiresAt = new Date(
        now + (d.mode === "active" ? POKER_LEASE_MS : POKER_EXIT_GRACE_MS),
      );
      await tx.pokerPresence.upsert({
        where: { clientId: d.clientId },
        create: {
          clientId: d.clientId,
          userId,
          sequence: d.sequence,
          expiresAt,
        },
        update: { sequence: d.sequence, expiresAt },
      });
    }
    return { ok: true };
  });
}
