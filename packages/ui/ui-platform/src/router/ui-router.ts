import type { Schema } from "effect";
import type { Any as AnyRoute, ParamFields, SearchFields, Union } from "effect/ui/Route";
import type { Register, RouteOptions, RoutePath } from "./register.js";
import type { Href } from "./ui-href.js";
import type { PathParams } from "./ui-path-params.js";

type PathsOf<Registry> = Registry extends { readonly routes: readonly (infer Entry)[] }
  ? Entry extends string
    ? Entry
    : Entry extends AnyRoute
      ? Entry["path"]
      : never
  : string;

type StringRouteParams<Path extends string, Registry> =
  Path extends PathsOf<Registry> ? { readonly [Name in keyof PathParams<Path>]: string } : any;

type StringRouteSearch<Path extends string, Registry> =
  Path extends PathsOf<Registry> ? Readonly<Record<string, unknown>> : any;

/** What a route's parameters decode to: the strings of a path, or what an `effect/ui` Route's Schemas decode. */
type RouteParams<R extends AnyRoute | string, Registry> = AnyRoute extends R
  ? Readonly<Record<string, string>>
  : R extends string
    ? StringRouteParams<R, Registry>
    : R extends AnyRoute
      ? Schema.Struct.Type<ParamFields<R>>
      : never;

/** What a route's query decodes to: an `effect/ui` Route's Schemas decode it, a path has no Schemas. */
type RouteSearch<R extends AnyRoute | string, Registry> = AnyRoute extends R
  ? Readonly<Record<string, unknown>>
  : R extends string
    ? StringRouteSearch<R, Registry>
    : R extends AnyRoute
      ? Schema.Struct.Type<SearchFields<R>>
      : never;

/**
 * The route of a page, as the page declared it, and what it parsed from the address. Name an
 * `effect/ui` Route (`Route<typeof AppRoute.routes.Dashboard>`) or a path (`Route<"/users/:id">`)
 * and `path`, `params` and `search` are typed from it; without one they are loose.
 */
export interface Route<R extends AnyRoute | string = AnyRoute, Registry = Register> {
  /** The route as declared: `/users/:id?`. */
  readonly path: AnyRoute extends R ? string : R extends AnyRoute ? R["path"] : R;
  /** The address it matched: `/users/42`. */
  readonly pathname: string;
  /** The route's parameters: `{ id: "42" }`, or what its Schemas decode. */
  readonly params: RouteParams<R, Registry>;
  /** The query as the route's Schemas decode it. */
  readonly search: RouteSearch<R, Registry>;
}

/** The routes of a registry as one union of `Route`s that narrows by `path`; loose when none is registered. */
export type RouteOf<Registry> = Registry extends { readonly routes: readonly (infer Entry)[] }
  ? Entry extends AnyRoute | string
    ? Route<Entry, Registry>
    : never
  : Route;

/** Every route the application registered. */
export type RegisteredRoute = RouteOf<Register>;

/** How a navigation changes the history. */
export interface NavigateOptions {
  /** Replaces the current entry instead of adding one. */
  readonly replace?: boolean;
}

export interface CurrentOptions {
  /** Current only at the address or route itself, not under it. */
  readonly exact?: boolean;
}

/** What follows a route constructor: its argument, as the constructor takes it, and the options. */
type NavigateArguments<In> = {} extends In
  ? [args?: In, options?: NavigateOptions]
  : [args: In, options?: NavigateOptions];

type TargetArguments<Path extends string, Options = RouteOptions<Path>> = {} extends Options
  ? [options?: Options]
  : [options: Options];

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
   * Whether the page is at a path or under it (the root only at itself); with `exact`, only at
   * it. An `effect/ui` Route is current wherever its path matches, or with `exact`, where the
   * whole address does.
   * Reactive.
   */
  isCurrent(route: Href | AnyRoute, options?: CurrentOptions): boolean;
  isCurrent<const Path extends RoutePath>(
    path: Path,
    ...options: TargetArguments<
      NoInfer<Path>,
      Omit<RouteOptions<NoInfer<Path>>, "query" | "hash"> & CurrentOptions
    >
  ): boolean;
  /**
   * Moves to a registered path with its parameters, an arbitrary address, or a constructor of an
   * `effect/ui` Route union with the argument it takes.
   * A page of this application is fetched and swapped in with the layouts it shares kept mounted;
   * anything else, such as an error page, is a full load. Resolves once the page has changed.
   */
  navigate(href: Href, options?: NavigateOptions): Promise<void>;
  navigate<const Path extends RoutePath>(
    path: Path,
    ...options: TargetArguments<NoInfer<Path>, RouteOptions<NoInfer<Path>> & NavigateOptions>
  ): Promise<void>;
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
