import { versions } from "./versions.mjs";

export function sectionBase(id, base) {
  const version = versions.find((item) => id === item.slug || id.startsWith(`${item.slug}/`));
  return `${base}${version ? `${version.slug}/` : ""}`;
}
