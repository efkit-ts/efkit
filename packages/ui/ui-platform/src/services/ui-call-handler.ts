import type { HttpEventContext } from "@efkit/http";
import { Post } from "@efkit/http";
import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { refreshHeader } from "../lib/refresh-header.js";
import { refreshScope } from "../lib/refresh-scope.js";
import { sameOrigin } from "../lib/same-origin.js";
import { callsPath } from "../lib/ui-calls-path.js";
import { UiServer } from "./ui-server.js";

/**
 * The route of the actions `@UseUi` lists: a same-origin POST of the input as JSON, answered with
 * the handler's value as JSON. The handler runs as an event of the module that lists it, so its
 * Schema validates the input and its middleware and scope apply; an action may ask for the page
 * to refresh (`refresh`), and its answer then says so.
 */
export class UiCallHandler {
  handle(
    context: HttpEventContext,
  ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown> {
    return Effect.gen(function* () {
      const request = yield* HttpServerRequest.toWeb(context.request);
      if (!sameOrigin(request)) {
        return HttpServerResponse.empty({ status: 403 });
      }
      const { name } = (yield* HttpRouter.params) as { name?: string };
      const server = yield* Effect.service(UiServer);
      if (name === undefined || !server.hasAction(name)) {
        return HttpServerResponse.empty({ status: 404 });
      }
      const text = yield* Effect.promise(() => request.text());
      const input = yield* Effect.try({
        try: () => (text === "" ? undefined : JSON.parse(text)),
        catch: () => HttpServerResponse.empty({ status: 400 }),
      }).pipe(Effect.catch((bad) => Effect.succeed(bad)));
      if (HttpServerResponse.isHttpServerResponse(input)) {
        return input;
      }
      const refresh = { requested: false };
      const services = yield* Effect.context<never>();
      // The action runs in a fiber started inside the scope, so `refresh` finds it.
      const exit = yield* Effect.promise(() =>
        refreshScope.run(refresh, () =>
          Effect.runPromiseExit(
            Effect.provideContext(
              server.act(name, input) as Effect.Effect<unknown, unknown>,
              services,
            ),
          ),
        ),
      );
      const result = yield* exit;
      const answer = HttpServerResponse.jsonUnsafe(result ?? null);
      return refresh.requested ? HttpServerResponse.setHeader(answer, refreshHeader, "1") : answer;
    });
  }
}

Post(`${callsPath}:name`)(UiCallHandler);
