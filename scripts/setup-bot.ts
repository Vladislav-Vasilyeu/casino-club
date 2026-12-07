import "dotenv/config";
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
await call("setMyCommands", {
  commands: [{ command: "start", description: "Открыть казино" }],
});
await call("setMyDescription", {
  description:
    "Blackjack, покер, рулетка и слоты. 10 000 виртуальных фишек на старте и ежедневный бонус. Без покупок, реальных денег и вывода.",
});
await call("setMyShortDescription", {
  short_description:
    "Играй ради игры: Blackjack, покер, рулетка и слоты. Только виртуальные фишки.",
});
await call("setWebhook", {
  url: `${url.replace(/\/$/, "")}/api/bot/webhook`,
  secret_token: secret,
  allowed_updates: ["message"],
});
