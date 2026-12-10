import semver from "semver";

/**
 * The slug the alpha and development documentation publish under: `v<major>-alpha` of the newest
 * alpha release, or `next` when no alpha release exists.
 */
export function nextSlug(releases) {
  const alpha = releases
    .filter((release) => !release.draft && release.tag_name?.startsWith("v"))
    .map((release) => release.tag_name.slice(1))
    .filter(
      (version) =>
        semver.valid(version) === version &&
        !version.includes("+") &&
        semver.prerelease(version)?.[0] === "alpha",
    )
    .sort(semver.rcompare)[0];
  return alpha ? `v${semver.major(alpha)}-alpha` : "next";
}
