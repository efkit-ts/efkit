/** A route path compiled: the pattern that matches it, the names of its parameters, and how specific it is. */
export interface RoutePattern {
  readonly pattern: RegExp;
  readonly keys: readonly string[];
  readonly specificity: number;
}

/** Compiles a route into the pattern that matches it and the names of its parameters. */
const escapedMatch = String.raw`\$&`;
const patterns = new Map<string, RoutePattern>();

export function routePattern(path: string): RoutePattern {
  const cached = patterns.get(path);
  if (cached !== undefined) {
    return cached;
  }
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
      return `/${segment.replace(/[.*+?^${}()|[\]\\]/g, escapedMatch)}`;
    })
    .join("");
  const pattern = { pattern: new RegExp(`^${segments || "/"}$`), keys, specificity };
  patterns.set(path, pattern);
  return pattern;
}
