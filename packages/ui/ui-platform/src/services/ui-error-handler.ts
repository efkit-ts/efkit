import type { ModuleClass } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import { SetMetadata, metadata } from "@efkit/core/extension";
import { eventMetadata } from "@efkit/events";
import { Effect } from "effect";
import { errorMatches } from "../lib/error-matches.js";
import { metadataTokens } from "./ui-metadata.js";
import { UiServer } from "./ui-server.js";

/**
 * The error handler of the pages `@ErrorPage` declares on a root module: it matches the failures
 * one of them answers, read when a failure arrives so the decorators may come in any order, and
 * writes that page. With none declared it matches nothing.
 */
export function uiErrorHandler(root: ModuleClass): HandlerClass {
  class UiErrorHandler {
    handle(context: unknown) {
      return Effect.flatMap(Effect.service(UiServer), (server) => server.error(root, context));
    }
  }
  const handler = UiErrorHandler as unknown as HandlerClass;
  SetMetadata(eventMetadata.errorMatch, {
    matches: (failure: unknown) =>
      (metadata.get(metadataTokens.errorPages, root) ?? []).some(({ match }) =>
        errorMatches(match, failure),
      ),
  })(handler);
  return handler;
}
