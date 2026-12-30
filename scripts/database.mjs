// Sets up the relay's Postgres on your own server, reachable only through a private Cloudflare
// Tunnel. Safe to run again: it reuses what exists and keeps the data.
// Usage: node scripts/database.mjs <ssh host> <domain> <Cloudflare account ID>
// The Cloudflare API token is read from CLOUDFLARE_API_TOKEN.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const [host, zone, account] = process.argv.slice(2);
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
if (!host || !zone || !account || !apiToken) {
  throw new Error("Usage: CLOUDFLARE_API_TOKEN=... node scripts/database.mjs <ssh host> <domain> <account ID>");
}
const hostname = `db.${zone}`;
const label = "t3clone-db";

async function cloudflare(method, path, body) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: { authorization: `Bearer ${apiToken}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const result = await response.json();
  if (!result.success) {
    throw new Error(`Cloudflare ${method} ${path}: ${JSON.stringify(result.errors)}`);
  }
  return result.result;
}

function run(command, args, input) {
  const done = spawnSync(command, args, { input, encoding: "utf8" });
  if (done.status !== 0) throw new Error(`${command} ${args[0]} failed: ${done.stderr}`);
  return done.stdout.trim();
}
const ssh = (script, input) => run("ssh", ["-o", "BatchMode=yes", host, script], input);
const secret = (name, value) => run("gh", ["secret", "set", name], value);

ssh("docker compose version");
const [zoneInfo] = await cloudflare("GET", `/zones?name=${zone}`);
if (!zoneInfo) throw new Error(`${zone} is not in this Cloudflare account.`);

// The lock goes on before the door exists: only this service token may use the hostname.
const tokens = await cloudflare("GET", `/accounts/${account}/access/service_tokens?per_page=100`);
let accessToken = tokens.find((token) => token.name === label);
// Cloudflare shows the secret only once. Rotating it cuts off a running relay, so only do that
// when GitHub does not have it.
const stored = run("gh", ["secret", "list", "--json", "name", "--jq", ".[].name"]).split("\n");
if (!accessToken) {
  accessToken = await cloudflare("POST", `/accounts/${account}/access/service_tokens`, { name: label, duration: "forever" });
} else if (!stored.includes("RELAY_DB_ACCESS_SECRET")) {
  accessToken = await cloudflare("POST", `/accounts/${account}/access/service_tokens/${accessToken.id}/rotate`);
}
const apps = await cloudflare("GET", `/accounts/${account}/access/apps?per_page=100`);
if (!apps.some((app) => app.domain === hostname)) {
  await cloudflare("POST", `/accounts/${account}/access/apps`, {
    type: "self_hosted",
    name: label,
    domain: hostname,
    session_duration: "0s",
    policies: [
      {
        name: "Relay only",
        decision: "non_identity",
        precedence: 1,
        include: [{ service_token: { token_id: accessToken.id } }],
      },
    ],
  });
}

const [existing] = await cloudflare("GET", `/accounts/${account}/cfd_tunnel?name=${label}&is_deleted=false`);
const tunnel =
  existing ?? (await cloudflare("POST", `/accounts/${account}/cfd_tunnel`, { name: label, config_src: "cloudflare" }));
await cloudflare("PUT", `/accounts/${account}/cfd_tunnel/${tunnel.id}/configurations`, {
  config: { ingress: [{ hostname, service: "tcp://postgres:5432" }, { service: "http_status:404" }] },
});
const record = { type: "CNAME", name: hostname, content: `${tunnel.id}.cfargotunnel.com`, proxied: true };
const [dns] = await cloudflare("GET", `/zones/${zoneInfo.id}/dns_records?name=${hostname}`);
if (dns && dns.content !== record.content) {
  throw new Error(`${hostname} already points to ${dns.content}. Remove that record first if it is unused.`);
}
if (!dns) await cloudflare("POST", `/zones/${zoneInfo.id}/dns_records`, record);
const tunnelToken = await cloudflare("GET", `/accounts/${account}/cfd_tunnel/${tunnel.id}/token`);

// Postgres keeps the password it was created with, so an existing one is reused.
const known = ssh("mkdir -p t3clone-db/backups && chmod 700 t3clone-db && (sed -n 's/^POSTGRES_PASSWORD=//p' t3clone-db/.env 2>/dev/null || true)");
const password = known || randomBytes(24).toString("hex");
ssh("cat > t3clone-db/compose.yml", readFileSync(new URL("../database/compose.yml", import.meta.url), "utf8"));
ssh("umask 077 && cat > t3clone-db/.env", `POSTGRES_PASSWORD=${password}\nTUNNEL_TOKEN=${tunnelToken}\n`);
ssh("cd t3clone-db && docker compose up -d --wait --quiet-pull");

secret("RELAY_DB_PASSWORD", password);
secret("RELAY_DB_ACCESS_ID", accessToken.client_id);
if (accessToken.client_secret) secret("RELAY_DB_ACCESS_SECRET", accessToken.client_secret);
console.log(`Postgres runs on ${host} in ~/t3clone-db, with daily backups next to it.`);
