import type { Any } from "effect/ui/Route";
import { Option } from "effect";
import { Route } from "effect/ui";

/** The union of one route, built once: its parser applies the route's Schemas and rules. */
const unions = new WeakMap<Any, { readonly parse: (url: string) => Option.Option<unknown> }>();

/**
 * What an `effect/ui` `Route` decodes from a request's path and query: the typed params and
 * search, or `None` when a param fails its Schema or a required search field does.
 */
export function decodeRoute(
  route: Any,
  pathAndSearch: string,
): Option.Option<{
  readonly params: Readonly<Record<string, unknown>>;
  readonly search: Readonly<Record<string, unknown>>;
}> {
  let union = unions.get(route);
  if (!union) {
    union = Route.union({ page: route });
    unions.set(route, union);
  }
  return Option.map(union.parse(pathAndSearch), (value) => ({
    params: (value as { params: Readonly<Record<string, unknown>> }).params,
    search: (value as { search: Readonly<Record<string, unknown>> }).search,
  }));
}
