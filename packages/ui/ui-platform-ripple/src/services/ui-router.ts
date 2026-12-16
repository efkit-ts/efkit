import type { Href, PathParams } from "@efkit/ui-platform/router";
import type { Schema } from "effect";
import type { Any as AnyRoute, ParamFields, SearchFields, Union } from "effect/ui/Route";
import type { RegisteredRoute } from "../router/register.js";

/** What a route's parameters decode to: the strings of a path, or what an `effect/ui` Route's Schemas decode. */
type RouteParams<R extends AnyRoute | string> = AnyRoute extends R
  ? Readonly<Record<string, string>>
  : R extends string
    ? { readonly [Name in keyof PathParams<R>]: string }
    : R extends AnyRoute
      ? Schema.Struct.Type<ParamFields<R>>
      : never;

/** What a route's query decodes to: an `effect/ui` Route's Schemas decode it, a path has no Schemas. */
type RouteSearch<R extends AnyRoute | string> = AnyRoute extends R
  ? Readonly<Record<string, unknown>>
  : R extends AnyRoute
    ? Schema.Struct.Type<SearchFields<R>>
    : Readonly<Record<string, unknown>>;

/**
 * The route of a page, as the page declared it, and what it parsed from the address. Name an
 * `effect/ui` Route (`Route<typeof AppRoute.routes.Dashboard>`) or a path (`Route<"/users/:id">`)
 * and `path`, `params` and `search` are typed from it; without one they are loose.
 */
export interface Route<R extends AnyRoute | string = AnyRoute> {
  /** The route as declared: `/users/:id?`. */
  readonly path: AnyRoute extends R ? string : R extends AnyRoute ? R["path"] : R;
  /** The address it matched: `/users/42`. */
  readonly pathname: string;
  /** The route's parameters: `{ id: "42" }`, or what its Schemas decode. */
  readonly params: RouteParams<R>;
  /** The query as the route's Schemas decode it. */
  readonly search: RouteSearch<R>;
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

/**
 * The browser's router: where the page is, and the ways to move it. `Current` is the route of the
 * page shown: by default every route the application registered (see `Register`), a union that
 * narrows by `path`.
 */
export interface Router<Current = RegisteredRoute> {
  /** The address the page shows. Reactive: a component that reads it updates when it changes. */
  readonly url: URL;
  /** The route of the page shown, with the values it parsed; absent on an error page. Reactive. */
  readonly route: Current | undefined;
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
