import "dotenv/config";
import { readFile } from "node:fs/promises";
const token = process.env.BOT_TOKEN;
const url =
  process.argv.find((arg) => arg.startsWith("--url="))?.slice(6) ??
  process.env.APP_URL;
const secret = process.env.BOT_WEBHOOK_SECRET;
if (
  !token ||
  !url?.startsWith("https://") ||
  !secret ||
  !/^[A-Za-z0-9_-]{1,256}$/.test(secret)
)
  throw new Error(
    "Задайте BOT_TOKEN, HTTPS APP_URL и BOT_WEBHOOK_SECRET (A–Z, a–z, 0–9, _, -)",
  );
async function call(method: string, data: unknown) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
    });
    const result = (await r.json()) as { ok: boolean; description?: string };
    if (!result.ok) throw new Error(result.description ?? "Telegram API error");
    console.log(`${method}: OK`);
  } catch {
    throw new Error(
      `${method}: не удалось настроить Telegram. Проверьте параметры и подключение.`,
    );
  }
}
await call("setChatMenuButton", {
  menu_button: { type: "web_app", text: "Играть", web_app: { url } },
});
await call("setMyName", { name: "Casino Club ♠" });
await call("setMyCommands", {
  commands: [
    { command: "start", description: "♠ Добро пожаловать в Casino Club" },
    { command: "play", description: "🎲 Открыть игры" },
    { command: "poker", description: "♣ Покер с друзьями и свои комнаты" },
    { command: "help", description: "📖 Как играть и получать фишки" },
  ],
});
await call("setMyDescription", {
  description:
    "♠ Casino Club — играй ради игры.\n\nBlackjack со сплитом, покер с друзьями в своих комнатах, европейская рулетка и Lucky Seven.\n\n🎁 10 000 фишек на старте и 1 000 каждые 24 часа.\n\nТолько виртуальные фишки — без покупок, реальных ставок и вывода денег. Нажми «Играть» и займи место за столом.",
});
await call("setMyShortDescription", {
  short_description:
    "♠ Blackjack, покер с друзьями, рулетка и слоты. 10 000 фишек на старте. Только игра — без реальных денег.",
});
const avatar = process.argv
  .find((arg) => arg.startsWith("--avatar="))
  ?.slice(9);
if (avatar) {
  const form = new FormData();
  form.set(
    "photo",
    JSON.stringify({ type: "static", photo: "attach://avatar" }),
  );
  form.set(
    "avatar",
    new Blob([await readFile(avatar)], { type: "image/jpeg" }),
    "casino-club.jpg",
  );
  try {
    const r = await fetch(
      `https://api.telegram.org/bot${token}/setMyProfilePhoto`,
      { method: "POST", body: form, signal: AbortSignal.timeout(30000) },
    );
    const result = (await r.json()) as { ok: boolean };
    if (!result.ok) throw new Error("Telegram rejected avatar");
    console.log("setMyProfilePhoto: OK");
  } catch {
    throw new Error("Не удалось установить аватар Telegram");
  }
}
await call("setWebhook", {
  url: `${url.replace(/\/$/, "")}/api/bot/webhook`,
  secret_token: secret,
  allowed_updates: ["message"],
});
