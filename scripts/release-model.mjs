import { CommitParser } from "conventional-commits-parser";
import semver from "semver";

const parser = new CommitParser({
  headerPattern: /^(\w*)(?:\((.*)\))?(!)?: (.+)$/,
  headerCorrespondence: ["type", "scope", "breaking", "subject"],
  noteKeywords: ["BREAKING CHANGE", "BREAKING-CHANGE"],
});

function note(message) {
  const { type, subject, breaking, notes } = parser.parse(message);
  if (
    type &&
    subject &&
    (breaking || notes.length || ["feat", "fix", "perf", "docs"].includes(type.toLowerCase()))
  ) {
    return `- ${message.split("\n")[0]}`;
  }
}

function assertLine(mode, version) {
  const parsed = semver.parse(version);
  if (!parsed || parsed.version !== version) {
    throw new Error("Enter an exact SemVer release version without a v prefix or build metadata");
  }
  if (mode === "latest") {
    if (parsed.major !== 2 || parsed.prerelease.length !== 0) {
      throw new Error("main only publishes stable v2 patches, such as 2.0.2");
    }
  } else if (
    parsed.major !== 3 ||
    parsed.prerelease.length !== 2 ||
    parsed.prerelease[0] !== "alpha" ||
    !Number.isSafeInteger(parsed.prerelease[1])
  ) {
    throw new Error("next only publishes v3 alphas; enter the full version, such as 3.0.0-alpha.0");
  }
}

// The license text changes like documentation: it reaches no package's runtime.
function isDocumentation(file) {
  return file === "LICENSE" || /^(?:apps\/docs|docs)\//.test(file) || /\.(?:md|mdx)$/.test(file);
}

function assertNewRelease({ mode, version, latestStable, latestAlpha, changedPaths = [] }) {
  assertLine(mode, version);
  if (mode === "latest") {
    if (
      !latestStable ||
      !semver.gt(version, latestStable) ||
      semver.diff(latestStable, version) !== "patch"
    ) {
      throw new Error(
        `main requires a higher v2 patch on the same minor line as ${latestStable ?? "the current stable release"}`,
      );
    }
    const runtimeChange = changedPaths.find(
      (file) => !isDocumentation(file) && !/^(?:\.github|scripts)\//.test(file),
    );
    if (runtimeChange) {
      throw new Error(`main releases are documentation-only; move ${runtimeChange} to next`);
    }
    if (!changedPaths.some(isDocumentation)) {
      throw new Error("main releases require documentation changes");
    }
  } else {
    const newer = [latestStable, latestAlpha].find((item) => item && !semver.gt(version, item));
    if (newer) {
      throw new Error(`Requested alpha ${version} must be newer than ${newer}`);
    }
  }
}

function automaticVersion({ mode, latestStable, latestAlpha, changedPaths, releasable }) {
  if (!releasable) {
    return null;
  }
  if (mode === "latest") {
    if (!changedPaths.some(isDocumentation)) {
      return null;
    }
    assertLine("latest", latestStable);
    return semver.inc(latestStable, "patch");
  }
  const first = "3.0.0-alpha.0";
  if (!latestAlpha || semver.lt(latestAlpha, first)) {
    return first;
  }
  assertLine("alpha", latestAlpha);
  const next = semver.inc(latestAlpha, "prerelease", "alpha");
  if (!next) {
    throw new Error(`Could not advance ${latestAlpha}`);
  }
  return next;
}

export const releaseModel = { assertLine, assertNewRelease, automaticVersion, note };
