// Turns a clean checkout of a T3 Code release into t3clone: copies overlay/ over it,
// then applies the edits below. Usage: node scripts/apply.mjs <t3code checkout>
//
// Every edit must match an exact number of times. If upstream rewrites one of these
// lines, this fails before anything is built or deployed.
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(join(root, "config.json"), "utf8"));

const { name, appId, machineLimit, workerRegion } = config;

/** Public settings of this deployment. Placeholders keep test builds possible without them. */
export function deployment(env = process.env) {
  const zone = env.T3CLONE_ZONE || "example.com";
  const key = env.T3CODE_CLERK_PUBLISHABLE_KEY || `pk_test_${btoa("clerk.example.com$")}`;
  return {
    webHost: `app.${zone}`,
    clerkHost: atob(key.replace(/^pk_(test|live)_/, "")).replace(/\$$/, ""),
    teamId: env.T3CLONE_APPLE_TEAM_ID || "0000000000",
  };
}

const { webHost, clerkHost, teamId } = deployment();
const q = JSON.stringify;

/** [file, pattern, replacement, expected matches] */
const edits = [
  // Relay: your own Postgres instead of PlanetScale, no Axiom, no AWS key for state, no email.
  ["infra/relay/src/worker.ts", /RelayDb\.PlanetscaleDatabase/g, "SelfHosted.PlanetscaleDatabase", 1],
  ["infra/relay/src/worker.ts", /RelayDb\.RelayHyperdrive/g, "SelfHosted.RelayHyperdrive", 1],
  ["infra/relay/alchemy.run.ts", /RelayDb\.PlanetscaleDatabase/g, "SelfHosted.PlanetscaleDatabase", 1],
  ["infra/relay/alchemy.run.ts", /RelayDb\.RelayHyperdrive/g, "SelfHosted.RelayHyperdrive", 1],
  ["infra/relay/alchemy.run.ts", /import \* as RelayDb from "\.\/src\/db\.ts";\n/g, "", 1],
  ["infra/relay/alchemy.run.ts", /import \* as Planetscale from "@alchemy\.run\/planetscale";\n/g, "", 1],
  ["infra/relay/alchemy.run.ts", / *Planetscale\.providers\(\),\n/g, "", 1],
  // The only email is signed T3 Tools and tells people their account was deleted. It also needs a paid Cloudflare plan.
  ["infra/relay/src/worker.ts", /\n    if \(stage === MANAGED_ENDPOINT_ZONE_OWNER_STAGE\) \{\n      yield\* Cloudflare\.Email\.SendingSubdomain\([\s\S]*?\n    \}\n    const accountEmail = yield\* Cloudflare\.Email\.Send\([\s\S]*?\n    \);\n/g, "\n", 1],
  ["infra/relay/src/worker.ts", /send: \(message\) =>\s*accountEmail\s*\.send\(message\)\s*\.pipe\(Effect\.provideService\(Alchemy\.RuntimeContext, alchemyRuntimeContext\)\),/g, "send: () => Effect.void,", 1],
  ["infra/relay/src/worker.ts", / *Layer\.provideMerge\(Cloudflare\.Email\.SendBinding\),\n/g, "", 1],
  ["infra/relay/src/worker.ts", /placement: \{ region: "[^"]+" \}/g, `placement: { region: ${q(workerRegion)} }`, 1],
  ["infra/relay/src/worker.ts", /import \{ RelayObservability \} from "\.\/observability\.ts";/g, 'import * as SelfHosted from "./selfHosted.ts";\nimport { RelayObservability } from "./selfHosted.ts";', 1],
  ["infra/relay/src/worker.ts", /import \* as Axiom from "@alchemy\.run\/axiom";\n/g, "", 1],
  ["infra/relay/src/worker.ts", /\n *Layer\.provideMerge\(\n *Layer\.unwrap\(\n *Effect\.map\(RelayObservability, [\s\S]*?Axiom\.Telemetry\(\{[\s\S]*?\}\),\n *\),\n *\),\n *\),/g, "", 1],
  ["infra/relay/alchemy.run.ts", /import \* as Axiom from "@alchemy\.run\/axiom";\n/g, "", 1],
  ["infra/relay/alchemy.run.ts", / *Axiom\.providers\(\),\n/g, "", 1],
  ["infra/relay/alchemy.run.ts", /import \{ AnnotateDeploy \} from "\.\/src\/deployAnnotation\.ts";\n/g, "", 1],
  ["infra/relay/alchemy.run.ts", / *yield\* AnnotateDeploy\(\{[\s\S]*?\}\);\n/g, "", 1],
  ["infra/relay/alchemy.run.ts", /import \{ MobileSourceMapsUploadCredentials, RelayObservability \} from "\.\/src\/observability\.ts";/g, 'import { MobileSourceMapsUploadCredentials } from "./src/observability.ts";\nimport * as SelfHosted from "./src/selfHosted.ts";\nimport { RelayObservability } from "./src/selfHosted.ts";', 1],
  ["infra/relay/alchemy.run.ts", /import \* as AWS from "@alchemy\.run\/aws";\n/g, "", 1],
  // Its "disable" option still needs an AWS account, so the layer goes completely.
  ["infra/relay/alchemy.run.ts", /state: Cloudflare\.state\(\)\.pipe\(\s*Layer\.provide\(AWS\.stateEncryption\([^)]*\)\),\s*\),/g, "state: Cloudflare.state(),", 1],

  // Machines per account. The clients show the same constant.
  ["packages/contracts/src/relay.ts", /DEFAULT_MANAGED_TUNNEL_LIMIT = \d+;/g, `DEFAULT_MANAGED_TUNNEL_LIMIT = ${machineLimit};`, 1],

  // iPhone and iPad app. TestFlight updates it, so upstream's update server stays off.
  ["apps/mobile/app.config.ts", /appName: "T3 Code",/g, `appName: ${q(name)},`, 1],
  ["apps/mobile/app.config.ts", /"com\.t3tools\.t3code"/g, q(appId), 2],
  ["apps/mobile/app.config.ts", /"clerk\.t3\.codes"/g, q(clerkHost), 3],
  ["apps/mobile/app.config.ts", /HOSTED_APP_HOST = "app\.t3\.codes"/g, `HOSTED_APP_HOST = ${q(webHost)}`, 1],
  ["apps/mobile/app.config.ts", /appleTeamId: "[A-Z0-9]{10}"/g, `appleTeamId: ${q(teamId)}`, 1],
  ["apps/mobile/app.config.ts", /\n    supportsTablet: true,/g, '\n    supportsTablet: true,\n    buildNumber: process.env.T3CLONE_BUILD_NUMBER ?? "1",', 1],
  ["apps/mobile/app.config.ts", /enabled: repoEnv\.T3CODE_MOBILE_UPDATES_ENABLED !== "0"/g, "enabled: false", 1],

  // Desktop app. Its own profile folder, so it never shares a browser profile with T3 Code.
  ["scripts/build-desktop-artifact.ts", /DESKTOP_APP_ID = "com\.t3tools\.t3code"/g, `DESKTOP_APP_ID = ${q(appId)}`, 1],
  // Names the Windows install folder and the update cache. Upstream's would overwrite T3 Code.
  ["scripts/build-desktop-artifact.ts", /name: "t3code",(\n\s*version: appVersion,)/g, `name: ${q(name)},$1`, 1],
  ["scripts/build-desktop-artifact.ts", /author: "T3 Tools"/g, `author: ${q(name)}`, 1],
  // Passkeys need a provisioning profile. Without one, sign the app normally.
  ["scripts/build-desktop-artifact.ts", /(const configuredMacPasskeySigning =\n\s*options\.platform === "mac" && options\.signed)\n/g, "$1 && process.env.T3CODE_MACOS_PROVISIONING_PROFILE\n", 1],
  ["apps/desktop/src/app/DesktopEnvironment.ts", /: "com\.t3tools\.t3code",/g, `: ${q(appId)},`, 1],
  ["apps/desktop/src/app/DesktopEnvironment.ts", /APP_BASE_NAME = "T3 Code"/g, `APP_BASE_NAME = ${q(name)}`, 1],
  ["apps/desktop/src/app/DesktopUserData.ts", /current: "t3code-v2"/g, `current: ${q(name)}`, 1],
  ["apps/desktop/package.json", /"productName": "[^"]+"/g, `"productName": ${q(name)}`, 1],

  // Web app.
  ["apps/web/src/branding.ts", /\?\? "T3 Code"/g, `?? ${q(name)}`, 1],
  ["apps/web/index.html", /<title>T3 Code<\/title>/g, `<title>${name}</title>`, 1],
  ["apps/web/public/manifest.webmanifest", /"(name|short_name)": "T3 Code"/g, `"$1": ${q(name)}`, 2],
  ["apps/web/public/.well-known/apple-app-site-association.json", /"appIDs": \[[^\]]*\]/g, `"appIDs": [${q(`${teamId}.${appId}`)}]`, 1],
  ["packages/shared/src/connectAuth.ts", /DEFAULT_HOSTED_APP_URL = "https:\/\/app\.t3\.codes"/g, `DEFAULT_HOSTED_APP_URL = "https://${webHost}"`, 1],
];

