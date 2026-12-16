import type { HrefOptions } from "./href-options.js";
import type { RouteParams, RoutePath, RouteQuery } from "./register.js";
import type { Href } from "./ui-href.js";

type HrefSettings<Path extends string> = Omit<HrefOptions, "query"> &
  ({} extends NonNullable<RouteQuery<Path>>
    ? { query?: RouteQuery<Path> }
    : { query: RouteQuery<Path> });

type HrefArguments<Path extends string> = [keyof RouteParams<Path>] extends [never]
  ? {} extends HrefSettings<Path>
    ? [params?: undefined, options?: HrefSettings<Path>]
    : [params: undefined, options: HrefSettings<Path>]
  : {} extends RouteParams<Path>
    ? {} extends HrefSettings<Path>
      ? [params?: RouteParams<Path>, options?: HrefSettings<Path>]
      : [params: RouteParams<Path> | undefined, options: HrefSettings<Path>]
    : {} extends HrefSettings<Path>
      ? [params: RouteParams<Path>, options?: HrefSettings<Path>]
      : [params: RouteParams<Path>, options: HrefSettings<Path>];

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
 * { id: 7 }, { query: { tab: "posts" } })` is `/users/7?tab=posts`. Registered paths are
 * suggested and their parameters checked; a missing required path parameter throws.
 */
export function href<const Path extends RoutePath>(
  path: Path,
  ...[params, options]: HrefArguments<NoInfer<Path>>
): Href {
  const hashIndex = path.indexOf("#");
  const address = hashIndex < 0 ? path : path.slice(0, hashIndex);
  const originalHash = hashIndex < 0 ? "" : path.slice(hashIndex);
  const queryIndex = queryStart(address);
  if ((!path.startsWith("/") || queryIndex >= 0) && params === undefined && options === undefined) {
    return String(path) as Href;
  }
  const pathname = queryIndex < 0 ? address : address.slice(0, queryIndex);
  const values = (params ?? {}) as Readonly<Record<string, string | number | undefined>>;
  const [first = "", ...parts] = pathname.split("/");
  const segments: string[] = [first];
  for (const segment of parts) {
    if (!segment.startsWith(":") && !segment.startsWith("*")) {
      segments.push(segment);
      continue;
    }
    const optional = segment.endsWith("?");
    const name = segment.slice(1, optional ? -1 : undefined);
    const value = values[name];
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
  addQuery(search, options?.query);
  const query = search.size > 0 ? `?${search}` : "";
  const hash = options?.hash === undefined ? originalHash : options.hash ? `#${options.hash}` : "";
  return `${segments.join("/")}${query}${hash}` as Href;
}
