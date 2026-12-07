import { randomBytes } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { atomic, db } from "./db.js";
export const production = process.env.NODE_ENV === "production";
export const devAuth = process.env.DEV_AUTH === "true" && !production;
export const adminIds = new Set(
  (process.env.ADMIN_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);
export { verifyTelegram } from "./telegram.js";
export function cookieToken(cookie?: string) {
  return cookie
    ?.split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith("casino_session="))
    ?.slice(15);
}
export async function authenticate(cookie?: string, bearer?: string) {
  const token = bearer?.startsWith("Bearer ")
    ? bearer.slice(7)
    : cookieToken(cookie);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const session = await db.session.findUnique({
    where: { token },
    include: { user: true },
  });
  return session && session.expiresAt > new Date() ? session.user : null;
}
export async function login(
  identity: { id: string; name: string; username?: string; photo?: string },
  res: Response,
) {
  const session = await atomic(async (tx) => {
    const existing = await tx.user.findUnique({ where: { id: identity.id } });
    if (!existing) {
      await tx.user.create({
        data: {
          id: identity.id,
          name: identity.name,
          username: identity.username,
          photo: identity.photo,
        },
      });
      await tx.ledger.create({
        data: {
          userId: identity.id,
          amount: 10000,
          kind: "welcome",
          detail: "Стартовые фишки",
        },
      });
    } else
      await tx.user.update({
        where: { id: identity.id },
        data: {
          name: identity.name,
          username: identity.username,
          photo: identity.photo,
        },
      });
    const token = randomBytes(32).toString("hex");
    return tx.session.create({
      data: {
        token,
        userId: identity.id,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      },
    });
  });
  res.cookie("casino_session", session.token, {
    httpOnly: true,
    secure: production,
    sameSite: "lax",
    maxAge: 7 * 86400000,
    path: "/",
  });
  return session.token;
}
export async function required(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const user = await authenticate(
      req.headers.cookie,
      req.headers.authorization,
    );
    if (!user) {
      res.status(401).json({ error: "Откройте приложение через Telegram" });
      return;
    }
    res.locals.user = user;
    next();
  } catch (e) {
    next(e);
  }
}
