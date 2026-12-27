import type { ModuleClass } from "@efkit/core/contracts";
import { UseModule } from "@efkit/core";
import { EventModule } from "@efkit/events";
import type { ErrorMatcher } from "../lib/error-match.js";
import type { UiComponent, UiComponentConstructor } from "../types/ui.js";
import { uiErrorHandler } from "../services/ui-error-handler.js";
import { UiModule } from "../ui.module.js";
import { declareErrorPage } from "./declare-error-page.js";

const registered = new WeakSet<ModuleClass>();

/**
 * Declares a page for a failure on the application's root module: `@ErrorPage(NotFound, 404)`,
 * `@ErrorPage(ServerError, "5xx")`, `@ErrorPage(Forbidden, ForbiddenError, { status: 403 })`, or
 * `@ErrorPage(Unexpected)` for any other failure. The page renders inside the layouts whose path
 * is a prefix of the request's, with `status`, and only for a request that asks for HTML; a
 * server action's keeps its plain response. The root needs nothing else: the declaration
 * registers the error handler that answers for every module.
 *
 * The most specific declaration answers: a status, then an error class, then a range, then any;
 * among equals, the one written first. A failure that no declaration matches keeps its plain
 * response. `status` is the response's; omitted, it is the failure's own, or 500.
 */
export function ErrorPage(
  component: UiComponent | UiComponentConstructor,
  matcher?: ErrorMatcher,
  options: { readonly status?: number } = {},
): (target: ModuleClass) => void {
  const declare = declareErrorPage(component, matcher, options);
  return (target) => {
    declare(target);
    if (!registered.has(target)) {
      registered.add(target);
      UseModule(UiModule.configure({ prefix: "/", routes: [] }))(target);
      UseModule(EventModule.configure({ errorHandlers: [uiErrorHandler(target)] }), {
        shared: true,
      })(target);
    }
  };
}
