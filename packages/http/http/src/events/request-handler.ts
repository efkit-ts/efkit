import type * as Effect from "effect/Effect";
import type * as HttpServerResponse from "effect/http/HttpServerResponse";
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