/** Returns the edited text of every file, or throws listing every edit that no longer fits. */
export function editFiles(read, list = edits) {
  const failures = [];
  const files = new Map();
  for (const [file, pattern, replacement, expected] of list) {
    const text = files.get(file) ?? read(file);
    if (text === undefined) {
      failures.push(`${file}: file is gone`);
      continue;
    }
    const found = [...text.matchAll(pattern)].length;
    if (found !== expected) failures.push(`${file}: ${pattern} matched ${found}, expected ${expected}`);
    files.set(file, text.replace(pattern, replacement));
  }
  if (failures.length > 0) {
    throw new Error(`Upstream changed code this fork edits:\n- ${[...new Set(failures)].join("\n- ")}`);
  }

  // Upstream's database is a large PlanetScale cluster. Without its provider, nothing can create one.
  if (/@alchemy\.run\/planetscale|RelayDb\./.test(files.get("infra/relay/alchemy.run.ts") ?? "RelayDb.")) {
    throw new Error("Refusing a relay stack that can create a PlanetScale database.");
  }
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) throw new Error("Usage: node scripts/apply.mjs <t3code checkout>");
  const files = editFiles((file) => {
    const path = join(target, file);
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
  });
  for (const [file, text] of files) writeFileSync(join(target, file), text);
  cpSync(join(root, "overlay"), resolve(target), { recursive: true });
  console.log(`Applied ${edits.length} edits to ${resolve(target)}`);
}
