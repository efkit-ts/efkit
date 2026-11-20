import { Middleware, OnStage } from "@effex/events";
import { decode } from "@effex/schema";
import { Effect } from "effect";
import { HttpRouter, HttpServerRequest } from "effect/http";
import { readBody } from "../payload/read-body.js";
import { bodySchema } from "../payload/body-schema.js";
import { HttpRouteLifecycle } from "../events/route-lifecycle.js";
import type { HttpEventContext } from "../types/context.js";
import type { HttpPayloadOptions } from "../types/payload.js";

@Middleware()
export class HttpPayloadMiddleware {
  @OnStage(HttpRouteLifecycle, "validate")
  validate(context: HttpEventContext, options: HttpPayloadOptions) {
    return Effect.gen(function* () {
      const payload: {
        path?: unknown;
        query?: unknown;
        header?: unknown;
        body?: unknown;
      } = {};
      if (options.path) {
        payload.path = yield* decode(options.path)(yield* HttpRouter.params);
      }
      if (options.query) {
        payload.query = yield* decode(options.query)(yield* HttpServerRequest.ParsedSearchParams);
      }
      if (options.header) {
        payload.header = yield* decode(options.header)(context.request.headers);
      }
      if (options.body) {
        const model = bodySchema(options.body).model;
        const body = yield* readBody(context, options.body);
        payload.body = yield* decode(model)(body);
      }
      context.payload = Object.freeze(payload);
    });
  }
}
