import type { Any as AnyRoute } from "effect/ui/Route";
import type { Route } from "../services/ui-router.js";

/**
 * What an application tells the router about its routes, by declaration merging in a `.d.ts` file
 * of its own (`@efkit/vite` writes it as `src/routes.gen.ts`):
 *
 * ```ts
 * declare module "@efkit/ui-platform-ripple/router" {
 *   interface Register {
 *     readonly routes: readonly ["/", typeof AppRoute.routes.Dashboard];
 *   }
 * }
 * ```
 *
 * `routes` lists each route as its path, or as its `effect/ui` Route when a page declares one.
 */
export interface Register {}

/** The routes of a registry as one union of `Route`s that narrows by `path`; loose when none is registered. */
export type RouteOf<Registry> = Registry extends { readonly routes: readonly (infer Entry)[] }
  ? Entry extends AnyRoute | string
    ? Route<Entry, Registry>
    : never
  : Route;

/** Every route the application registered. */
export type RegisteredRoute = RouteOf<Register>;
