import semver from "semver";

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
        alpha = { version, slug: "next", release };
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
  if (development) {
    alpha = { version: development, slug: "next", development: true };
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

function escapeAttribute(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function navigation(html, snapshot, snapshots, base, currentPath = "") {
  validateBase(base);
  const latest = snapshots.find((item) => item.slug !== "next");
  const options = snapshots.map((item) => {
    const available = !currentPath || item.pages?.has(currentPath);
    const page = available ? currentPath.split("/").map(encodeURIComponent).join("/") : "";
    return {
      available,
      channel: item.slug === "next" ? "alpha" : item === latest ? "latest" : "stable",
      current: item.slug === snapshot.slug,
      href: `${base}/${item.slug}/${page}${available ? "" : "?page-unavailable=1"}`,
      label: item.version,
      version: item.version,
    };
  });
  const placeholder = /(<[^>]*\bdata-efkit-version-selector\b[^>]*\bdata-options=")[^"]*("[^>]*>)/i;
  if (!placeholder.test(html)) {
    throw new Error("Documentation page has no header version selector");
  }
  let result = html.replace(placeholder, `$1${escapeAttribute(JSON.stringify(options))}$2`);
  if (!currentPath) {
    const main = /<main(?:\s[^>]*)?>/i;
    if (!main.test(result)) {
      throw new Error("Documentation index has no main content");
    }
    const notice =
      '<p id="page-unavailable" hidden role="status">The page is not available in this version. You are viewing its index instead.</p>';
    result = result.replace(main, (match) => `${match}${notice}`);
  }
  return result;
}

function landing(snapshots, base) {
  validateBase(base);
  const target = snapshots.find((item) => item.slug !== "next") || snapshots[0];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${base}/${target.slug}/"><title>Efkit documentation</title></head><body><a href="${base}/${target.slug}/">Open Efkit documentation</a></body></html>\n`;
}

export const docsAssembly = { select, navigation, landing };
