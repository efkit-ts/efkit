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
