import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { Server } from "socket.io";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { rouletteState, rouletteCommand, tickRoulette } from "./roulette.js";
import { randomUUID } from "node:crypto";
import { pokerPresence } from "./poker-presence.js";
import { atomic, db } from "./db.js";
import {
  adminIds,
  authenticate,
  devAuth,
  login,
  production,
  required,
  verifyTelegram,
} from "./auth.js";
import {
  bonus,
  initializeTables,
  mutation,
  playBlackjack,
  playPoker,
  playSolo,
  pokerViews,
  profile,
  soloState,
  tickPoker,
} from "./services.js";
const publicUrl =
  process.env.APP_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:5173");
if (
  production &&
  (!process.env.BOT_TOKEN ||
    process.env.DEV_AUTH === "true" ||
    !publicUrl.startsWith("https://"))
)
  throw new Error(
    "Production требует BOT_TOKEN, HTTPS APP_URL и DEV_AUTH=false",
  );
const app = express();
const http = createServer(app);
const serverless = process.env.VERCEL === "1";
if (serverless) app.set("trust proxy", 1);
const origin = new URL(publicUrl).origin;
const allowed = new Set([
  origin,
  ...(serverless && process.env.VERCEL_URL
    ? [`https://${process.env.VERCEL_URL}`]
    : []),
  ...(!production
    ? [
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:3001",
        "http://localhost:3001",
      ]
    : []),
]);
app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "upgrade-insecure-requests": production ? [] : null,
        "script-src": ["'self'", "https://telegram.org"],
        "style-src": ["'self'", "'unsafe-inline'"],
        "img-src": ["'self'", "data:", "https:"],
        "connect-src": ["'self'", "ws:", "wss:"],
        "frame-ancestors": [
          "https://web.telegram.org",
          "https://*.telegram.org",
        ],
      },
    },
    strictTransportSecurity: production ? undefined : false,
    xFrameOptions: false,
  }),
);
app.use(express.json({ limit: "16kb" }));
app.use(
  "/api",
  rateLimit({
    windowMs: 60000,
    limit: 1200,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);
app.use((req, res, next) => {
  if (
    req.method !== "GET" &&
    req.headers.origin &&
    !allowed.has(req.headers.origin)
  ) {
    res.status(403).json({ error: "Недопустимый источник запроса" });
    return;
  }
  next();
});
app.get("/api/health", async (_req, res) => {
  try {
    await db.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});
app.get("/api/config", async (_req, res) =>
  res.json({
    name: process.env.APP_NAME ?? "Casino Club",
    devAuth,
    maintenance:
      (await db.setting.findUnique({ where: { key: "maintenance" } }))
        ?.value === "true",
  }),
);
app.post(
  "/api/auth/telegram",
  rateLimit({ windowMs: 60000, limit: 20 }),
  async (req, res) => {
    const { initData } = z
      .object({ initData: z.string().min(1).max(12000) })
      .parse(req.body);
    const identity = verifyTelegram(initData, process.env.BOT_TOKEN ?? "");
    const token = await login(identity, res);
    res.json({ ok: true, token });
  },
);
app.post("/api/auth/dev", async (req, res) => {
  if (!devAuth) {
    res.status(404).json({ error: "Не найдено" });
    return;
  }
  const { id } = z
    .object({ id: z.enum(["1001", "1002", "1003", "1004", "1005", "1006"]) })
    .parse(req.body);
  const token = await login(
    {
      id,
      name: (
        {
          "1001": "Александр",
          "1002": "Мария",
          "1003": "Дмитрий",
          "1004": "Анна",
          "1005": "Максим",
          "1006": "Виктория",
        } as Record<string, string>
      )[id],
    },
    res,
  );
  res.json({ ok: true, token });
});
app.post("/api/bot/webhook", async (req, res) => {
  const expected = process.env.BOT_WEBHOOK_SECRET;
  if (!expected || req.get("X-Telegram-Bot-Api-Secret-Token") !== expected) {
    res.sendStatus(403);
    return;
  }
  const message = req.body?.message;
  if (
    typeof message?.text === "string" &&
    /^\/(?:start|play|poker|help)(?:@\w+)?(?:\s|$)/.test(message.text) &&
    message.chat?.type === "private"
  ) {
    const invite = message.text.match(
      /^\/start(?:@\w+)?\s+poker_([a-f0-9]{24})\s*$/,
    )?.[1];
    const launchUrl = new URL(publicUrl);
    if (invite) launchUrl.searchParams.set("room", invite);
    const command = message.text.match(/^\/(\w+)/)?.[1];
    if (command === "poker") launchUrl.searchParams.set("game", "poker");
    const response = await fetch(
      `https://api.telegram.org/bot${process.env.BOT_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: message.chat.id,
          text: invite
            ? "Тебя пригласили за покерный стол. Открой комнату и займи свободное место."
            : command === "help"
              ? "♠ Как играть в Casino Club\n\n🎁 На старте — 10 000 фишек. Бонус 1 000 доступен в профиле каждые 24 часа.\n\n♣ В покере можно создать комнату и пригласить друзей через Telegram. Правила и выплаты есть на экране каждой игры.\n\nПри выходе из приложения место за покерным столом освобождается автоматически; незавершенная раздача сначала рассчитывается.\n\nТолько виртуальные фишки — без покупок и вывода денег."
              : command === "poker"
                ? "♣ Покер с друзьями\n\nВыбери общий стол или создай свою комнату. Нажми «Пригласить в Telegram» и собери компанию до 6 игроков.\n\nТвои карты всегда перед тобой. Все ставки — виртуальные фишки."
                : `♠ ${process.env.APP_NAME ?? "Casino Club"}\nИграй ради игры.\n\n♣ Blackjack со сплитом и покер с друзьями\n◉ Европейская рулетка\n🎰 Lucky Seven\n\n🎁 10 000 фишек на старте и 1 000 каждые 24 часа.\n\nТолько виртуальные фишки — без покупок, реальных ставок и вывода денег.`,
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: invite
                    ? "♠ Открыть комнату"
                    : command === "poker"
                      ? "♣ Открыть покер"
                      : "♠ Играть",
                  web_app: { url: launchUrl.href },
                },
              ],
            ],
          },
        }),
        signal: AbortSignal.timeout(10000),
      },
    );
    const result = (await response.json()) as { ok: boolean };
    if (!result.ok) throw new Error("Не удалось ответить через Telegram");
  }
  res.json({ ok: true });
});
app.use("/api", required, async (_req, _res, next) => {
  _res.set("Cache-Control", "no-store");
  // Settle completed roulette wagers before any authenticated wallet read or
  // game action, even when the player returns on another page after going offline.
  await tickRoulette();
  if (await tickPoker()) io.emit("refresh");
  next();
});
app.post("/api/poker/presence", async (req, res) => {
  res.json(await pokerPresence(res.locals.user.id, req.body));
});
app.get("/api/me", async (_req, res) =>
  res.json(await profile(res.locals.user.id)),
);
app.get("/api/history", async (req, res) => {
  const cursor = z.string().uuid().optional().parse(req.query.cursor);
  const rows = await db.ledger.findMany({
    where: { userId: res.locals.user.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 31,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  res.json({
    rows: rows.slice(0, 30),
    nextCursor: rows.length > 30 ? rows[29].id : null,
  });
});
app.post("/api/bonus", async (req, res) =>
  res.json(await bonus(res.locals.user.id, req.body.requestId)),
);
app.get("/api/blackjack", async (_req, res) =>
  res.json({ game: await soloState(res.locals.user.id) }),
);
app.post("/api/games", async (req, res) =>
  res.json(await playSolo(res.locals.user.id, req.body)),
);
app.get("/api/roulette", async (_req, res) =>
  res.json(await rouletteState(res.locals.user.id)),
);
app.post("/api/roulette/bets", async (req, res) => {
  res.json(await rouletteCommand(res.locals.user.id, req.body));
});
app.post("/api/blackjack/:id", async (req, res) =>
  res.json(
    await playBlackjack(res.locals.user.id, String(req.params.id), req.body),
  ),
);
app.get("/api/poker", async (_req, res) => {
  const [tables, me] = await Promise.all([
    pokerViews(res.locals.user.id),
    profile(res.locals.user.id),
  ]);
  res.json({ tables, profile: me });
});
app.post("/api/poker", async (req, res) => {
  const data = await playPoker(res.locals.user.id, req.body);
  io.emit("refresh");
  res.json(data);
});
app.use("/api/admin", (_req, res, next) => {
  if (!adminIds.has(res.locals.user.id)) {
    res.status(403).json({ error: "Нет доступа" });
    return;
  }
  next();
});
app.get("/api/admin", async (req, res) => {
  const search = z.string().max(100).optional().parse(req.query.search) ?? "";
  const [users, logs, audit, maintenance] = await Promise.all([
    db.user.findMany({
      where: {
        OR: [
          { id: { contains: search } },
          { name: { contains: search, mode: "insensitive" } },
        ],
      },
      take: 50,
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, balance: true, blocked: true },
    }),
    db.ledger.findMany({
      where: search ? { userId: search } : {},
      take: 50,
      orderBy: { createdAt: "desc" },
    }),
    db.audit.findMany({ take: 30, orderBy: { createdAt: "desc" } }),
    db.setting.findUnique({ where: { key: "maintenance" } }),
  ]);
  res.json({ users, logs, audit, maintenance: maintenance?.value === "true" });
});
app.post("/api/admin", async (req, res) => {
  const d = z
    .object({
      requestId: z.string().uuid(),
      action: z.enum(["block", "maintenance"]),
      userId: z.string().optional(),
      value: z.boolean(),
    })
    .parse(req.body);
  const data = await mutation(
    res.locals.user.id,
    d.requestId,
    { op: "admin", ...d },
    async (tx) => {
      if (d.action === "block") {
        if (!d.userId || adminIds.has(d.userId))
          throw new Error("Нельзя блокировать администратора");
        await tx.user.update({
          where: { id: d.userId },
          data: { blocked: d.value },
        });
      } else
        await tx.setting.upsert({
          where: { key: "maintenance" },
          create: { key: "maintenance", value: String(d.value) },
          update: { value: String(d.value) },
        });
      await tx.audit.create({
        data: { actor: res.locals.user.id, action: JSON.stringify(d) },
      });
      return { ok: true };
    },
    true,
  );
  io.emit("refresh");
  res.json(data);
});
app.use("/api", (_req, res) =>
  res.status(404).json({ error: "Маршрут не найден" }),
);
app.use(express.static(resolve("dist")));
app.get("/{*path}", (_req, res) => res.sendFile(resolve("dist/index.html")));
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (err instanceof z.ZodError) {
      res.status(400).json({
        error: "Проверьте параметры запроса",
        details: err.issues.map((x) => x.message),
      });
      return;
    }
    const message = err instanceof Error ? err.message : "Ошибка сервера";
    if (
      message.includes("prisma") ||
      message.includes("Invalid `") ||
      message.includes("Transaction")
    ) {
      console.error("Database operation failed");
      res
        .status(503)
        .json({ error: "Сервис временно недоступен. Повторите запрос" });
      return;
    }
    res.status(400).json({ error: message });
  },
);
const io = new Server(http, {
  path: "/api/socket",
  maxHttpBufferSize: 16384,
  allowRequest: (req, done) =>
    done(null, !req.headers.origin || allowed.has(req.headers.origin)),
});
io.use(async (socket, next) => {
  try {
    const token =
      typeof socket.handshake.auth.token === "string"
        ? `Bearer ${socket.handshake.auth.token}`
        : undefined;
    const user = await authenticate(socket.request.headers.cookie, token);
    if (!user) throw new Error("Нет сессии");
    socket.data.userId = user.id;
    socket.data.bearer = token;
    next();
  } catch {
    next(new Error("Войдите заново"));
  }
});
io.on("connection", (socket) => {
  // Keep old, already-open clients alive through the first rollout. New clients
  // report visibility explicitly, so socket pongs must not override their away state.
  if (!socket.handshake.auth.presenceId) {
    const clientId = randomUUID();
    let sequence = 0;
    const legacyPresence = (mode: "active" | "close") => {
      void pokerPresence(socket.data.userId, {
        clientId,
        sequence: ++sequence,
        mode,
      }).catch(() => console.error("Poker presence update failed"));
    };
    legacyPresence("active");
    const packet = (p: { type: string }) => {
      if (p.type === "pong") legacyPresence("active");
    };
    socket.conn.on("packet", packet);
    socket.on("disconnect", () => {
      socket.conn.off("packet", packet);
      legacyPresence("close");
    });
  }
  let last = 0;
  socket.on("poker:command", async (payload, ack) => {
    if (typeof ack !== "function") return;
    if (Date.now() - last < 150) {
      ack({ error: "Слишком частые действия" });
      return;
    }
    last = Date.now();
    try {
      const user = await authenticate(
        socket.request.headers.cookie,
        socket.data.bearer,
      );
      if (!user) throw new Error("Войдите заново");
      if (serverless) await tickPoker();
      const data = await playPoker(user.id, payload);
      ack({ data });
      io.emit("refresh");
    } catch (e) {
      ack({
        error:
          e instanceof z.ZodError
            ? "Проверьте параметры"
            : e instanceof Error
              ? e.message
              : "Ошибка действия",
      });
    }
  });
});
await initializeTables(!serverless);
let ticking = false;
const interval = setInterval(async () => {
  if (ticking) return;
  if (serverless && io.engine.clientsCount === 0) return;
  ticking = true;
  try {
    if (await tickPoker()) io.emit("refresh");
    if (await tickRoulette()) io.emit("roulette:refresh");
  } catch {
    console.error("Poker timer failed; will retry");
  } finally {
    ticking = false;
  }
}, 500);
interval.unref();
if (!serverless)
  http.listen(
    Number(process.env.PORT ?? 3001),
    process.env.HOST ?? "127.0.0.1",
    () =>
      console.log(
        `Casino API :${process.env.PORT ?? 3001}, dev auth ${devAuth ? "ON" : "OFF"}`,
      ),
  );
async function shutdown() {
  clearInterval(interval);
  io.close();
  http.close();
  await db.$disconnect();
  process.exit(0);
}
if (!serverless) {
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
export default http;
