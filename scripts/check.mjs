// Tests the edits in apply.mjs against upstream versions without writing any files.
// Usage: node scripts/check.mjs <t3code clone> <tag or commit>...
import { spawnSync } from "node:child_process";
import { editFiles } from "./apply.mjs";

const [repo, ...refs] = process.argv.slice(2);
let failed = false;
for (const ref of refs) {
  try {
    const files = editFiles((file) => {
      const shown = spawnSync("git", ["-C", repo, "show", `${ref}:${file}`], { encoding: "utf8" });
      return shown.status === 0 ? shown.stdout : undefined;
    });
    console.log(`${ref}: ok (${files.size} files)`);
  } catch (error) {
    failed = true;
    console.log(`${ref}: ${error.message}`);
  }
}
process.exit(failed ? 1 : 0);
