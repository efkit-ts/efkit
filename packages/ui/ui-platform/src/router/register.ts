import type { Schema } from "effect";
import type { Any as AnyRoute, ParamFields, SearchFields } from "effect/ui/Route";
import type { HrefQuery } from "./href-options.js";
import type { PathParams } from "./ui-path-params.js";

/**
 * What an application tells the router about its routes, by declaration merging in a `.d.ts` file
 * of its own (`@efkit/vite` writes it as `src/routes.gen.ts`):
 *
 * ```ts
 * declare module "@efkit/ui-platform/router" {
 *   interface Register {
 *     readonly routes: readonly ["/", typeof AppRoute.routes.Dashboard];
 *   }
 * }
 * ```
 *
 * `routes` lists each route as its path, or as its `effect/ui` Route when a page declares one.
 */
export interface Register {}

type Entry<Registry> = Registry extends { readonly routes: readonly (infer R)[] } ? R : never;
type PathOf<R> = R extends string ? R : R extends AnyRoute ? R["path"] : never;
type ForPath<P extends string, Registry> = Extract<Entry<Registry>, { readonly path: P }>;
type Paths<Registry> = PathOf<Entry<Registry>>;
type PathInput<Registry> = Paths<Registry> | (string & {});
type QueryFields<Fields> = {
  readonly [K in keyof Fields]: Fields[K] & NonNullable<HrefQuery>[string];
};

/** Registered route paths, while allowing addresses not known to the application. */
export type RoutePath = PathInput<Register>;

export type RouteParams<P extends string, Registry = Register> = string extends P
  ? Record<string, any>
  : [Entry<Registry>] extends [never]
    ? PathParams<P>
    : P extends Paths<Registry>
      ? [ForPath<P, Registry>] extends [never]
        ? PathParams<P>
        : Schema.Struct.Encoded<ParamFields<ForPath<P, Registry>>> & PathParams<P>
      : Record<string, any>;

export type RouteQuery<P extends string, Registry = Register> = string extends P
  ? Record<string, any>
  : [ForPath<P, Registry>] extends [never]
    ? P extends Paths<Registry> | ([Entry<Registry>] extends [never] ? string : never)
      ? HrefQuery
      : Record<string, any>
    : QueryFields<Schema.Struct.Encoded<SearchFields<ForPath<P, Registry>>>>;

export type RouteOptions<P extends string, Registry = Register> = {
  readonly hash?: string;
} & ({} extends NonNullable<RouteQuery<P, Registry>>
  ? { readonly query?: RouteQuery<P, Registry> }
  : { readonly query: RouteQuery<P, Registry> }) &
  (P extends Paths<Registry>
    ? [keyof RouteParams<P, Registry>] extends [never]
      ? { readonly params?: never }
      : { readonly params: RouteParams<P, Registry> }
    : { readonly params?: RouteParams<P, Registry> });
