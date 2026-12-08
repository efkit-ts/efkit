import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import semver from "semver";
import { releaseModel } from "./release-model.mjs";

const [mode, requested = ""] = process.argv.slice(2);
const output = process.env.RELEASE_OUTPUT;
if (!["alpha", "latest"].includes(mode) || !output) {
  throw new Error(
    "usage: RELEASE_OUTPUT=<directory> node scripts/prepare-release.mjs <alpha|latest> [version]",
  );
}

function command(program, args, options = {}) {
  const result = execFileSync(program, args, { encoding: "utf8", ...options });
  return typeof result === "string" ? result.trim() : "";
}

function git(...args) {
  return command("git", args);
}

function markerOf(tag) {
  const message = git("show", "-s", "--format=%B", tag);
  const match = /^Efkit-Release-Source: ([a-f0-9]{40})$/m.exec(message);
  return match?.[1];
}

function sourceOf(tag) {
  return markerOf(tag) || git("rev-parse", `${tag}^{commit}`);
}

function isAncestor(source, head) {
  const result = spawnSync("git", ["merge-base", "--is-ancestor", source, head]);
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`Could not compare release source ${source} with ${head}`);
  }
  return result.status === 0;
}

function commits(from, to) {
  return git("log", "--format=%B%x00", `${from}..${to}`)
    .split("\0")
    .map((message) => message.trim())
    .filter(Boolean);
}

const head = git("rev-parse", "HEAD");
if (git("status", "--porcelain", "--untracked-files=normal")) {
  throw new Error("Release checkout must be clean");
}
const allVersions = git("tag", "--list", "v*")
  .split("\n")
  .map((tag) => tag.slice(1))
  .filter((version) => semver.valid(version) === version)
  .sort(semver.rcompare);
const channelLatest = allVersions.find((version) =>
  mode === "alpha" ? semver.prerelease(version)?.[0] === "alpha" : !semver.prerelease(version),
);
if (channelLatest) {
  const previousSource = sourceOf(`v${channelLatest}`);
  if (!isAncestor(previousSource, head)) {
    if (isAncestor(head, previousSource)) {
      console.log(`Commit ${head} was superseded by v${channelLatest}`);
      if (process.env.GITHUB_OUTPUT) {
        await writeFile(process.env.GITHUB_OUTPUT, "ready=false\n", { flag: "a" });
      }
      process.exit(0);
    }
    throw new Error(`Release source diverges from v${channelLatest}`);
  }
}
const versions = allVersions.filter((version) => isAncestor(sourceOf(`v${version}`), head));
const latestAlpha = versions.find((version) => semver.prerelease(version)?.[0] === "alpha");
const latestStable = versions.find((version) => !semver.prerelease(version));
const alphaSource = latestAlpha && sourceOf(`v${latestAlpha}`);
const stableSource = latestStable && sourceOf(`v${latestStable}`);
const recovery = !requested && channelLatest && markerOf(`v${channelLatest}`) === head;
let version;
let releaseSource;
let messages;

