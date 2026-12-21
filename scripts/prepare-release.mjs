import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import semver from "semver";
import { packageDirectories } from "./package-directories.mjs";
import { releaseModel } from "./release-model.mjs";

const [mode, requested = ""] = process.argv.slice(2);
const output = process.env.RELEASE_OUTPUT;
if (process.argv.length > 4 || !["alpha", "latest"].includes(mode) || !output) {
  throw new Error(
    "usage: RELEASE_OUTPUT=<directory> node scripts/prepare-release.mjs <alpha|latest> [version]",
  );
}
if (requested) {
  releaseModel.assertLine(mode, requested);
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
  const result = spawnSync("git", ["merge-base", "--is-ancestor", source, head]); // NOSONAR: developer toolchain, PATH is trusted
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

function packageFiles() {
  return [
    ...Object.values(packageDirectories()).map((directory) =>
      path.join("packages", directory, "package.json"),
    ),
    path.join("apps", "efkit", "package.json"),
  ];
}

function newestVersion(...versions) {
  return versions.filter(Boolean).sort(semver.rcompare)[0];
}

async function npmDistTags(name) {
  let response;
  try {
    response = await fetch(
      `https://registry.npmjs.org/-/package/${encodeURIComponent(name)}/dist-tags`,
      { signal: AbortSignal.timeout(30_000) },
    );
  } catch (error) {
    throw new Error(`Could not read npm dist-tags for ${name}: ${error.message}`);
  }
  // npm answers 401 for a scoped package it has never published.
  if (response.status === 401 || response.status === 404) {
    return {};
  }
  if (!response.ok) {
    throw new Error(`Could not read npm dist-tags for ${name}: HTTP ${response.status}`);
  }
  const data = await response.json();
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`Invalid npm dist-tags for ${name}`);
  }
  return data;
}

async function publishedVersions() {
  const names = [];
  for (const file of packageFiles()) {
    const manifest = JSON.parse(await readFile(file, "utf8"));
    if (manifest.private !== true) {
      names.push(manifest.name);
    }
  }
  const tags = await Promise.all(names.map(npmDistTags));
  let latestStable;
  let latestAlpha;
  for (const entries of tags) {
    for (const version of Object.values(entries)) {
      if (typeof version !== "string" || semver.valid(version) !== version) {
        continue;
      }
      const prerelease = semver.prerelease(version);
      if (!prerelease) {
        latestStable = newestVersion(latestStable, version);
      } else if (prerelease[0] === "alpha") {
        latestAlpha = newestVersion(latestAlpha, version);
      }
    }
  }
  return { latestStable, latestAlpha };
}

