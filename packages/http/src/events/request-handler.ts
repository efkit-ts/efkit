import { On, UseMiddleware } from "@effex/events";
import { HttpResponseMiddleware } from "../middleware/response.js";
import { HttpMiddlewareId } from "../middleware/ids.js";
import type { Effect } from "effect";
import type { HttpServerResponse } from "effect/http";
import type { RequestContext } from "../types/context.js";

export interface RequestDispatchContext extends RequestContext {
  readonly dispatch: Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown>;
}

@On(Symbol("Request"))
@UseMiddleware(HttpResponseMiddleware, undefined, { id: HttpMiddlewareId.response })
export class HttpRequestHandler {
  handle(context: RequestDispatchContext) {
    return context.dispatch;
  }
}
