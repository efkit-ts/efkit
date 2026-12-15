import type { UiRoute } from "../types/ui.js";

/** Compiles a route into the pattern that matches it and the names of its parameters. */
export function uiRoutePattern(path: string): Pick<UiRoute, "pattern" | "keys" | "specificity"> {
  const keys: string[] = [];
  let specificity = 0;
  const segments = path
    .split("/")
    .slice(1)
    .map((segment) => {
      if (segment.startsWith(":")) {
        const optional = segment.endsWith("?");
        keys.push(optional ? segment.slice(1, -1) : segment.slice(1));
        // An optional param yields to a required one at the same place, so the full page wins.
        specificity += optional ? 5 : 10;
        return optional ? "(?:/([^/]+))?" : "/([^/]+)";
      }
      if (segment.startsWith("*")) {
        keys.push(segment.slice(1));
        specificity += 1;
        return "/(.+)";
      }
      specificity += 100;
      return `/${segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`;
    })
    .join("");
  return { pattern: new RegExp(`^${segments || "/"}$`), keys, specificity };
}
