// Resolves the release channel and fails when the repository, its package versions or a
// git tag disagree with it. The channel is declared by Changesets prerelease mode:
// `.changeset/pre.json` with tag `alpha` or `rc` is that prerelease channel, and no
// `pre.json` means `latest`. Prints `channel=<name>` for $GITHUB_OUTPUT.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const PRERELEASE_CHANNELS = ["alpha", "rc"];
const problems = [];

let channel = "latest";
try {
  const pre = JSON.parse(await readFile(".changeset/pre.json", "utf8"));
  if (pre.mode === "pre" && PRERELEASE_CHANNELS.includes(pre.tag)) {
    channel = pre.tag;
  } else {
    problems.push(
      `.changeset/pre.json must be mode "pre" with tag ${PRERELEASE_CHANNELS.join(" or ")}, got ${JSON.stringify(pre)}; ` +
        "after `changeset pre exit`, run `changeset version` to finish leaving prerelease mode",
    );
  }
} catch (error) {
  if (error.code !== "ENOENT") {
    problems.push(`.changeset/pre.json is unreadable: ${error.message}`);
  }
}

const tag = process.argv[2];
if (tag) {
  const match = /^v\d+\.\d+\.\d+(?:-(alpha|rc)\.\d+)?$/.exec(tag);
  if (!match) {
    problems.push(`tag ${tag} is not v<x.y.z>, v<x.y.z>-alpha.<n> or v<x.y.z>-rc.<n>`);
  } else if ((match[1] ?? "latest") !== channel) {
    problems.push(`tag ${tag} is for ${match[1] ?? "latest"} but the repository is on ${channel}`);
  }
}

// `0.0.0` is a package that has not been versioned for release yet.
const versionPattern =
  channel === "latest"
    ? /^\d+\.\d+\.\d+$/
    : new RegExp(String.raw`^\d+\.\d+\.\d+-${channel}\.\d+$`);
for (const directory of ["packages", "apps"]) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const manifest = await readFile(path.join(directory, entry.name, "package.json"), "utf8").then(
      JSON.parse,
      () => null,
    );
    if (
      manifest &&
      manifest.private !== true &&
      manifest.version !== "0.0.0" &&
      !versionPattern.test(manifest.version)
    ) {
      problems.push(`${manifest.name}@${manifest.version} does not belong to ${channel}`);
    }
  }
}

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(`release-channel: ${problem}`);
  }
  process.exit(1);
}
console.log(`channel=${channel}`);
