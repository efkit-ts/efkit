import type { HttpEventContext } from "@efkit/http";
import { Post } from "@efkit/http";
import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { refreshHeader } from "../lib/refresh-header.js";
import { refreshScope } from "../lib/refresh-scope.js";
import { sameOrigin } from "../lib/same-origin.js";
import { actionsPath } from "../lib/ui-actions-path.js";
import { pageHeader } from "../lib/ui-page-header.js";
import { UiPlatform } from "./ui-platform.js";
import { UiServer } from "./ui-server.js";

/**
 * The route of the runtime's server actions, registered by `@UseUi` beside the pages. The
 * runtime resolves the id and decodes the body; the action runs in the environment of the page
 * the browser names, and a runtime without server actions is not found.
 */
export class UiActionsHandler {
  handle(
    context: HttpEventContext,
  ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown> {
    return Effect.gen(function* () {
      const request = yield* HttpServerRequest.toWeb(context.request);
      if (!sameOrigin(request)) {
        return HttpServerResponse.empty({ status: 403 });
      }
      const platform = yield* Effect.service(UiPlatform);
      const params = (yield* HttpRouter.params) as Record<string, string>;
      const hash = params.hash;
      if (!platform.call || hash === undefined) {
        return HttpServerResponse.empty({ status: 404 });
      }
      const page = request.headers.get(pageHeader);
      const server = page ? yield* Effect.service(UiServer) : undefined;
      // An action may ask for the page to refresh (`refresh`); its answer then says so.
      const refresh = { requested: false };
      const environment = server
        ? yield* server
            .scope(new URL(page!, "http://localhost").pathname)
            .pipe(Effect.provideService(refreshScope, refresh))
        : undefined;
      const response = yield* Effect.promise(() => platform.call!(hash, request, environment));
      const answer = HttpServerResponse.setHeader(
        HttpServerResponse.fromWeb(response),
        "cache-control",
        "private, no-store",
      );
      return refresh.requested ? HttpServerResponse.setHeader(answer, refreshHeader, "1") : answer;
    });
  }
}

Post(`${actionsPath}:hash`)(UiActionsHandler);
