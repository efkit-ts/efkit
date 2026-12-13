import semver from "semver";
import { nextSlug } from "./next-slug.mjs";

function select(releases, excludedMajors = [], development) {
  if (
    !Array.isArray(excludedMajors) ||
    excludedMajors.some((major) => !Number.isSafeInteger(major) || major < 0) ||
    new Set(excludedMajors).size !== excludedMajors.length
  ) {
    throw new Error("Excluded documentation majors must be unique non-negative integers");
  }
  const majors = new Map();
  let alpha;
  let latestStable;
  for (const release of releases) {
    if (release.draft || !release.tag_name?.startsWith("v")) {
      continue;
    }
    const version = release.tag_name.slice(1);
    if (semver.valid(version) !== version || version.includes("+")) {
      continue;
    }
    const prerelease = semver.prerelease(version);
    if (prerelease && prerelease[0] !== "alpha") {
      continue;
    }
    if (Boolean(prerelease) !== release.prerelease) {
      throw new Error(`Release channel does not match ${release.tag_name}`);
    }
    if (prerelease) {
      if (!alpha || semver.gt(version, alpha.version)) {
        alpha = {
          version,
          slug: nextSlug([release]),
          channel: "alpha",
          release,
        };
      }
    } else {
      const major = semver.major(version);
      if (!latestStable || semver.gt(version, latestStable)) {
        latestStable = version;
      }
      if (excludedMajors.includes(major)) {
        continue;
      }
      if (!majors.has(major) || semver.gt(version, majors.get(major).version)) {
        majors.set(major, { version, slug: `v${major}`, release });
      }
    }
  }
  // A directory with the branch's own build replaces the alpha release; without an alpha release
  // to continue, the branch keeps the `next` slug and the development marker as its version.
  if (development) {
    alpha = {
      version: alpha ? alpha.version : development,
      slug: alpha ? alpha.slug : "next",
      channel: "alpha",
      development: true,
    };
  }
  if (latestStable && excludedMajors.includes(semver.major(latestStable))) {
    throw new Error("The current stable documentation cannot be excluded");
  }
  const stable = [...majors.values()].sort((a, b) => semver.rcompare(a.version, b.version));
  const snapshots = alpha ? [...stable, alpha] : stable;
  if (!snapshots.length) {
    throw new Error("No published documentation snapshots found");
  }
  for (const snapshot of snapshots.filter((item) => !item.development)) {
    const name = `docs-v${snapshot.version}.tar.gz`;
    const matches = snapshot.release.assets.filter((asset) => asset.name === name);
    if (matches.length !== 1 || !/^sha256:[a-f0-9]{64}$/.test(matches[0].digest || "")) {
      throw new Error(`Verified documentation asset is missing for v${snapshot.version}`);
    }
    snapshot.asset = matches[0];
  }
  return snapshots;
}

function validateBase(base) {
  if (!/^\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(base)) {
    throw new Error("Invalid documentation base path");
  }
}

// The npm dist-tag a snapshot stands for: `alpha`, `latest` for the newest stable, else `stable`.
function channel(snapshot, snapshots) {
  return (
    snapshot.channel ?? (snapshot === snapshots.find((item) => !item.channel) ? "latest" : "stable")
  );
}

function manifest(snapshots) {
  return {
    schema: 1,
    versions: snapshots.map((item) => ({
      slug: item.slug,
      version: item.version,
      channel: channel(item, snapshots),
      pages: [...item.pages.keys()].sort((a, b) => a.localeCompare(b)),
    })),
  };
}

function landing(snapshots, base) {
  validateBase(base);
  const target = snapshots.find((item) => item.channel !== "alpha") || snapshots[0];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${base}/${target.slug}/"><title>Efkit documentation</title></head><body><a href="${base}/${target.slug}/">Open Efkit documentation</a></body></html>\n`;
}

export const docsAssembly = { select, manifest, landing, channel };
