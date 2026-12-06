// Fails unless every entry in a Changesets publish plan is public, shares one version and
// carries the expected npm dist-tag (`alpha`, `rc` or `latest`). A prerelease must carry
// its own channel name in the version, and `latest` must be a plain version: publishing a
// prerelease as `latest` would override the stable release.
import { readFile } from "node:fs/promises";

const [planFile, expectedTag, releaseTag] = process.argv.slice(2);
if (!planFile || !expectedTag) {
  console.error(
    "usage: node scripts/check-release-plan.mjs <publish-plan.json> <tag> [release-tag]",
  );
  process.exit(2);
}

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

const plan = JSON.parse(await readFile(planFile, "utf8"));
const entries = plan.plan.flat().filter((entry) => entry.kind === "publish");
const problems = [];

if (entries.length === 0) {
  problems.push("the publish plan has no publish entries");
}

const versions = new Set(entries.map((entry) => entry.version));
if (releaseTag && (versions.size !== 1 || !versions.has(releaseTag.replace(/^v/, "")))) {
  problems.push(
    `the git tag ${releaseTag} does not match the planned version ${[...versions].join(", ")}`,
  );
}
if (versions.size > 1) {
  problems.push(
    `the fixed version group split across ${versions.size} versions: ${[...versions].join(", ")}`,
  );
}

for (const entry of entries) {
  const match = SEMVER.exec(entry.version ?? "");
  if (!match) {
    problems.push(`${entry.name}: "${entry.version}" is not semantic versioning`);
  } else if (expectedTag === "latest") {
    if (match[4]) {
      problems.push(
        `${entry.name}: "${entry.version}" is a prerelease but would be published as latest`,
      );
    }
  } else if (!match[4]?.startsWith(`${expectedTag}.`)) {
    problems.push(`${entry.name}: "${entry.version}" is not a ${expectedTag} prerelease`);
  }
  if (entry.tag !== expectedTag) {
    problems.push(`${entry.name}: dist-tag "${entry.tag}" is not "${expectedTag}"`);
  }
  if (entry.access !== "public") {
    problems.push(`${entry.name}: access "${entry.access}" is not public`);
  }
}

for (const problem of problems) {
  console.error(`check-release-plan: ${problem}`);
}
if (problems.length > 0) {
  process.exit(1);
}
console.log(
  `check-release-plan: ${entries.length} packages at ${[...versions][0]} tagged "${expectedTag}"`,
);
