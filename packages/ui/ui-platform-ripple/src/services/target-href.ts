import type { RouteOptions } from "@efkit/ui-platform/router";
import { href } from "@efkit/ui-platform/router";

export function targetHref(target: string, options?: RouteOptions<string>): string {
  if (
    options?.params === undefined &&
    options?.query === undefined &&
    options?.hash === undefined
  ) {
    return target;
  }
  return href(target, options.params, {
    ...(options.query === undefined ? {} : { query: options.query }),
    ...(options.hash === undefined ? {} : { hash: options.hash }),
  });
}
