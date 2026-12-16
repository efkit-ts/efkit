import type { RouteOptions } from "@efkit/ui-platform/router";
import type { Any as AnyRoute } from "effect/ui/Route";
import { routePattern } from "@efkit/ui-platform";
import { targetHref } from "./target-href.js";

/** The pathname an address names, without its query or fragment. */
const pathOf = (href: string) => href.replace(/[?#].*$/, "") || "/";

/** The pathname and each part of it from the start: `/a/b` is `/a/b`, `/a`, `/`. */
const prefixes = (pathname: string): string[] => {
  const segments = pathname.replace(/(?<=.)\/$/, "").split("/");
  return segments.map((_, index) => segments.slice(0, segments.length - index).join("/") || "/");
};

/**
 * Whether the page at `pathname` is at `target` or under it, as a link to `target` is current: an
 * address (`href("/users")`) is current at `/users` and `/users/42`, a route (`AppRoute.routes.User`)
 * wherever its path matches, with any value for its params. The root is current only at the root.
 */
export function isCurrent(
  pathname: string,
  target: string | AnyRoute,
  options?: RouteOptions<string>,
): boolean {
  if (typeof target === "string") {
    const path = pathOf(targetHref(target, options));
    return pathname === path || (path !== "/" && pathname.startsWith(`${path}/`));
  }
  const { pattern } = routePattern(target.path);
  const root = target.path === "/";
  return prefixes(pathname).some(
    (prefix) => (!root || prefix === pathname) && pattern.test(prefix),
  );
}
