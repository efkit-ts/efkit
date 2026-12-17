import type { Route, Router } from "@efkit/ui-platform/router";
import type { Any as AnyRoute } from "effect/ui/Route";
import { RouterContext } from "../services/ui-router-context.js";

/**
 * The router of the page a component is rendered in. On the server it reports the request and
 * cannot move; in the browser it also navigates, and its `url` and `route` are reactive. Its
 * `route` is the union of the routes the application registered, so `route.path` narrows
 * `route.params` and `route.search` to what that route decodes. Name one route to skip the
 * narrowing: `useRouter<typeof AppRoute.routes.Dashboard>()` or `useRouter<"/users/:id">()`.
 */
export function useRouter(): Router;
export function useRouter<R extends AnyRoute | string>(): Router<Route<R>>;
export function useRouter(): Router<Route> {
  return RouterContext.get();
}
