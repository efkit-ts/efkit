import type { Any as AnyRoute } from "effect/ui/Route";
import type { UiView } from "../types/ui.js";
import type { RouteOptions } from "./register.js";
import type { CurrentOptions, Route, Router } from "./ui-router.js";
import { isCurrent } from "./is-current.js";

/** The router a page reads while the server renders it: where the request is, and no way to move. */
export function serverRouter(view: UiView): Router<Route> {
  const { context, params, search } = (view.slotted?.page ?? view.page!).props;
  const url = new URL(context.url);
  const moves = () => {
    throw new Error("The server renders one page: navigate from an event handler in the browser");
  };
  return {
    url,
    route:
      view.route === undefined
        ? undefined
        : {
            path: view.route,
            pathname: url.pathname,
            params,
            search: search ?? {},
          },
    isCurrent: (path: string | AnyRoute, options?: RouteOptions<string> & CurrentOptions) =>
      isCurrent(url.pathname, path, options),
    navigate: moves,
    refresh: moves,
    back: moves,
    forward: moves,
  };
}
