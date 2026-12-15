import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import { siteSection } from "./site-sections.mjs";

/** @typedef {import("@astrojs/starlight/route-data").StarlightRouteData["sidebar"][number]} SidebarEntry */
/** @typedef {Extract<SidebarEntry, { type: "link" }>} SidebarLink */

const symbolKinds = new Map([
  ["classes", ["C", "Class"]],
  ["functions", ["F", "Function"]],
  ["interfaces", ["I", "Interface"]],
  ["type-aliases", ["T", "Type alias"]],
  ["variables", ["V", "Variable"]],
]);

/** @param {SidebarEntry[]} entries @returns {SidebarLink[]} */
function flattenSymbols(entries) {
  return entries.flatMap((entry) => {
    if (entry.type === "group") {
      return flattenSymbols(entry.entries);
    }
    const directory = entry.href
      .replace(/[?#].*$/, "")
      .split("/")
      .filter(Boolean)
      .at(-2);
    const kind = directory && symbolKinds.get(directory);
    if (!kind) {
      return [entry];
    }
    const [icon, title] = kind;
    return [{ ...entry, attrs: { ...entry.attrs, "data-api-symbol": icon, title } }];
  });
}

export const onRequest = defineRouteMiddleware(async ({ locals }, next) => {
  await next();
  /** @type {import("@astrojs/starlight/route-data").StarlightRouteData} */
  const route = locals.starlightRoute;
  const index = route.sidebar.findIndex(
    (entry) => entry.type === "link" && "data-api-reference-index" in entry.attrs,
  );
  if (index === -1) {
    return;
  }
  for (const family of route.sidebar.slice(index + 1)) {
    if (family.type === "group") {
      for (const entrypoint of family.entries) {
        if (entrypoint.type === "group") {
          entrypoint.entries = flattenSymbols(entrypoint.entries);
        }
      }
    }
  }
  const section = siteSection(route.entry.id);
  if (section === "api") {
    route.sidebar = route.sidebar.slice(index);
    return;
  }
  const guides = route.sidebar.slice(0, index);
  // A group belongs to the section its links live under, however deeply nested; the others are
  // Documentation.
  const linksUnder = (entry, name) =>
    entry.type === "link"
      ? entry.href.includes(`/${name}/`)
      : entry.entries.some((item) => linksUnder(item, name));
  const sectionOf = (entry) =>
    entry.type === "group"
      ? ["extensions", "ui"].find((name) => linksUnder(entry, name))
      : undefined;
  const selected = guides.filter((entry) => (sectionOf(entry) ?? "documentation") === section);
  route.sidebar =
    section === "ui"
      ? selected.flatMap((entry) => (entry.type === "group" ? entry.entries : [entry]))
      : selected;
});
