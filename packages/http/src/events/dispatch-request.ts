import { Effect, Scope } from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpRequestHandler } from "./request-handler.js";
import { HttpResponseMiddleware } from "../middleware/response.js";
import type { ModuleClass } from "@effex/core/contracts";
import type { EventBus, EventKey } from "@effex/events";
import type { RequestDispatchContext } from "./request-handler.js";

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

export function dispatchRequest(bus: EventBus, root: ModuleClass, event?: EventKey) {
  const response = new HttpResponseMiddleware();
  const dispatch = event
    ? bus.prepareContextDispatch<RequestDispatchContext>(event, { source: "http", module: root })
    : bus.prepareEvent<RequestDispatchContext>(
        Symbol("Request"),
        {
          handler: new HttpRequestHandler(),
          owner: root,
          before: [
            { name: "request", hooks: [] },
            { name: "parse", hooks: [] },
          ],
          after: [{ name: "response", hooks: [response.validate.bind(response)] }],
        },
        { source: "http", module: root },
      );
  return Effect.fnUntraced(function* (routing: HttpApp) {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const scope = yield* Scope.Scope;
    const result = yield* dispatch((store) => ({
      input: request,
      request,
      // Manual routes and capability endpoints retain the host request scope.
      dispatch: Effect.provideService(routing, Scope.Scope, scope),
      store,
      result: undefined,
    }));
    if (!HttpServerResponse.isHttpServerResponse(result)) {
      // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      return yield* Effect.fail(new TypeError("HTTP request must return an HttpServerResponse"));
    }
    return result;
  });
}
