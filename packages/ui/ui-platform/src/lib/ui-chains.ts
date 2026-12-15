import type { UiLayoutOptions, UiRouteSource } from "../types/ui.js";

/** Whether `route` is a prefix of a page's route, on a segment boundary; `/` prefixes everything. */
function under(route: string, page: string): boolean {
  return route === "/" || page === route || page.startsWith(`${route}/`);
}

/**
 * Every page's layout chain, outermost first: the layouts whose path is a prefix of the page's
 * route, shortest path first, so a layout renders inside the one it sits under.
 */
export function uiChains(
  pages: readonly UiRouteSource[],
  layouts: ReadonlyMap<UiRouteSource["page"], UiLayoutOptions>,
): ReadonlyMap<UiRouteSource["page"], readonly UiRouteSource["page"][]> {
  const ordered = [...layouts].map(([module, { path }]) => ({ module, path }));
  return new Map(
    pages.map(({ page, route }) => [
      page,
      ordered
        .filter(({ path }) => under(path, route))
        .sort((a, b) => a.path.length - b.path.length)
        .map(({ module }) => module),
    ]),
  );
}
