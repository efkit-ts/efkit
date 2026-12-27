import type { Route, Router } from "@efkit/ui-platform/router";
import type { Any as AnyRoute } from "effect/ui/Route";
import { hookRuntime } from "../hooks.js";
import { RouterController } from "../services/router-controller.js";

/**
 * The router of the page a component is rendered in. On the server it reports the request and
 * cannot move; in the browser it also navigates, and a component that reads it renders again when
 * the address or the shown route changes.
 */
export function useRouter(): Router;
export function useRouter<R extends AnyRoute | string>(): Router<Route<R>>;
export function useRouter(): Router<Route> {
  const controller = hookRuntime.controller((host, context) => new RouterController(host, context));
  return controller.configure();
}
