import { routePattern } from "./ui-route-pattern.js";

/** The params a route reads, out of the params of a route that extends it. */
export function ownParams(
  path: string,
  params: Readonly<Record<string, string>>,
): Record<string, string> {
  const own: Record<string, string> = {};
  for (const key of routePattern(path).keys) {
    if (params[key] !== undefined) {
      own[key] = params[key];
    }
  }
  return own;
}
