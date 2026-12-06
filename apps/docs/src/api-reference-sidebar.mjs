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
  route.sidebar =
    siteSection(route.entry.id) === "api"
      ? route.sidebar.slice(index)
      : route.sidebar.slice(0, index);
});
