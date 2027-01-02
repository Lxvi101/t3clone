// Turns a clean checkout of a T3 Code release into this app: applies the edits below,
// renames everything (rename.mjs) and copies overlay/ over it. Usage: node scripts/apply.mjs <t3code checkout>
//
// Every edit must match an exact number of times. If upstream rewrites one of these
// lines, this fails before anything is built or deployed.
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renameCheckout } from "./rename.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(join(root, "config.json"), "utf8"));

const { name, command, port, appId, machineLimit, workerRegion } = config;

/** Public settings of this deployment. Placeholders keep test builds possible without them. */
export function deployment(env = process.env) {
  const zone = env.T3CLONE_ZONE || "example.com";
  const key = env.FLEET_CLERK_PUBLISHABLE_KEY || `pk_test_${btoa("clerk.example.com$")}`;
  return {
    webHost: `app.${zone}`,
    clerkHost: atob(key.replace(/^pk_(test|live)_/, "")).replace(/\$$/, ""),
    teamId: env.T3CLONE_APPLE_TEAM_ID || "0000000000",
    repository: env.GITHUB_REPOSITORY || "example/example",
  };
}

const { webHost, clerkHost, teamId, repository } = deployment();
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
  ["apps/mobile/app.config.ts", /"clerk\.t3\.codes"/g, q(clerkHost), 3],
  ["apps/mobile/app.config.ts", /appleTeamId: "[A-Z0-9]{10}"/g, `appleTeamId: ${q(teamId)}`, 1],
  ["apps/mobile/app.config.ts", /\n    supportsTablet: true,/g, '\n    supportsTablet: true,\n    buildNumber: process.env.T3CLONE_BUILD_NUMBER ?? "1",', 1],
  ["apps/mobile/app.config.ts", /enabled: repoEnv\.T3CODE_MOBILE_UPDATES_ENABLED !== "0"/g, "enabled: false", 1],

  // Desktop app. Its own profile folder, so it never shares a browser profile with T3 Code.
  // Names the Windows install folder and the update cache. Upstream's would overwrite T3 Code.
  ["scripts/build-desktop-artifact.ts", /name: "t3code",(\n\s*version: appVersion,)/g, `name: ${q(command)},$1`, 1],
  ["scripts/build-desktop-artifact.ts", /author: "T3 Tools"/g, `author: ${q(name)}`, 1],
  // Passkeys need a provisioning profile. Without one, sign the app normally.
  ["scripts/build-desktop-artifact.ts", /(const configuredMacPasskeySigning =\n\s*options\.platform === "mac" && options\.signed)\n/g, "$1 && process.env.T3CODE_MACOS_PROVISIONING_PROFILE\n", 1],
  // Upstream asks for the microphone, camera and control of other apps only together with passkeys.
  ["scripts/build-desktop-artifact.ts", /(provisioningProfile: macPasskeySigning\.provisioningProfilePath,\n\s*\}\n\s*: )\{\}\)/g, '$1{ entitlements: path.join(repoRoot, "scripts/fleet.entitlements.plist") })', 1],
  ["apps/desktop/src/app/DesktopUserData.ts", /current: "t3code-v2"/g, `current: ${q(command)}`, 1],
  ["apps/desktop/src/app/DesktopLegacyLocalStorage.ts", /"t3code"\]/g, "]", 1],
  ["apps/desktop/package.json", /"productName": "[^"]+"/g, `"productName": ${q(name)}`, 1],

  // Web app.
  ["apps/web/public/.well-known/apple-app-site-association.json", /"appIDs": \[[^\]]*\]/g, `"appIDs": [${q(`${teamId}.${appId}`)}]`, 1],
  ["apps/web/src/components/sidebar/SidebarChrome.tsx", /\{"Code"\}/g, `{${q(name)}}`, 1],
  ["apps/web/src/components/ui/standalone-page.tsx", />Code<\/span>/g, `>${name}</span>`, 1],
  ["apps/web/src/components/T3Wordmark.tsx", /viewBox="15\.5309 37 94\.3941 56\.96"/g, 'viewBox="34.248 37 56.96 56.96"', 1],
  ["apps/mobile/src/components/T3Wordmark.tsx", /viewBox="15\.5309 37 94\.3941 56\.96"/g, 'viewBox="34.248 37 56.96 56.96"', 1],
  ["apps/mobile/src/components/T3Wordmark.tsx", /94\.3941 \/ 56\.96/g, "1", 1],
  ["apps/mobile/src/components/CompactBrandTitle.tsx", /WORDMARK_SUFFIX = "Code"/g, `WORDMARK_SUFFIX = ${q(name)}`, 1],

  // The loading screen. Upstream shows the iPhone's home screen picture, which has square corners.
  ["apps/web/index.html", /(id="boot-shell-logo" src=")\/apple-touch-icon\.png"/g, '$1/icon-192x192.png"', 1],

  // Linking a machine asks before it installs the relay client. The sign-in token from before
  // that question can run out while it waits for an answer, so get a new one afterwards.
  ["packages/client-runtime/src/cloudLink.ts", /(    readonly clerkToken: string;\n)(    readonly mode\?: CloudLinkMode;\n)/g, "$1    readonly readClerkToken?: () => Promise<string | null>;\n$2", 1],
  ["packages/client-runtime/src/cloudLink.ts", /(    yield\* host\.prepareTunnel\(input\.target\.environmentId\);\n  \}\n)/g, `$1  const readClerkToken = input.readClerkToken;
  const freshToken = readClerkToken
    ? yield* Effect.tryPromise(() => readClerkToken()).pipe(Effect.orElseSucceed(() => null))
    : null;
  const clerkToken = freshToken ?? input.clerkToken;
`, 1],
  ["packages/client-runtime/src/cloudLink.ts", /clerkToken: input\.clerkToken,(\n      payload: \{\n        (?:notificationsEnabled|proof))/g, "clerkToken,$1", 2],
  ["packages/client-runtime/src/cloudLink.ts", /(        clerkToken: token\.value,\n)(        mode: )/g, "$1        readClerkToken: client.readClerkToken,\n$2", 1],

  // Agents may show a tool under its server's title, which the rename changes.
  ["packages/shared/src/t3McpToolPresentation.ts", /\)\?t3\[-_ \]\?code\(\?:__/g, `)?(?:t3[-_ ]?code|${command})(?:__`, 1],

  // Links. Upstream's t3code:// would open whichever app the system picks.
  ["apps/desktop/src/electron/ElectronProtocol.ts", /_SCHEME = "t3code(-dev)?"/g, `_SCHEME = "${command}$1"`, 2],
  ["scripts/build-desktop-artifact.ts", /schemes: \["t3code", "t3code-dev"\]/g, `schemes: ["${command}", "${command}-dev"]`, 2],
  ["apps/mobile/app.config.ts", /scheme: "t3code"/g, `scheme: ${q(command)}`, 1],
  ["apps/mobile/src/features/agent-awareness/androidNotifications.ts", /\?\? "t3code"/g, `?? ${q(command)}`, 1],
  ["packages/shared/src/codexAuthHandoff.ts", /"t3code-dev" : "t3code"\}/g, `"${command}-dev" : "${command}"}`, 1],
  ["packages/shared/src/promptLinks.ts", /scheme = "t3code"/g, `scheme = ${q(command)}`, 1],

  // The command, its background service and where both update from.
  ["apps/server/src/cloud/bootService.ts", /BOOT_SERVICE_NAME = "t3code"/g, `BOOT_SERVICE_NAME = ${q(command)}`, 1],
  ["packages/shared/src/cliRelease.ts", /CLI_RELEASE_REPOSITORY = "pingdotgg\/t3code"/g, `CLI_RELEASE_REPOSITORY = ${q(repository)}`, 1],
  ["apps/web/src/components/desktopUpdate.logic.ts", /DEFAULT_DESKTOP_RELEASE_REPOSITORY = "pingdotgg\/t3code"/g, `DEFAULT_DESKTOP_RELEASE_REPOSITORY = ${q(repository)}`, 1],
  ["scripts/install.sh", /repo="pingdotgg\/t3code"/g, `repo="${repository}"`, 1],
  ["scripts/install.sh", /(printf '\\n%s' "\$bold" >&2\n)(?:  printf .*\n)+?(  printf '%s\\n' "\$reset" >&2\n)/g, `$1  printf '  ${name}\\n' >&2\n$2`, 1],
  // Its own port, so whichever app starts first does not push the other off its usual one.
  ["apps/server/src/config.ts", /DEFAULT_PORT = 3773;/g, `DEFAULT_PORT = ${port};`, 1],
  ["apps/desktop/src/app/DesktopApp.ts", /DEFAULT_DESKTOP_BACKEND_PORT = 3773;/g, `DEFAULT_DESKTOP_BACKEND_PORT = ${port};`, 1],
  ["packages/ssh/src/tunnel.ts", /DEFAULT_REMOTE_PORT = 3773;/g, `DEFAULT_REMOTE_PORT = ${port};`, 1],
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
  const renamed = renameCheckout(target, { name, command, appId, webHost, repository });
  cpSync(join(root, "overlay"), resolve(target), { recursive: true });
  console.log(`Applied ${edits.length} edits and renamed ${renamed} files in ${resolve(target)}`);
}
