import { CommitParser } from "conventional-commits-parser";
import semver from "semver";

const parser = new CommitParser({
  headerPattern: /^(\w*)(?:\((.*)\))?(!)?: (.+)$/,
  headerCorrespondence: ["type", "scope", "breaking", "subject"],
  noteKeywords: ["BREAKING CHANGE", "BREAKING-CHANGE"],
});

const priorities = { patch: 1, minor: 2, major: 3 };

function impact(messages) {
  let result = null;
  for (const message of messages) {
    const commit = parser.parse(message);
    if (!commit.type || !commit.subject) {
      continue;
    }
    const type = commit.type?.toLowerCase();
    const bump =
      commit.breaking || commit.notes.length
        ? "major"
        : type === "feat"
          ? "minor"
          : ["fix", "perf", "docs"].includes(type)
            ? "patch"
            : null;
    if (bump && (!result || priorities[bump] > priorities[result])) {
      result = bump;
    }
  }
  return result;
}

function alphaVersion({ latestAlpha, latestStable, recentImpact, stableImpact }) {
  if (!recentImpact) {
    return null;
  }
  if (!latestAlpha && !latestStable) {
    throw new Error("An existing alpha or stable release is required");
  }
  const parsedAlpha = latestAlpha && semver.parse(latestAlpha);
  if (latestAlpha && (!parsedAlpha || parsedAlpha.prerelease[0] !== "alpha")) {
    throw new Error(`Invalid alpha version: ${latestAlpha}`);
  }
  if (latestStable && (!semver.valid(latestStable) || semver.prerelease(latestStable))) {
    throw new Error(`Invalid stable version: ${latestStable}`);
  }

  const currentAlpha =
    parsedAlpha && (!latestStable || semver.gt(latestAlpha, latestStable)) ? parsedAlpha : null;
  let base;
  if (latestStable) {
    if (!stableImpact) {
      throw new Error("No releasable commits since the stable release");
    }
    base = semver.inc(latestStable, stableImpact);
  } else {
    base = `${currentAlpha.major}.${currentAlpha.minor}.${currentAlpha.patch}`;
  }
  if (currentAlpha) {
    const previousBase = `${currentAlpha.major}.${currentAlpha.minor}.${currentAlpha.patch}`;
    if (semver.gt(previousBase, base)) {
      base = previousBase;
    }
    if (base === previousBase) {
      const number = currentAlpha.prerelease[1];
      if (
        !Number.isSafeInteger(number) ||
        number >= Number.MAX_SAFE_INTEGER ||
        currentAlpha.prerelease.length !== 2
      ) {
        throw new Error(`Invalid alpha version: ${latestAlpha}`);
      }
      return `${base}-alpha.${number + 1}`;
    }
  }
  return `${base}-alpha.0`;
}

function stableVersion({ latestAlpha, latestStable, recentImpact, requested }) {
  const parsed = latestAlpha && semver.parse(latestAlpha);
  if (latestAlpha && (!parsed || parsed.prerelease[0] !== "alpha")) {
    throw new Error(`Invalid alpha version: ${latestAlpha}`);
  }
  if (latestStable && (!semver.valid(latestStable) || semver.prerelease(latestStable))) {
    throw new Error(`Invalid stable version: ${latestStable}`);
  }
  if (!requested && !recentImpact) {
    return null;
  }
  if (!latestStable && !parsed) {
    throw new Error("An existing alpha or stable release is required");
  }
  let version = requested || (latestStable ? semver.inc(latestStable, recentImpact) : null);
  if (!requested && parsed && (!latestStable || semver.gt(latestAlpha, latestStable))) {
    const alphaBase = `${parsed.major}.${parsed.minor}.${parsed.patch}`;
    if (!version || semver.gt(alphaBase, version)) {
      version = alphaBase;
    }
  }
  if (semver.valid(version) !== version || semver.prerelease(version) || version.includes("+")) {
    throw new Error(`Invalid stable version: ${version}`);
  }
  if (
    (latestAlpha && semver.lte(version, latestAlpha)) ||
    (latestStable && semver.lte(version, latestStable))
  ) {
    throw new Error(`Stable version ${version} must be newer than existing releases`);
  }
  return version;
}

export const releaseModel = { impact, alphaVersion, stableVersion };
