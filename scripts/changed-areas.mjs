// Prints which optional pipeline stages the change set requires, as `name=true|false`
// lines for $GITHUB_OUTPUT. Check always runs; docs and the release dry run are skipped
// when nothing they depend on changed. An unknown base compares as "everything changed".
import { execFileSync } from "node:child_process";

const areas = {
  docs: [
    /^(docs|apps|packages)\//,
    /^(README|AGENTS)\.md$/,
    /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/,
    /^scripts\/check-docs\.mjs$/,
    /^\.github\/workflows\/(ci|cd)\.yml$/,
  ],
  release: [
    /^(packages|apps\/efkit|\.changeset)\//,
    /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/,
    /^scripts\/(smoke-publish|check-release-plan)\.mjs$/,
    /^\.github\/workflows\/cd\.yml$/,
  ],
};

const base = process.argv[2];
let changed = null;
if (base && !/^0+$/.test(base)) {
  try {
    changed = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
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
