import type { UiRoute, UiRouteSource } from "../types/ui.js";
import { uiRoutePattern } from "./ui-route-pattern.js";

/** Indexes the pages; a more specific route matches before a less specific one. */
export function createUiRoutes(sources: readonly UiRouteSource[]): readonly UiRoute[] {
  const routes = sources.map((source, index) => ({
    path: source.route,
    ...uiRoutePattern(source.route),
    page: source.page,
    index,
  }));
  const seen = new Map<string, UiRoute>();
  for (const route of routes) {
    const previous = seen.get(route.path);
    if (previous && previous.page !== route.page) {
      throw new Error(`Multiple pages for route ${route.path}`);
    }
    seen.set(route.path, route);
  }
  return routes
    .sort((a, b) => b.specificity - a.specificity || a.index - b.index)
    .map((route) =>
      Object.freeze({
        path: route.path,
        pattern: route.pattern,
        keys: route.keys,
        specificity: route.specificity,
        page: route.page,
      }),
    );
}
