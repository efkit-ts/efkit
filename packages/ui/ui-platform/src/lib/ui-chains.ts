import type { LayoutOptions, UiRouteSource } from "../types/ui.js";

/** A route without its trailing optional params: what a page's route is when they are absent. */
function withoutOptional(route: string): string {
  let trimmed = route;
  while (/\/:[^/]*\?$/.test(trimmed)) {
    trimmed = trimmed.slice(0, trimmed.lastIndexOf("/"));
  }
  return trimmed || "/";
}

/**
 * Whether a layout wraps a page: every page under its path, on a segment boundary, or with
 * `exact`, only the pages whose route is its path.
 */
function wraps(route: string, page: string, exact: boolean | undefined): boolean {
  if (exact) {
    return withoutOptional(page) === route;
  }
  return route === "/" || page === route || page.startsWith(`${route}/`);
}

/**
 * Every page's layout chain, outermost first: the layouts that wrap the page, shortest path
 * first, so a layout renders inside the one it sits under.
 */
export function layoutChains(
  pages: readonly UiRouteSource[],
  layouts: ReadonlyMap<UiRouteSource["page"], LayoutOptions>,
): ReadonlyMap<UiRouteSource["page"], readonly UiRouteSource["page"][]> {
  const ordered = [...layouts].map(([module, { path, exact }]) => ({ module, path, exact }));
  return new Map(
    pages.map(({ page, route }) => [
      page,
      ordered
        .filter(({ path, exact }) => wraps(path, route, exact))
        .sort((a, b) => a.path.length - b.path.length)
        .map(({ module }) => module),
    ]),
  );
}
