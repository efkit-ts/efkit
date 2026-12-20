// Prints which optional pipeline stages the change set requires, as `name=true|false`
// lines for $GITHUB_OUTPUT. An unknown base compares as "everything changed".
import { execFileSync } from "node:child_process";

const areas = {
  docs: [
    /^apps\/docs\//,
    /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/,
    /^scripts\/(assemble-docs|docs-assembly|docs-version-menu|github-releases|next-slug)\.mjs$/,
    /^\.github\/docs-archive\.json$/,
    /^\.github\/workflows\/(ci|docs)\.yml$/,
  ],
};

const base = process.argv[2];
let changed = null;
if (base && !/^0+$/.test(base)) {
  try {
    changed = execFileSync(
      "git", // NOSONAR: developer toolchain, PATH is trusted
      ["diff", "--name-only", `${base}...HEAD`],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    )
      .split("\n")
      .filter(Boolean);
  } catch {
    changed = null;
  }
}

for (const [name, patterns] of Object.entries(areas)) {
  const needed = changed === null || changed.some((file) => patterns.some((p) => p.test(file)));
  console.log(`${name}=${needed}`);
}
