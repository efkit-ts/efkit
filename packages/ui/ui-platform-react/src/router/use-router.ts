import type { Route, Router } from "@efkit/ui-platform/router";
import type { Any as AnyRoute } from "effect/ui/Route";
import { useContext, useSyncExternalStore } from "react";
import { RouterContext } from "../services/router-context.js";

/**
 * The router of the page a component is rendered in. On the server it reports the request and
 * cannot move; in the browser it also navigates, and a component that calls it renders again when
 * the address or the shown route changes. Its `route` is the union of the routes the application
 * registered, so `route.path` narrows `route.params` and `route.search` to what that route
 * decodes. Name one route to skip the narrowing: `useRouter<typeof AppRoute.routes.Dashboard>()`
 * or `useRouter<"/users/:id">()`.
 */
export function useRouter(): Router;
export function useRouter<R extends AnyRoute | string>(): Router<Route<R>>;
export function useRouter(): Router<Route> {
  const host = useContext(RouterContext);
  if (!host) {
    throw new Error("useRouter reads the router of its page: render the component through Efkit");
  }
  // The address and the shown route live in cells: reading one here renders again when it changes.
  useSyncExternalStore(host.cells.subscribe, host.cells.revision, host.cells.revision);
  return host.router;
}
