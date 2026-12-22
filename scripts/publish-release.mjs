import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import semver from "semver";

const directory = process.env.RELEASE_OUTPUT;
if (
  !directory ||
  process.env.GITHUB_ACTIONS !== "true" ||
  !process.env.ACTIONS_ID_TOKEN_REQUEST_URL
) {
  throw new Error("Publishing requires a GitHub Actions environment with provenance");
}
if (!process.env.NODE_AUTH_TOKEN) {
  throw new Error("Publishing requires the NPM_TOKEN environment secret");
}

const plan = JSON.parse(await readFile(path.join(directory, "publish-plan.json"), "utf8"));
if (!Array.isArray(plan.plan) || !plan.plan.every(Array.isArray)) {
  throw new Error("Invalid release plan");
}
const entries = plan.plan.flat();
const prerelease = semver.prerelease(plan.release);
if (
  !entries.length ||
  !["alpha", "latest"].includes(plan.channel) ||
  semver.valid(plan.release) !== plan.release ||
  plan.release.includes("+") ||
  plan.source !== (process.env.RELEASE_SHA || process.env.GITHUB_SHA) ||
  (plan.channel === "latest" && prerelease) ||
  (plan.channel === "alpha" &&
    (prerelease?.length !== 2 ||
      prerelease[0] !== "alpha" ||
      !Number.isSafeInteger(prerelease[1]))) ||
  entries.some(
    (entry) =>
      entry.kind !== "publish" ||
      entry.version !== plan.release ||
      entry.tag !== plan.channel ||
      entry.access !== "public" ||
      !Array.isArray(entry.dependencies) ||
      entry.dependencies.some((dependency) => typeof dependency !== "string") ||
      !/^@efkit\/[a-z0-9-]+$/.test(entry.name) ||
      path.basename(entry.tarball?.path || "") !== entry.tarball?.path ||
      !/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.tarball?.integrity || ""),
  )
) {
  throw new Error("Invalid release plan");
}
const packages = new Map(entries.map((entry) => [entry.name, entry]));
if (packages.size !== entries.length) {
  throw new Error("Duplicate package in release plan");
}

const ordered = [];
const state = new Map();
function visit(entry) {
  if (state.get(entry.name) === "visiting") {
    throw new Error(`Cyclic release dependencies at ${entry.name}`);
  }
  if (state.get(entry.name) === "done") {
    return;
  }
  state.set(entry.name, "visiting");
  for (const dependency of entry.dependencies) {
    if (packages.has(dependency)) {
      visit(packages.get(dependency));
    }
  }
  state.set(entry.name, "done");
  ordered.push(entry);
}
for (const entry of entries) {
  visit(entry);
}

const registry = new Map(
  await Promise.all(
    entries.map(async (entry) => {
      const contents = await readFile(path.join(directory, entry.tarball.path));
      const integrity = `sha512-${createHash("sha512").update(contents).digest("base64")}`;
      if (integrity !== entry.tarball.integrity) {
        throw new Error(`Tarball integrity mismatch for ${entry.name}`);
      }
      const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(entry.name)}`, {
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 404) {
        return [entry.name, null];
      }
      if (!response.ok) {
        throw new Error(`Registry lookup for ${entry.name} failed: HTTP ${response.status}`);
      }
      const metadata = await response.json();
      if (
        !metadata ||
        typeof metadata.versions !== "object" ||
        metadata.versions === null ||
        typeof metadata["dist-tags"] !== "object" ||
        metadata["dist-tags"] === null
      ) {
        throw new Error(`Invalid registry metadata for ${entry.name}`);
      }
      const existing = metadata.versions?.[entry.version];
      if (existing && existing.dist?.integrity !== integrity) {
        throw new Error(`${entry.name}@${entry.version} already exists with different contents`);
      }
      const newer = Object.keys(metadata.versions || {}).find((version) => {
        if (!semver.valid(version)) {
          return false;
        }
        const prerelease = semver.prerelease(version);
        if (plan.channel === "latest") {
          return !prerelease && semver.gt(version, entry.version);
        }
        const alphaBase = entry.version.split("-")[0];
        return prerelease?.[0] === "alpha"
          ? semver.gt(version, entry.version)
          : !prerelease && semver.gte(version, alphaBase);
      });
      if (newer) {
        throw new Error(`${entry.name}@${newer} is newer than ${entry.version}`);
      }
      return [entry.name, metadata];
    }),
  ),
);

// A stalled npm command fails the run instead of holding it until the job timeout; a rerun skips
// versions already published.
const npmTimeoutMs = 5 * 60_000;
function npm(entry, args) {
  try {
    execFileSync("npm", args, { stdio: "inherit", timeout: npmTimeoutMs }); // NOSONAR: developer toolchain, PATH is trusted
  } catch (error) {
    if (error.code === "ETIMEDOUT") {
      throw new Error(
        `npm ${args[0]} for ${entry.name}@${entry.version} did not finish within five minutes`,
        { cause: error },
      );
    }
    throw error;
  }
}

for (const entry of ordered) {
  const metadata = registry.get(entry.name);
  if (!metadata?.versions?.[entry.version]) {
    npm(entry, [
      "publish",
      path.join(directory, entry.tarball.path),
      "--tag",
      plan.channel,
      "--access",
      "public",
      "--ignore-scripts",
    ]);
  } else if (metadata["dist-tags"]?.[plan.channel] !== entry.version) {
    npm(entry, ["dist-tag", "add", `${entry.name}@${entry.version}`, plan.channel]);
  }
}

execFileSync("git", ["push", "origin", `refs/tags/v${plan.release}`], { stdio: "inherit" }); // NOSONAR: developer toolchain, PATH is trusted
