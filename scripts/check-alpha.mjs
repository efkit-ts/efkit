// Fails unless the repository is in alpha. Changesets prerelease mode with the `alpha` tag
// is what makes every version `-alpha.N` and every publish use the `alpha` dist-tag, so
// the repository must stay in it, and no package may carry a stable version.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const problems = [];

try {
  const pre = JSON.parse(await readFile(".changeset/pre.json", "utf8"));
  if (pre.mode !== "pre" || pre.tag !== "alpha") {
    problems.push(
      `.changeset/pre.json must be mode "pre" with tag "alpha", got ${JSON.stringify(pre)}`,
    );
  }
} catch {
  problems.push(".changeset/pre.json is missing: the repository must be in alpha prerelease mode");
}

for (const directory of ["packages", "apps"]) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const manifest = await readFile(path.join(directory, entry.name, "package.json"), "utf8").then(
      JSON.parse,
      () => null,
    );
    if (manifest && manifest.private !== true && manifest.version !== "0.0.0") {
      if (!/^\d+\.\d+\.\d+-alpha\.\d+$/.test(manifest.version)) {
        problems.push(`${manifest.name}@${manifest.version} is not an alpha version`);
      }
    }
  }
}

for (const problem of problems) {
  console.error(`check-alpha: ${problem}`);
}
if (problems.length > 0) {
  process.exit(1);
}
console.log("check-alpha: the repository is in alpha prerelease mode");
