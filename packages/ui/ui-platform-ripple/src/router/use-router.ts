import type { Any as AnyRoute } from "effect/ui/Route";
import type { Router } from "../services/ui-router.js";
import { RouterContext } from "../services/ui-router-context.js";

/**
 * The router of the page a component is rendered in. On the server it reports the request and
 * cannot move; in the browser it also navigates, and its `url` and `route` are reactive. Name the
 * page's `effect/ui` Route to read its `route.params` and `route.search` as the Schemas decode them:
 * `useRouter<typeof AppRoute.routes.Dashboard>()`.
 */
export function useRouter<R extends AnyRoute = AnyRoute>(): Router<R> {
  return RouterContext.get() as unknown as Router<R>;
}
