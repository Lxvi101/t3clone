// Applies migrations/postgres to DATABASE_URL. PlanetScale's provider does this upstream.
// Each migration and its record commit together, so a failed one leaves nothing behind.
import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";

const directory = new URL("../migrations/postgres/", import.meta.url);
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  // The certificate is a placeholder: the Cloudflare Tunnel around this connection protects it.
  ssl: { rejectUnauthorized: false },
});
await client.connect();
try {
  await client.query(
    "create table if not exists relay_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const { rows } = await client.query("select name from relay_migrations");
  const applied = new Set(rows.map((row) => row.name));
  const pending = readdirSync(directory)
    .toSorted()
    .filter((name) => !applied.has(name));
  for (const name of pending) {
    await client.query("begin");
    try {
      // Fails rather than running twice if another release is migrating right now.
      await client.query("lock table relay_migrations in exclusive mode nowait");
      await client.query(readFileSync(new URL(`${name}/migration.sql`, directory), "utf8"));
      await client.query("insert into relay_migrations (name) values ($1)", [name]);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw new Error(`Migration ${name} failed: ${error.message}`, { cause: error });
    }
    console.log(`Applied ${name}`);
  }
  console.log(`${pending.length} applied, ${applied.size} already there.`);
} finally {
  await client.end();
}
