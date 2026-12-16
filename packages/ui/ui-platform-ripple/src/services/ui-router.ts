import type { Href } from "@efkit/ui-platform/router";
import type { Schema } from "effect";
import type { Any as AnyRoute, ParamFields, SearchFields, Union } from "effect/ui/Route";

/**
 * The route of a page, as the page declared it, and what it parsed from the address. For an
 * `effect/ui` `Route` (`Route<typeof AppRoute.routes.Dashboard>`) `params` and `search` are what
 * its Schemas decode; for a route given as a path they are the strings of the path's params and
 * an empty `search`.
 */
export interface Route<R extends AnyRoute = AnyRoute> {
  /** The route as declared: `/users/:id?`. */
  readonly path: string;
  /** The address it matched: `/users/42`. */
  readonly pathname: string;
  /** The route's parameters: `{ id: "42" }`. */
  readonly params: AnyRoute extends R
    ? Readonly<Record<string, string>>
    : Schema.Struct.Type<ParamFields<R>>;
  /** The query as the route's Schemas decode it. */
  readonly search: AnyRoute extends R
    ? Readonly<Record<string, unknown>>
    : Schema.Struct.Type<SearchFields<R>>;
}

/** How a navigation changes the history. */
export interface NavigateOptions {
  /** Replaces the current entry instead of adding one. */
  readonly replace?: boolean;
}

/** What follows a route constructor: its argument, as the constructor takes it, and the options. */
type NavigateArguments<In> = {} extends In
  ? [args?: In, options?: NavigateOptions]
  : [args: In, options?: NavigateOptions];

/** The browser's router: where the page is, and the ways to move it. */
export interface Router<R extends AnyRoute = AnyRoute> {
  /** The address the page shows. Reactive: a component that reads it updates when it changes. */
  readonly url: URL;
  /** The route of the page shown, with the values it parsed; absent on an error page. Reactive. */
  readonly route: Route<R> | undefined;
  /**
   * Whether the page is at a route or under it, as a link to it is current (the root only at
   * itself). The route is an address built by `href`, or an `effect/ui` Route, which is current
   * wherever its path matches: `aria-current={router.isCurrent(AppRoute.routes.Users) ? "page" : undefined}`.
   * Reactive.
   */
  isCurrent(route: Href | AnyRoute): boolean;
  /**
   * Moves to a route, typed: an address built by `href("/users/:id", { id: 7 })`, or a constructor
   * of an `effect/ui` Route union with the argument it takes, `navigate(AppRoute.User, { params: { id: 7 } })`.
   * A page of this application is fetched and swapped in with the layouts it shares kept mounted;
   * anything else, such as an error page, is a full load. Resolves once the page has changed.
   */
  navigate(href: Href, options?: NavigateOptions): Promise<void>;
  navigate<In>(
    route: Union.Constructor<In, unknown>,
    ...rest: NavigateArguments<In>
  ): Promise<void>;
  /**
   * Fetches the page again, as the server renders it now: the page starts over, and a layout whose
   * data changed does too, while a layout whose data did not keeps its state. Resolves once done.
   */
  refresh(): Promise<void>;
  back(): void;
  forward(): void;
}
