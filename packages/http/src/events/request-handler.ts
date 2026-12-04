import type { Effect } from "effect";
import type { HttpServerResponse } from "effect/http";
import { UseMiddleware } from "@efkit/events";
import type { RequestContext } from "../types/context.js";
import { HttpMiddlewareId } from "../middleware/ids.js";
import { HttpResponseMiddleware } from "../middleware/response.js";

export interface RequestDispatchContext extends RequestContext {
  readonly dispatch: Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown>;
}

@UseMiddleware(HttpResponseMiddleware, undefined, { id: HttpMiddlewareId.response })
export class HttpRequestHandler {
  handle(context: RequestDispatchContext) {
    return context.dispatch;
  }
}
