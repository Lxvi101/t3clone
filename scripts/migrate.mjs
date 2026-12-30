// Migrates the live database from anywhere, through its Hyperdrive connection.
// Usage: node scripts/migrate.mjs <folder with wrangler installed> <Hyperdrive ID> <t3code clone>
// Wrangler reads CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [tools, id, source] = process.argv.slice(2);
if (!tools || !id || !source) throw new Error("Usage: node scripts/migrate.mjs <tools> <Hyperdrive ID> <t3code clone>");
const { getPlatformProxy } = createRequire(resolve(tools, "package.json"))("wrangler");

const configPath = join(mkdtempSync(join(tmpdir(), "t3clone-")), "wrangler.json");
writeFileSync(
  configPath,
  JSON.stringify({
    name: "t3clone-migrate",
    compatibility_date: "2026-05-22",
    hyperdrive: [{ binding: "DATABASE", id, remote: true }],
  }),
);
const { env, dispose } = await getPlatformProxy({ configPath });
try {
  process.env.DATABASE_URL = env.DATABASE.connectionString;
  await import(pathToFileURL(resolve(source, "infra/relay/scripts/migrate.mjs")));
} finally {
  await dispose();
}
