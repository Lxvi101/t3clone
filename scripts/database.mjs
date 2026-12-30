// Connects the relay's Postgres, which Dokploy runs from database/compose.yml, to Cloudflare
// through a tunnel without a public address: only Hyperdrive in this account can reach it.
// Safe to run again: it reuses what exists.
// Usage: node scripts/database.mjs <ssh host> <Cloudflare account ID>
// The Cloudflare API token is read from CLOUDFLARE_API_TOKEN.
import { spawnSync } from "node:child_process";

const [host, account] = process.argv.slice(2);
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
if (!host || !account || !apiToken) {
  throw new Error("Usage: CLOUDFLARE_API_TOKEN=... node scripts/database.mjs <ssh host> <account ID>");
}

async function cloudflare(method, path, body) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}${path}`, {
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
const container = (service) => {
  const id = ssh(`docker ps -q -f label=com.docker.compose.service=${service} -f name=t3clone`);
  if (!/^[0-9a-f]+$/.test(id)) throw new Error(`Expected one running ${service} container on ${host}. Deploy database/compose.yml in Dokploy first.`);
  return id;
};
const password = ssh(`docker exec ${container("postgres")} cat /password/value`);

const [existing] = await cloudflare("GET", "/cfd_tunnel?name=t3clone-db&is_deleted=false");
const tunnel =
  existing ?? (await cloudflare("POST", "/cfd_tunnel", { name: "t3clone-db", config_src: "cloudflare" }));
const tunnelToken = await cloudflare("GET", `/cfd_tunnel/${tunnel.id}/token`);
ssh(`docker exec -i ${container("backup")} bash -c 'cat > /tunnel/token && chmod 644 /tunnel/token'`, tunnelToken);

const services = await cloudflare("GET", "/connectivity/directory/services?per_page=100");
const service =
  services.find((entry) => entry.name === "t3clone-db") ??
  (await cloudflare("POST", "/connectivity/directory/services", {
    name: "t3clone-db",
    type: "tcp",
    tcp_port: 5432,
    app_protocol: "postgresql",
    host: { hostname: "postgres", resolver_network: { tunnel_id: tunnel.id } },
    // Postgres has a stock certificate. The tunnel around the connection protects it.
    tls_settings: { cert_verification_mode: "disabled" },
  }));

run("gh", ["secret", "set", "RELAY_DB_PASSWORD"], password);
run("gh", ["variable", "set", "RELAY_DB_SERVICE_ID", "--body", service.service_id]);

// Cloudflare logs in to the database when this is saved, so it needs a running tunnel. Releases
// use it to migrate. The relay has its own, which its deployment creates.
for (let tries = 0; ; tries += 1) {
  const { status } = await cloudflare("GET", `/cfd_tunnel/${tunnel.id}`);
  if (status === "healthy") break;
  if (tries === 30) {
    throw new Error(`The tunnel is ${status}. Is COMPOSE_PROFILES=tunnel set on the database in Dokploy, and deployed?`);
  }
  await new Promise((done) => setTimeout(done, 3000));
}
const configs = await cloudflare("GET", "/hyperdrive/configs");
const saved = configs.find((entry) => entry.name === "t3clone-migrate");
const hyperdrive = await cloudflare(saved ? "PUT" : "POST", `/hyperdrive/configs${saved ? `/${saved.id}` : ""}`, {
  name: "t3clone-migrate",
  origin: { scheme: "postgres", service_id: service.service_id, database: "relay", user: "relay", password },
  caching: { disabled: true },
  origin_connection_limit: 5,
});
run("gh", ["variable", "set", "RELAY_DB_HYPERDRIVE_ID", "--body", hyperdrive.id]);
console.log("Done. Cloudflare can reach the database.");
