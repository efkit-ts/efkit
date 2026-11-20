import { Middleware, OnStage } from "@effex/events";
import { HttpServerResponse } from "effect/http";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";
import type { LifecycleContext } from "@effex/core/contracts";

@Middleware()
export class HttpResponseMiddleware {
  @OnStage(HttpRequestLifecycle, "response", { priority: -Number.MAX_VALUE })
  validate(context: LifecycleContext) {
    if (!HttpServerResponse.isHttpServerResponse(context.result)) {
      throw new TypeError("HTTP response stage must return an HttpServerResponse");
    }
  }
}
