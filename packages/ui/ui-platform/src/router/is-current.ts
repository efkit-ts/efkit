import type { Any as AnyRoute } from "effect/ui/Route";
import type { RouteOptions } from "./register.js";
import type { CurrentOptions } from "./ui-router.js";
import { resolveHref } from "./resolve-href.js";
import { routePattern } from "./route-pattern.js";

/** The pathname an address names, without its query or fragment. */
const pathOf = (href: string) => {
  const end = href.search(/[?#]/);
  return (end === -1 ? href : href.slice(0, end)) || "/";
};

/** The pathname and each part of it from the start: `/a/b` is `/a/b`, `/a`, `/`. */
const prefixes = (pathname: string): string[] => {
  const segments = pathname.replace(/(?<=.)\/$/, "").split("/");
  return segments.map((_, index) => segments.slice(0, segments.length - index).join("/") || "/");
};

/**
 * Whether the page at `pathname` is at `target` or under it, as a link to `target` is current: an
 * address (`href("/users")`) is current at `/users` and `/users/42`, a route (`AppRoute.routes.User`)
 * wherever its path matches, with any value for its params. The root is current only at the root.
 * With `exact`, an address is current only at itself, and a route only where the whole pathname
 * matches it.
 */
export function isCurrent(
  pathname: string,
  target: string | AnyRoute,
  options?: RouteOptions<string> & CurrentOptions,
): boolean {
  if (typeof target === "string") {
    const path = pathOf(resolveHref(target, options));
    return (
      pathname === path || (!options?.exact && path !== "/" && pathname.startsWith(`${path}/`))
    );
  }
  const { pattern } = routePattern(target.path);
  if (options?.exact) {
    return pattern.test(pathname);
  }
  const root = target.path === "/";
  return prefixes(pathname).some(
    (prefix) => (!root || prefix === pathname) && pattern.test(prefix),
  );
}
