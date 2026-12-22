import type { RouteOptions } from "./register.js";
import { href } from "./href.js";

/** The address a navigation or an `isCurrent` check resolves to: a path with its params, query and hash, where a path parameter wins over a query field of its name. */
export function resolveHref(path: string, options?: RouteOptions<string>): string {
  if (
    options?.params === undefined &&
    options?.query === undefined &&
    options?.hash === undefined
  ) {
    return path;
  }
  return href(
    path,
    { ...options.query, ...options.params },
    options.hash === undefined ? undefined : { hash: options.hash },
  );
}
