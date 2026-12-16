import type { HrefOptions } from "./href-options.js";
import type { Href } from "./ui-href.js";
import type { PathParams } from "./ui-path-params.js";

type HrefArguments<Path extends string> = [keyof PathParams<Path>] extends [never]
  ? [params?: undefined, options?: HrefOptions]
  : {} extends PathParams<Path>
    ? [params?: PathParams<Path>, options?: HrefOptions]
    : [params: PathParams<Path>, options?: HrefOptions];

const encode = (value: string | number) => encodeURIComponent(String(value));

/**
 * Builds an address from a route path, as a page or layout declares it: `href("/users/:id",
 * { id: 7 }, { query: { tab: "posts" } })` is `/users/7?tab=posts`. The parameters are typed
 * from the literal path, and a missing required one throws.
 */
export function href<const Path extends string>(
  path: Path,
  ...[params, options]: HrefArguments<Path>
): Href {
  const values = (params ?? {}) as Readonly<Record<string, string | number | undefined>>;
  const segments: string[] = [];
  for (const segment of path.split("/").slice(1)) {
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
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(options?.query ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) {
        search.append(name, String(item));
      }
    }
  }
  const query = search.size > 0 ? `?${search}` : "";
  const hash = options?.hash ? `#${options.hash}` : "";
  return `/${segments.join("/")}${query}${hash}` as Href;
}
