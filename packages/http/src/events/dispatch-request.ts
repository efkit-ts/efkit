import { Cause, Context, Effect, Scope } from "effect";
import { HttpRouter, HttpServerError, HttpServerRequest } from "effect/http";
import { HttpRequestHandler } from "./request-handler.js";
import { HttpResponseMiddleware } from "../middleware/response.js";
import { requireResponse } from "../routing/require-response.js";
import type { ModuleClass } from "@effex/core/contracts";
import type { EventBus, EventKey, Route } from "@effex/events";
import type { HttpServerResponse } from "effect/http";
import type { RequestDispatchContext } from "./request-handler.js";

type HttpApp = Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown>;

function fallbackRequest(bus: EventBus, options: { source: string; module: ModuleClass }) {
  const response = new HttpResponseMiddleware();
  const envelope: Pick<Route, "before" | "after"> = {
    before: [{ name: "request", hooks: [] }],
    after: [{ name: "response", hooks: [response.validate.bind(response)] }],
  };
  const dispatch = bus.prepareEvent<RequestDispatchContext>(
    Symbol("Request"),
    { ...envelope, handler: new HttpRequestHandler() },
    options,
  );
  return { envelope, dispatch };
}

export function dispatchRequest(bus: EventBus, root: ModuleClass, event: EventKey | undefined) {
  const options = { source: "http", module: root };
  const { envelope, dispatch } =
    event === undefined
      ? fallbackRequest(bus, options)
      : {
          envelope: event,
          dispatch: bus.prepareContextDispatch<RequestDispatchContext>(event, options, "owned"),
        };
  const run = (handler: HttpApp, request: HttpServerRequest.HttpServerRequest) =>
    Effect.contextWith((context: Context.Context<Scope.Scope>) => {
      const scope = Context.get(context, Scope.Scope);
      return Effect.flatMap(
        dispatch((store) => ({
          input: request,
          request,
          // Router registrars, static routes and capability endpoints keep the host lifetime.
          dispatch: Scope.provide(handler, scope),
          store,
          result: undefined,
        })),
        requireResponse,
      );
    });
  const withMisses = <E, R>(routing: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
    Effect.catchCause(routing, (cause) => {
      const reason = cause.reasons.length === 1 ? cause.reasons[0] : undefined;
      const failure = Effect.failCause(cause);
      if (
        !reason ||
        !Cause.isFailReason(reason) ||
        !HttpServerError.isHttpServerError(reason.error)
      ) {
        return failure;
      }
      const error = reason.error.reason;
      if (error._tag !== "RouteNotFound") {
        return failure;
      }
      // Only a router miss lacks a matched context. Don't redispatch application failures.
      return Effect.withFiber((fiber) =>
        Context.getOrUndefined(fiber.context, HttpRouter.RouteContext) === undefined
          ? run(failure, error.request)
          : failure,
      );
    });
  return { envelope, run, withMisses };
}