async function skipRelease(reason) {
  console.log(reason);
  if (process.env.GITHUB_OUTPUT) {
    await writeFile(process.env.GITHUB_OUTPUT, "ready=false\n", { flag: "a" });
  }
  process.exit(0);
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
const latestAlpha = allVersions.find((version) => semver.prerelease(version)?.[0] === "alpha");
const latestStable = allVersions.find((version) => !semver.prerelease(version));
if (
  process.env.CI_PLAN_ONLY === "true" &&
  (!process.env.CI_PUSH_RANGE || !process.env.GITHUB_OUTPUT)
) {
  throw new Error("A CI push range and output are required to classify a push");
}
if (process.env.CI_PUSH_RANGE) {
  const lines = (await readFile(process.env.CI_PUSH_RANGE, "utf8")).trim().split("\n");
  const [before, after] = lines;
  if (
    lines.length !== 2 ||
    !/^[a-f0-9]{40}$/.test(before) ||
    after !== head ||
    !isAncestor(before, head)
  ) {
    throw new Error("The triggering CI push range does not match the release source");
  }
  const releasable = Boolean(
    releaseModel.automaticVersion({
      mode,
      latestStable,
      latestAlpha,
      messages: commits(before, head),
    }),
  );
  if (process.env.CI_PLAN_ONLY === "true") {
    await writeFile(process.env.GITHUB_OUTPUT, `release=${releasable}\n`, { flag: "a" });
    process.exit(0);
  }
  if (!releasable) {
    await skipRelease("The triggering push has no releasable conventional commits");
  }
}
const channelLatest = mode === "alpha" ? latestAlpha : latestStable;
const channelSource = channelLatest && sourceOf(`v${channelLatest}`);
if (channelSource && !isAncestor(channelSource, head)) {
  if (isAncestor(head, channelSource)) {
    const reason = `Commit ${head} was superseded by v${channelLatest}`;
    if (requested) {
      throw new Error(reason);
    }
    await skipRelease(reason);
  }
  throw new Error(`Release source diverges from v${channelLatest}`);
}
const previous = channelLatest ?? latestStable;
if (!previous) {
  throw new Error("An existing alpha or stable release tag is required");
}
const recovery =
  channelLatest &&
  (!requested || requested === channelLatest) &&
  markerOf(`v${channelLatest}`) === head;
let version;
let notes;

if (recovery) {
  version = channelLatest;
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
      release?.tag_name !== `v${channelLatest}` ||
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
      await skipRelease(`Release v${version} is already complete`);
    }
  }
  releaseModel.assertLine(mode, version);
  command("git", ["switch", "--detach", `v${version}`], { stdio: "inherit" });
  const changelog = git("show", `v${version}:packages/core/core/CHANGELOG.md`);
  const section = changelog.split(`\n## ${version}\n`)[1]?.split(/\n## /)[0]?.trim();
  if (!section) {
    throw new Error(`Release notes are missing for v${version}`);
  }
  notes = section;
} else {
  const previousSource = channelSource ?? sourceOf(`v${previous}`);
  const messages = commits(previousSource, head);
  const entries = messages.map(releaseModel.note).filter(Boolean);
  let floors = { latestStable, latestAlpha };
  // A failed run can leave a version on npm without its tag; automatic selection
  // must still advance past it.
  if (!requested) {
    const published = await publishedVersions();
    floors = {
      latestStable: newestVersion(latestStable, published.latestStable),
      latestAlpha: newestVersion(latestAlpha, published.latestAlpha),
    };
  }
  version =
    requested ||
    releaseModel.automaticVersion({
      mode,
      ...floors,
      messages,
    });
  if (!version) {
    await skipRelease(
      `No releasable conventional commits on ${mode === "latest" ? "main" : "next"}`,
    );
  }
  if (allVersions.includes(version)) {
    throw new Error(`Release tag v${version} already exists`);
  }
  releaseModel.assertNewRelease({ mode, version, ...floors });
  notes = entries.join("\n") || `Release ${version}`;
}

const packages = [];
for (const file of packageFiles()) {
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
  const legacy = path.join("packages", manifest.name.replace(/^@efkit\//, ""), "CHANGELOG.md");
  let prior;
  for (const candidate of new Set([changelog, legacy])) {
    const exists = spawnSync("git", ["cat-file", "-e", `v${previous}:${candidate}`]); // NOSONAR: developer toolchain, PATH is trusted
    if (exists.error) {
      throw exists.error;
    }
    if (exists.status !== 0 && exists.status !== 1 && exists.status !== 128) {
      throw new Error(`Could not check previous changelog for ${manifest.name}`);
    }
    if (exists.status === 0) {
      prior = git("show", `v${previous}:${candidate}`);
      break;
    }
  }
  prior ??= await readFile(changelog, "utf8").catch((error) => {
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
      `Efkit-Release-Source: ${head}`,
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
  source: head,
  release: version,
  channel: mode,
  plan: [entries],
};
await writeFile(path.join(output, "publish-plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
await writeFile(path.join(output, "notes.md"), notes);
if (process.env.GITHUB_OUTPUT) {
  await writeFile(process.env.GITHUB_OUTPUT, `ready=true\nversion=${version}\nsource=${head}\n`, {
    flag: "a",
  });
}
