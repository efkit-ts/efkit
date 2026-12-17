import { routePattern } from "./ui-route-pattern.js";

/**
 * What a page's `handle()` ran for: the route, the params that route reads, and the query. The
 * server and the browser derive it from the same payload, so each names the same data alike.
 */
export function levelKey(
  path: string,
  params: Readonly<Record<string, unknown>>,
  search: string,
): string {
  return JSON.stringify([path, routePattern(path).keys.map((key) => params[key] ?? null), search]);
}
