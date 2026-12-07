import { spawnSync } from "node:child_process";
// Migration uses a direct connection, runtime uses Neon's transaction pool.
const databaseUrl =
  process.env.DATABASE_URL_UNPOOLED ??
  process.env.POSTGRES_URL_NON_POOLING ??
  process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("Production database is not configured");
const result = spawnSync(
  process.execPath,
  ["node_modules/prisma/build/index.js", "migrate", "deploy"],
  {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: databaseUrl, CHECKPOINT_DISABLE: "1" },
  },
);
process.exit(result.status ?? 1);
