import { versions } from "./versions.mjs";

export function siteSection(id) {
  const version = versions.find((item) => id === item.slug || id.startsWith(`${item.slug}/`));
  const page = (version ? id.slice(version.slug.length + 1) : id).replace(/\/index$/, "");
  if (page.startsWith("api/") || page === "reference/packages") {
    return "api";
  }
  return page === "extensions" || page.startsWith("extensions/") ? "extensions" : "documentation";
}
