// Renames T3 Code throughout a checkout, so this app shares nothing with an official T3 Code
// on the same machine: not its command, service, data folder, settings, links or port.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Only what is built. Package names stay, since the lockfile refers to them. */
const included = /^(apps|packages|scripts|infra|native|skills|vite\.config\.ts$)/;
const excluded =
  /^(apps\/(docs|marketing|mobile-nitro)|scripts\/scenarios)\/|(^|\/)(package\.json|CHANGELOG\.md)$|\.(png|ico|icns|jpe?g|webp|gif|woff2?|ttf|otf|mp[34]|wav|wasm|zip|t?gz|snap)$/;

/** Two stacked tiles, as in the app icon, drawn where upstream's logo sits: the middle of its 94.4 x 57 box. */
const logo = (() => {
  const scale = 56.96 / 72.5;
  const round = (value) => +value.toFixed(3);
  const at = (value, origin) => round(origin + (value - 25.5) * scale);
  const tile = (from, to, radius, hole = false) => {
    const [left, right, top, bottom] = [at(from, 34.248), at(to, 34.248), at(from, 37), at(to, 37)];
    const r = round(radius * scale);
    const arc = (dx, dy) => `a${r} ${r} 0 0 ${hole ? 0 : 1} ${dx} ${dy}`;
    return hole
      ? `M${round(left + r)} ${top}${arc(-r, r)}V${round(bottom - r)}${arc(r, r)}H${round(right - r)}${arc(r, -r)}V${round(top + r)}${arc(-r, -r)}Z`
      : `M${round(left + r)} ${top}H${round(right - r)}${arc(r, r)}V${round(bottom - r)}${arc(-r, r)}H${round(left + r)}${arc(-r, -r)}V${round(top + r)}${arc(r, -r)}Z`;
  };
  return tile(25.5, 84.5, 17.5) + tile(34.5, 75.5, 8.5, true) + tile(48, 98, 13);
})();

/** The code behind the command itself. Elsewhere, a bare `t3` is often something else, such as a branch prefix. */
const commandCode =
  /^(apps\/server\/(vite\.config|scripts\/cli)\.ts|apps\/server\/src\/(cli|cloud|process|testUtils)\/|apps\/server\/src\/(bin|binCli|binMain|serviceLauncher|serverOwnership|server|config)[\w.]*\.ts|apps\/desktop\/src\/(app|wsl|backend|updates)\/|packages\/ssh\/src\/|scripts\/(install\.(sh|ps1|test\.ts)|(build|smoke)-cli-archive[\w.]*\.ts|smoke-desktop-app\.ts))/;

