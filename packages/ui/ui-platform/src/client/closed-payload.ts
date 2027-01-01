import type { UiRoute } from "../types/ui.js";
import type { Payload } from "./payload.js";
import { matchRoute } from "../lib/match-ui-route.js";
import { levelKey } from "../router/level-key.js";

/**
 * What the browser shows once a slot page closes, when `target` is the page behind it: that page
 * is already on screen with its data, at the same address and query, so nothing is asked of the
 * server. Absent when `target` is anything else, or when the page behind read the request (its
 * `handle()` must run again).
 */
export function closedPayload(
  routes: readonly UiRoute[],
  shown: Payload,
  target: URL,
): Payload | undefined {
  const behind = shown.background;
  if (!behind || shown.error) {
    return undefined;
  }
  const query = new URL(behind.address, shown.context.url).search;
  const match = matchRoute(routes, target.pathname);
  if (
    target.search !== query ||
    match?.route.path !== behind.path ||
    Object.entries(behind.params).some(([name, value]) => match.params[name] !== value) ||
    shown.volatile?.includes(levelKey(behind.path, behind.params, query))
  ) {
    return undefined;
  }
  const { background: _background, search: _search, ...rest } = shown;
  return {
    ...rest,
    path: behind.path,
    params: behind.params,
    data: behind.data,
    ...(behind.search === undefined ? {} : { search: behind.search }),
    context: { ...shown.context, url: target.href },
  };
}
