import type { LifecycleContext } from "@efkit/core/contracts";
import { EventPriority, Middleware, OnStage } from "@efkit/events";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";

@Middleware()
export class HttpResponseMiddleware {
  @OnStage(HttpRequestLifecycle, "response", { priority: EventPriority.LAST })
  validate(context: LifecycleContext) {
    if (!HttpServerResponse.isHttpServerResponse(context.result)) {
      throw new TypeError("HTTP response stage must return an HttpServerResponse");
    }
  }
}
