import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { parse } from "dotenv";
const source = readFileSync(".env", "utf8");
const local = parse(source);
const cloud = parse(readFileSync(".env.production.local", "utf8"));
if (!local.BOT_TOKEN || !cloud.DATABASE_URL)
  throw new Error("Missing local bot token or provisioned cloud database");
if (!local.BOT_WEBHOOK_SECRET) {
  local.BOT_WEBHOOK_SECRET = randomBytes(32).toString("hex");
  writeFileSync(
    ".env",
    source.trimEnd() + `\nBOT_WEBHOOK_SECRET=${local.BOT_WEBHOOK_SECRET}\n`,
  );
}
const database = new URL(cloud.DATABASE_URL);
database.searchParams.set("connection_limit", "3");
database.searchParams.set("pool_timeout", "15");
const settings = {
  BOT_TOKEN: local.BOT_TOKEN,
  BOT_WEBHOOK_SECRET: local.BOT_WEBHOOK_SECRET,
  ADMIN_IDS: local.ADMIN_IDS === "1001" ? "" : (local.ADMIN_IDS ?? ""),
  DEV_AUTH: "false",
  NODE_ENV: "production",
  APP_NAME: local.APP_NAME ?? "Casino Club",
  ROULETTE_BET_SECONDS: local.ROULETTE_BET_SECONDS ?? "20",
  ROULETTE_SPIN_SECONDS: local.ROULETTE_SPIN_SECONDS ?? "8",
  ROULETTE_RESULT_SECONDS: local.ROULETTE_RESULT_SECONDS ?? "5",
  DATABASE_URL: database.href,
};
if (process.argv[2]) {
  if (!process.argv[2].startsWith("https://"))
    throw new Error("HTTPS required");
  settings.APP_URL = process.argv[2];
}
const cli = join(process.env.APPDATA, "npm/node_modules/vercel/dist/vc.js");
for (const [key, value] of Object.entries(settings)) {
  const secret = ["BOT_TOKEN", "BOT_WEBHOOK_SECRET", "DATABASE_URL"].includes(
    key,
  );
  const result = spawnSync(
    process.execPath,
    [
      cli,
      "--scope",
      "vladislavs-projects-5e89c036",
      "env",
      "add",
      key,
      "--environment",
      "production",
      "--type",
      secret ? "secret" : "config",
      "--force",
      "--yes",
    ],
    { input: value, encoding: "utf8" },
  );
  if (result.status !== 0) {
    console.error(
      (result.stderr ?? "").replaceAll(value || "__EMPTY__", "[redacted]"),
    );
    process.exit(result.status ?? 1);
  }
  console.log(`${key}: configured (${secret ? "secret" : "config"})`);
}
