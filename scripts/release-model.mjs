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
    if (parsed.prerelease.length !== 0) {
      throw new Error("main requires a stable version, such as 3.0.0");
    }
  } else if (
    parsed.prerelease.length !== 2 ||
    parsed.prerelease[0] !== "alpha" ||
    !Number.isSafeInteger(parsed.prerelease[1])
  ) {
    throw new Error("next requires the full alpha version, such as 3.1.0-alpha.0");
  }
}

function assertNewRelease({ mode, version, latestStable, latestAlpha }) {
  assertLine(mode, version);
  if (mode === "latest") {
    if (latestStable && !semver.gt(version, latestStable)) {
      throw new Error(`Requested stable ${version} must be newer than ${latestStable}`);
    }
  } else {
    const newer = [latestStable, latestAlpha].find((item) => item && !semver.gt(version, item));
    if (newer) {
      throw new Error(`Requested alpha ${version} must be newer than ${newer}`);
    }
  }
}

function impact(message) {
  const { type, scope, subject, breaking, notes } = parser.parse(message);
  if (!type || !subject) {
    return undefined;
  }
  if (breaking || notes.length) {
    return "major";
  }
  if (["docs", "ci"].includes(scope?.toLowerCase())) {
    return undefined;
  }
  if (type.toLowerCase() === "feat") {
    return "minor";
  }
  if (["fix", "perf"].includes(type.toLowerCase())) {
    return "patch";
  }
}

function automaticVersion({ mode, latestStable, latestAlpha, messages }) {
  const impacts = messages.map(impact);
  if (!impacts.some(Boolean)) {
    return null;
  }
  if (mode === "latest") {
    let level = "patch";
    if (impacts.includes("minor")) {
      level = "minor";
    }
    if (impacts.includes("major")) {
      level = "major";
    }
    const version = latestStable && semver.inc(latestStable, level);
    if (!version) {
      throw new Error("A previous stable release is required for automatic version selection");
    }
    return version;
  }
  const first = "3.0.0-alpha.0";
  const nextMinor = latestStable && semver.inc(latestStable, "preminor", "alpha");
  const nextAlpha = latestAlpha && semver.inc(latestAlpha, "prerelease", "alpha");
  if ((latestStable && !nextMinor) || (latestAlpha && !nextAlpha)) {
    throw new Error("Could not select the next alpha version");
  }
  return [first, nextMinor, nextAlpha].filter(Boolean).sort(semver.rcompare)[0];
}

export const releaseModel = { assertLine, assertNewRelease, automaticVersion, note };
