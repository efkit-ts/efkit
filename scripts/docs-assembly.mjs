import semver from "semver";

function select(releases, excludedMajors = []) {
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
  if (latestStable && excludedMajors.includes(semver.major(latestStable))) {
    throw new Error("The current stable documentation cannot be excluded");
  }
  const stable = [...majors.values()].sort((a, b) => semver.rcompare(a.version, b.version));
  const snapshots = alpha ? [...stable, alpha] : stable;
  if (!snapshots.length) {
    throw new Error("No published documentation snapshots found");
  }
  for (const snapshot of snapshots) {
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

const legacyPlaceholder = /<span(?=[^>]*\bdata-efkit-version-selector\b)[^>]*>[^<]*<\/span>/i;

const legacyStyles = `<style>
.efkit-version-nav { position: relative; font-size: var(--sl-text-sm); }
.efkit-version-nav summary { display: flex; align-items: center; gap: .3rem; width: 10rem; max-width: 34vw; cursor: pointer; white-space: nowrap; list-style: none; border: 1px solid var(--sl-color-gray-5); padding: .35rem .5rem; font-weight: 400; }
.efkit-version-nav summary::-webkit-details-marker { display: none; }
.efkit-version-nav summary::after { content: ""; flex: none; width: .35rem; height: .35rem; margin-inline: .35rem .2rem; border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; transform: translateY(-.1rem) rotate(45deg); }
.efkit-version-nav details[open] summary::after { transform: translateY(.1rem) rotate(225deg); }
.efkit-version-number { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 400; }
.efkit-version-channel { flex: none; margin-inline-start: auto; font-size: .8em; color: var(--sl-color-gray-3); }
.efkit-version-nav ul { position: absolute; inset: .25rem 0 auto auto; transform: translateY(2rem); z-index: 1000; min-width: max-content; margin: 0; padding: .25rem; list-style: none; background: var(--sl-color-bg-nav); border: 1px solid var(--sl-color-gray-5); }
.efkit-version-nav a { display: flex; align-items: center; gap: 1rem; color: var(--sl-color-text); padding: .35rem .5rem; text-decoration: none; font-weight: 400; }
.efkit-version-nav a:hover, .efkit-version-nav a[aria-current] { background: var(--sl-color-gray-6); }
</style>`;

function legacySelector(options) {
  const links = options
    .map(
      (option) =>
        `<li><a href="${option.href}"${option.current ? ' aria-current="page"' : ""}><span>${option.version}</span> <small class="efkit-version-channel">${option.channel}</small></a></li>`,
    )
    .join("");
  const current = options.find((option) => option.current);
  return `<nav aria-label="Documentation versions" data-pagefind-ignore class="efkit-version-nav"><details><summary><span class="efkit-version-number" title="${current.version}">${current.version}</span> <small class="efkit-version-channel">${current.channel}</small></summary><ul>${links}</ul></details></nav>`;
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
  let result;
  let legacy = false;
  if (placeholder.test(html)) {
    result = html.replace(placeholder, `$1${escapeAttribute(JSON.stringify(options))}$2`);
  } else if (legacyPlaceholder.test(html) && /<\/head>/i.test(html)) {
    // Archives built before the React header carry a static span, not a hydrated selector.
    legacy = true;
    result = html
      .replace(legacyPlaceholder, legacySelector(options))
      .replace(/<\/head>/i, `${legacyStyles}</head>`);
  } else {
    throw new Error("Documentation page has no header version selector");
  }
  if (!currentPath) {
    const main = /<main(?:\s[^>]*)?>/i;
    if (!main.test(result)) {
      throw new Error("Documentation index has no main content");
    }
    const notice =
      '<p id="page-unavailable" hidden role="status">The page is not available in this version. You are viewing its index instead.</p>' +
      (legacy
        ? '<script>if(new URL(location.href).searchParams.has("page-unavailable"))document.getElementById("page-unavailable").hidden=false</script>'
        : "");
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
