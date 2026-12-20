import { versions } from "./versions.mjs";

/** @typedef {"api" | "documentation" | "extensions" | "ui"} SiteSection */

/**
 * The site section a page belongs to, whatever version path it sits under.
 * @param {string} id
 * @returns {SiteSection}
 */
export function siteSection(id) {
  const version = versions.find((item) => id === item.slug || id.startsWith(`${item.slug}/`));
  const page = (version ? id.slice(version.slug.length + 1) : id).replace(/\/index$/, "");
  if (page.startsWith("api/") || page === "reference/packages") {
    return "api";
  }
  for (const section of ["extensions", "ui"]) {
    if (page === section || page.startsWith(`${section}/`)) {
      return section;
    }
  }
  return "documentation";
}
