import type { HrefOptions } from "./href-options.js";
import type { RouteParams, RoutePath, RouteQuery } from "./register.js";
import type { Href } from "./ui-href.js";

/**
 * What an address is built from: the path's own parameters and the query in one object, a name the
 * path takes belonging to the path. Required ones are those the path needs and those a registered
 * route requires of its query.
 */
type HrefValues<Path extends string> = Omit<RouteQuery<Path>, keyof RouteParams<Path>> &
  RouteParams<Path>;

type HrefArguments<Path extends string> =
  {} extends HrefValues<Path>
    ? [values?: HrefValues<Path>, options?: HrefOptions]
    : [values: HrefValues<Path>, options?: HrefOptions];

const encode = (value: string | number) => encodeURIComponent(String(value));

function addQuery(search: URLSearchParams, query: object | undefined): void {
  for (const [name, value] of Object.entries(query ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) {
        search.append(name, String(item));
      }
    }
  }
}

function queryStart(address: string): number {
  for (let index = 0; index < address.length; index++) {
    if (address[index] !== "?") {
      continue;
    }
    const segment = address.slice(address.lastIndexOf("/", index - 1) + 1, index);
    const next = address[index + 1];
    if (
      (segment.startsWith(":") || segment.startsWith("*")) &&
      (!next || next === "/" || next === "?")
    ) {
      continue;
    }
    return index;
  }
  return -1;
}

/**
 * Builds an address from a route path, as a page or layout declares it: `href("/users/:id",
 * { id: 7, tab: "posts" })` is `/users/7?tab=posts`. A value whose name the path takes fills the
 * path, and the others make the query, as `urlcat` does. Registered paths are suggested and their
 * values checked; a missing required path parameter throws.
 */
export function href<const Path extends RoutePath>(
  path: Path,
  ...[values, options]: HrefArguments<NoInfer<Path>>
): Href {
  const hashIndex = path.indexOf("#");
  const address = hashIndex < 0 ? path : path.slice(0, hashIndex);
  const originalHash = hashIndex < 0 ? "" : path.slice(hashIndex);
  const queryIndex = queryStart(address);
  if ((!path.startsWith("/") || queryIndex >= 0) && values === undefined && options === undefined) {
    return String(path) as Href;
  }
  const pathname = queryIndex < 0 ? address : address.slice(0, queryIndex);
  const given = (values ?? {}) as Readonly<Record<string, unknown>>;
  const taken = new Set<string>();
  const [first = "", ...parts] = pathname.split("/");
  const segments: string[] = [first];
  for (const segment of parts) {
    if (!segment.startsWith(":") && !segment.startsWith("*")) {
      segments.push(segment);
      continue;
    }
    const optional = segment.endsWith("?");
    const name = segment.slice(1, optional ? -1 : undefined);
    const value = given[name] as string | number | undefined;
    taken.add(name);
    if (value === undefined) {
      if (optional) {
        continue;
      }
      throw new TypeError(`href(${JSON.stringify(path)}) needs the parameter "${name}"`);
    }
    segments.push(
      segment.startsWith("*") ? String(value).split("/").map(encode).join("/") : encode(value),
    );
  }
  const search = new URLSearchParams(queryIndex < 0 ? "" : address.slice(queryIndex + 1));
  addQuery(search, Object.fromEntries(Object.entries(given).filter(([name]) => !taken.has(name))));
  const query = search.size > 0 ? `?${search}` : "";
  let hash = originalHash;
  if (options?.hash !== undefined) {
    hash = options.hash ? `#${options.hash}` : "";
  }
  return `${segments.join("/")}${query}${hash}` as Href;
}
