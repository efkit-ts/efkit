import type { ModuleClass } from "@efkit/core/contracts";
import { metadata } from "@efkit/core/extension";
import type { ErrorMatcher } from "../lib/error-match.js";
import type { UiComponent, UiComponentConstructor } from "../types/ui.js";
import { parseErrorMatcher } from "../lib/error-match.js";
import { metadataTokens } from "../services/ui-metadata.js";

/**
 * Records a page for a failure on the application's root module:
 * `@ErrorPage(NotFound, 404)`, `@ErrorPage(ServerError, "5xx")`, `@ErrorPage(Forbidden,
 * ForbiddenError, { status: 403 })`, or `@ErrorPage(Unexpected)` for any other failure. The page
 * renders inside the layouts whose path is a prefix of the request's, with `status`, and only
 * for a request that asks for HTML; a server action's keeps its plain response.
 *
 * The most specific declaration answers: a status, then an error class, then a range, then any;
 * among equals, the one written first. A failure that no declaration matches keeps its plain
 * response. `status` is the response's; omitted, it is the failure's own, or 500.
 */
export function declareErrorPage(
  component: UiComponent | UiComponentConstructor,
  matcher?: ErrorMatcher,
  options: { readonly status?: number } = {},
): (target: ModuleClass) => void {
  const match = parseErrorMatcher(matcher);
  if (
    options.status !== undefined &&
    (!Number.isInteger(options.status) || options.status < 400 || options.status > 599)
  ) {
    throw new TypeError("@ErrorPage takes an error status, 400 to 599");
  }
  return (target) => {
    // Class decorators run bottom up, so each prepends and the array reads as the source does.
    metadata.add(
      metadataTokens.errorPages,
      target,
      Object.freeze({
        component: component as UiComponent,
        match,
        status: options.status ?? undefined,
      }),
      true,
    );
  };
}
