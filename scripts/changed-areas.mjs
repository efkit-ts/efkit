// Prints which optional pipeline stages the change set requires, as `name=true|false`
// lines for $GITHUB_OUTPUT. Check always runs; the docs checks and the release check are
// skipped when nothing they depend on changed. An unknown base compares as "everything
// changed".
import { execFileSync } from "node:child_process";

const areas = {
  docs: [
    /^(docs|apps|packages)\//,
    /^(README|AGENTS)\.md$/,
    /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/,
    /^scripts\/check-docs\.mjs$/,
    /^\.github\/workflows\/ci\.yml$/,
  ],
  release: [
    /^(packages|apps\/efkit|\.changeset)\//,
    /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/,
    /^scripts\/(smoke-publish|check-release-plan|release-channel)\.mjs$/,
    /^\.github\/workflows\/(ci|release-build)\.yml$/,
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
