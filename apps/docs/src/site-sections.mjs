import { versions } from "./versions.mjs";

export function siteSection(id) {
  const version = versions.find((item) => id === item.slug || id.startsWith(`${item.slug}/`));
  const page = (version ? id.slice(version.slug.length + 1) : id).replace(/\/index$/, "");
  return page.startsWith("api/") || page === "reference/packages" ? "api" : "documentation";
}

export function sectionBase(id, base) {
  const version = versions.find((item) => id === item.slug || id.startsWith(`${item.slug}/`));
  return `${base}${version ? `${version.slug}/` : ""}`;
}