export function renameRules({ name, command, appId, webHost, repository }) {
  const everywhere = [
    // First of all: on npm, this command's name belongs to someone else's package, so never suggest npx.
    [/npx t3@latest/g, `curl -fsSL https://${webHost}/install.sh | sh`],
    [/sudo npx t3(?= )/g, `sudo $(command -v ${command})`],
    [/\b(?:npx|bunx) t3(?:@\$\{[^}]*\})?(?![\w@-])/g, command],
    // Text. The GitHub app keeps its name, because it is upstream's.
    [/T3 Code(?! for GitHub)/g, name],
    [/T3 Connect/g, `${name} Connect`],
    [/T3-Code-/g, `${name}-`],
    [/M33\.4509 93V47\.56[^"]*Z(?=")/g, logo],
    // Settings and data.
    [/T3CODE_/g, `${command.toUpperCase()}_`],
    [/(?<![\w.])\.t3(?![\w-]|\\?\.\w)/g, `.${command}`],
    [/, "t3code", /g, `, ${JSON.stringify(command)}, `],
    // Links such as t3code://pair, and the patterns that read them.
    [/(?<![\w./-])t3code((?:-dev|-preview)?:(?=["'\/\\?$]))/g, `${command}$1`],
    [/\^t3code\(/g, `^${command}(`],
    // Identifiers the operating system sees.
    [/com\.t3tools\.t3code/g, appId],
    [/\bt3code\.service/g, `${command}.service`],
    [/\bapp-t3code/g, `app-${command}`],
    // The port for sharing over Tailscale, which only one app can have.
    [/(TAILSCALE_SERVE_PORT = |tailscaleServePort: |\(\) => )443\b/g, "$18443"],
    // Addresses.
    [/\bapp\.t3\.codes/g, webHost],
    [/https:\/\/t3\.codes\/install\./g, `https://${webHost}/install.`],
    [/https:\/\/t3\.codes\/download/g, `https://github.com/${repository}/releases/latest`],
    [/github\.com\/pingdotgg\/t3code\/releases/g, `github.com/${repository}/releases`],
  ];
  // Not in C, where macros and types have names like these.
  const inText = [
    [/\bT3(?= [a-z]|'s |"| Account)/g, name],
    // The command. Before an operator, it is a variable instead.
    [/(?<![\w/.@$-])t3(?= (?:[\w$"'`[<(]|--?\w))|(?<=\\n)t3(?= )/g, command],
  ];
  const inCommandCode = [
    [/\bbin\.t3\b/g, `bin.${command}`],
    [/(?<![\w@.$-]|well-known\/|refs\/|node_modules\/|npmjs\.org\/|")t3(?![\w@-]|\.(?!cmd|exe)\w)/g, command],
    [/"t3(?="|\.cmd"|\.exe"| |\/runtime)/g, `"${command}`],
    [/(?<=%s)t3(?=%s| up%s)/g, command],
    [/(?<!npm install -g |npx )\bt3@(?=\$\{(?!spec))/g, `${command}@`],
    [/\bt3code-(?=\$\{name\}|"|\(|task)/g, `${command}-`],
  ];
  return { everywhere, inText, inCommandCode };
}

export function renameText(file, text, rules) {
  const list = [
    ...rules.everywhere,
    ...(/\.(c|cc|cpp|h|m|mm|rs)$/.test(file) ? [] : rules.inText),
    ...(commandCode.test(file) ? rules.inCommandCode : []),
  ];
  return list.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);
}

/** How upstream's translation library turns an English text into its key. */
function translationKey(source, dataFormat) {
  const stable = (value) => {
    if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
    if (!value || typeof value !== "object") return JSON.stringify(value);
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
  };
  return createHash("sha256").update(stable({ dataFormat, source })).digest("hex").slice(0, 16);
}

/** Old key to new key. A text whose key cannot be worked out shows in English. */
function movedKeys(english, rename) {
  const moved = new Map();
  for (const [key, source] of Object.entries(english)) {
    const renamed = JSON.parse(rename(JSON.stringify(source)));
    const format = ["MESSAGE_TREE", "JSX"].find((candidate) => translationKey(source, candidate) === key);
    if (format) moved.set(key, translationKey(renamed, format));
  }
  return moved;
}

export function renameCheckout(target, names) {
  const rules = renameRules(names);
  const tracked = execFileSync("git", ["-C", target, "ls-files"], { encoding: "utf8", maxBuffer: 1 << 28 });
  const files = tracked.split("\n").filter((file) => included.test(file) && !excluded.test(file));
  const moved = new Map();
  let changed = 0;
  for (const file of files) {
    const path = join(target, file);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    if (text.includes("\0")) continue;
    const rename = (value) => renameText(file, value, rules);
    const catalog = /^(.*\/translations\/)[\w-]+\.json$/.exec(file)?.[1];
    let result;
    if (catalog) {
      if (!moved.has(catalog)) {
        const english = JSON.parse(execFileSync("git", ["-C", target, "show", `HEAD:${catalog}en.json`], { encoding: "utf8", maxBuffer: 1 << 28 }));
        moved.set(catalog, movedKeys(english, rename));
      }
      const entries = Object.entries(JSON.parse(rename(text)));
      result = `${JSON.stringify(Object.fromEntries(entries.map(([key, value]) => [moved.get(catalog).get(key) ?? key, value])), null, 2)}\n`;
    } else {
      result = rename(text);
    }
    if (result === text) continue;
    writeFileSync(path, result);
    changed += 1;
  }
  return changed;
}
