import type { UiRoute, UiRouteMatch } from "../types/ui.js";

/** The first route a pathname matches, with its decoded parameters. */
export function matchUiRoute(
  routes: readonly UiRoute[],
  pathname: string,
): UiRouteMatch | undefined {
  for (const route of routes) {
    const match = route.pattern.exec(pathname);
    if (!match) {
      continue;
    }
    const params: Record<string, string> = {};
    try {
      route.keys.forEach((key, index) => {
        params[key] = decodeURIComponent(match[index + 1]!);
      });
    } catch {
      continue;
    }
    return { route, params };
  }
  return undefined;
}