if (recovery) {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository } = process.env;
  if (!token || !repository || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("A GitHub token and repository are required to check release recovery");
  }
  const response = await fetch(
    `https://api.github.com/repos/${repository}/releases/tags/v${channelLatest}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (response.status !== 404 && !response.ok) {
    throw new Error(`Could not check the existing release: HTTP ${response.status}`);
  }
  if (response.ok) {
    const release = await response.json();
    if (
      !release ||
      release.tag_name !== `v${channelLatest}` ||
      typeof release.draft !== "boolean" ||
      release.prerelease !== (mode === "alpha") ||
      !Array.isArray(release.assets)
    ) {
      throw new Error(`Invalid GitHub release metadata for v${channelLatest}`);
    }
    if (
      !release.draft &&
      release.assets.some(
        (asset) =>
          asset.name === `docs-v${channelLatest}.tar.gz` &&
          /^sha256:[a-f0-9]{64}$/.test(asset.digest || ""),
      )
    ) {
      console.log(`Release v${channelLatest} is already complete`);
      if (process.env.GITHUB_OUTPUT) {
        await writeFile(process.env.GITHUB_OUTPUT, "ready=false\n", { flag: "a" });
      }
      process.exit(0);
    }
  }
  version = channelLatest;
  releaseSource = head;
  messages = [];
  command("git", ["switch", "--detach", `v${version}`], { stdio: "inherit" });
} else if (mode === "alpha") {
  if (!alphaSource && !stableSource) {
    throw new Error("An existing alpha or stable release tag is required");
  }
  const recent = commits(alphaSource || stableSource, head);
  const sinceStable = stableSource ? commits(stableSource, head) : recent;
  version = releaseModel.alphaVersion({
    latestAlpha,
    latestStable,
    recentImpact: releaseModel.impact(recent),
    stableImpact: releaseModel.impact(sinceStable),
  });
  releaseSource = head;
  messages = recent;
} else {
  if (!alphaSource && !stableSource) {
    throw new Error("An existing alpha or stable release tag is required");
  }
  messages = commits(stableSource || alphaSource, head);
  let override = requested;
  if (process.env.RELEASE_MANUAL === "true" && !override) {
    if (
      !latestAlpha ||
      git("rev-parse", `${alphaSource}^{tree}`) !== git("rev-parse", `${head}^{tree}`)
    ) {
      throw new Error("Manual promotion requires main to match the latest alpha source");
    }
    const parsed = semver.parse(latestAlpha);
    override = `${parsed.major}.${parsed.minor}.${parsed.patch}`;
  }
  version = releaseModel.stableVersion({
    latestAlpha,
    latestStable,
    recentImpact: releaseModel.impact(messages),
    requested: override,
  });
  releaseSource = head;
}

if (!version) {
  console.log("No releasable conventional commits");
  if (process.env.GITHUB_OUTPUT) {
    await writeFile(process.env.GITHUB_OUTPUT, "ready=false\n", { flag: "a" });
  }
  process.exit(0);
}
if (!recovery && git("tag", "--list", `v${version}`)) {
  throw new Error(`Release tag v${version} already exists`);
}

const files = [
  ...(await readdir("packages", { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join("packages", entry.name, "package.json")),
  path.join("apps", "efkit", "package.json"),
];
let notes =
  messages
    .filter((message) => releaseModel.impact([message]))
    .map((message) => `- ${message.split("\n")[0]}`)
    .join("\n") || `Release ${version}`;
if (recovery) {
  const changelog = git("show", `v${version}:packages/core/CHANGELOG.md`);
  const section = changelog.split(`\n## ${version}\n`)[1]?.split(/\n## /)[0]?.trim();
  if (!section) {
    throw new Error(`Release notes are missing for v${version}`);
  }
  notes = section;
}
const previous = [latestAlpha, latestStable].filter(Boolean).sort(semver.rcompare)[0];
const packages = [];
for (const file of files) {
  const manifest = JSON.parse(await readFile(file, "utf8"));
  if (manifest.private === true) {
    continue;
  }
  if (recovery) {
    if (manifest.version !== version) {
      throw new Error(`Recovered package version does not match: ${manifest.name}`);
    }
    packages.push({ file, manifest });
    continue;
  }
  manifest.version = version;
  manifest.repository = {
    type: "git",
    url: "git+https://github.com/efkit-ts/efkit.git",
    directory: path.dirname(file),
  };
  await writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`);
  const changelog = path.join(path.dirname(file), "CHANGELOG.md");
  const exists = spawnSync("git", ["cat-file", "-e", `v${previous}:${changelog}`]);
  if (exists.error) {
    throw exists.error;
  }
  if (exists.status !== 0 && exists.status !== 1 && exists.status !== 128) {
    throw new Error(`Could not check previous changelog for ${manifest.name}`);
  }
  const prior =
    exists.status === 0
      ? git("show", `v${previous}:${changelog}`)
      : await readFile(changelog, "utf8").catch((error) => {
          if (error.code === "ENOENT") {
            return `# ${manifest.name}\n`;
          }
          throw error;
        });
  const heading = `# ${manifest.name}`;
  if (!prior.startsWith(`${heading}\n`)) {
    throw new Error(`Invalid changelog heading for ${manifest.name}`);
  }
  await writeFile(
    changelog,
    `${heading}\n\n## ${version}\n\n${notes}\n${prior.slice(heading.length)}\n`,
  );
  packages.push({ file, changelog, manifest });
}
if (packages.length === 0) {
  throw new Error("No publishable packages found");
}

command("pnpm", ["install", "--frozen-lockfile"], { stdio: "inherit" });
if (!recovery) {
  command("pnpm", ["exec", "oxfmt", ...packages.flatMap((pkg) => [pkg.file, pkg.changelog])], {
    stdio: "inherit",
  });
}
command("pnpm", ["build"], { stdio: "inherit" });
if (!recovery) {
  command("git", ["add", "--", ...packages.flatMap((pkg) => [pkg.file, pkg.changelog])], {
    stdio: "inherit",
  });
  command(
    "git",
    [
      "-c",
      "user.name=github-actions[bot]",
      "-c",
      "user.email=41898282+github-actions[bot]@users.noreply.github.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      `chore(release): v${version}`,
      "-m",
      `Efkit-Release-Source: ${releaseSource}`,
      "-m",
      "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>",
    ],
    { stdio: "inherit" },
  );
  command("git", ["tag", `v${version}`], { stdio: "inherit" });
}

await mkdir(output, { recursive: true });
const entries = [];
for (const pkg of packages) {
  const filename = `${pkg.manifest.name.replace("/", "-").replace("@", "")}-${version}.tgz`;
  const destination = path.resolve(output, filename);
  command("pnpm", ["pack", "--out", destination], {
    cwd: path.dirname(pkg.file),
    stdio: "inherit",
  });
  const contents = await readFile(destination);
  entries.push({
    kind: "publish",
    name: pkg.manifest.name,
    version,
    tag: mode,
    access: "public",
    tarball: {
      path: filename,
      integrity: `sha512-${createHash("sha512").update(contents).digest("base64")}`,
    },
    dependencies: Object.keys({
      ...pkg.manifest.dependencies,
      ...pkg.manifest.peerDependencies,
      ...pkg.manifest.optionalDependencies,
    }),
  });
}
const plan = {
  version: 1,
  source: releaseSource,
  release: version,
  channel: mode,
  plan: [entries],
};
await writeFile(path.join(output, "publish-plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
await writeFile(path.join(output, "notes.md"), notes);
if (process.env.GITHUB_OUTPUT) {
  await writeFile(
    process.env.GITHUB_OUTPUT,
    `ready=true\nversion=${version}\nsource=${releaseSource}\n`,
    { flag: "a" },
  );
}
