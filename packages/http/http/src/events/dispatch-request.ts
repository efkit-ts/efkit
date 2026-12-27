import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, EventKey, Route } from "@efkit/events";
import type * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerError from "effect/http/HttpServerError";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Scope from "effect/Scope";
import type { RequestDispatchContext } from "./request-handler.js";
import { HttpResponseMiddleware } from "../middleware/response.js";
import { requireResponse } from "../routing/require-response.js";
import { unreadBody } from "../routing/unread-body.js";
import { requestScope } from "../services/request-scope.js";
import { HttpRequestHandler } from "./request-handler.js";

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
    Effect.withFiber((fiber) => {
      unreadBody.appendUnreadClose(fiber.context, request);
      const scope = Context.getUnsafe(fiber.context, Scope.Scope);
      requestScope.set(request, scope);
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
