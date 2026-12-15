import type { UiRoute } from "../types/ui.js";

/** Compiles a route into the pattern that matches it and the names of its parameters. */
export function uiRoutePattern(path: string): Pick<UiRoute, "pattern" | "keys" | "specificity"> {
  const keys: string[] = [];
  let specificity = 0;
  const source = path
    .split("/")
    .map((segment) => {
      if (segment.startsWith(":")) {
        keys.push(segment.slice(1));
        specificity += 10;
        return "([^/]+)";
      }
      if (segment.startsWith("*")) {
        keys.push(segment.slice(1));
        specificity += 1;
        return "(.+)";
      }
      specificity += 100;
      return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { pattern: new RegExp(`^${source}$`), keys, specificity };
}
