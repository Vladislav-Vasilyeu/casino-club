import { createHmac, timingSafeEqual } from "node:crypto";
export function verifyTelegram(
  raw: string,
  token: string,
  now = Date.now(),
): { id: string; name: string; username?: string; photo?: string } {
  const params = new URLSearchParams(raw);
  const hash = params.get("hash");
  params.delete("hash");
  if ([...params.keys()].some((key, i, keys) => keys.indexOf(key) !== i))
    throw new Error("Повторяющиеся поля Telegram");
  const date = Number(params.get("auth_date"));
  if (
    !Number.isFinite(date) ||
    now / 1000 - date > 3600 ||
    date > now / 1000 + 30
  )
    throw new Error("Вход устарел. Откройте приложение заново");
  const check = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const expected = createHmac("sha256", secret).update(check).digest();
  if (
    !hash ||
    !/^[a-f0-9]{64}$/i.test(hash) ||
    !timingSafeEqual(expected, Buffer.from(hash, "hex"))
  )
    throw new Error("Неверная подпись Telegram");
  const user = JSON.parse(params.get("user") ?? "null");
  if (
    !user ||
    !Number.isSafeInteger(user.id) ||
    user.id <= 0 ||
    typeof user.first_name !== "string"
  )
    throw new Error("Нет данных пользователя");
  return {
    id: String(user.id),
    name: [user.first_name, user.last_name]
      .filter(Boolean)
      .join(" ")
      .slice(0, 100),
    username: user.username,
    photo:
      typeof user.photo_url === "string" &&
      user.photo_url.startsWith("https://")
        ? user.photo_url
        : undefined,
  };
}
