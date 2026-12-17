import type { RouteOptions } from "./register.js";
import { href } from "./href.js";

/** The address `navigate` and `isCurrent` take from a path and its options: a path parameter wins over a query field of its name. */
export function targetHref(target: string, options?: RouteOptions<string>): string {
  if (
    options?.params === undefined &&
    options?.query === undefined &&
    options?.hash === undefined
  ) {
    return target;
  }
  return href(
    target,
    { ...options.query, ...options.params },
    options.hash === undefined ? undefined : { hash: options.hash },
  );
}
