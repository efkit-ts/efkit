import { Middleware, OnStage } from "@effex/events";
import { decode } from "@effex/schema";
import { StageTiming } from "@effex/core/runtime";
import { Effect } from "effect";
import { HttpRouter, HttpServerRequest } from "effect/http";
import { readBody } from "../payload/read-body.js";
import { bodySchema } from "../payload/body-schema.js";
import { HttpRouteLifecycle } from "../events/route-lifecycle.js";
import type { HttpEventContext } from "../types/context.js";
import type { HttpPayloadOptions } from "../types/payload.js";
import type { Schema } from "effect";

function decodeLocation(
  model: Schema.Constraint,
  value: unknown,
  location: keyof HttpPayloadOptions,
  timing: StageTiming | undefined,
) {
  return timing
    ? timing.measure("schema.decode", () => decode(model)(value), location)
    : decode(model)(value);
}

@Middleware()
export class HttpPayloadMiddleware {
  @OnStage(HttpRouteLifecycle, "validate")
  validate(context: HttpEventContext, options: HttpPayloadOptions) {
    return Effect.gen(function* () {
      const timing = yield* StageTiming.current;
      const payload: {
        path?: unknown;
        query?: unknown;
        header?: unknown;
        body?: unknown;
      } = {};
      if (options.path) {
        payload.path = yield* decodeLocation(
          options.path,
          yield* HttpRouter.params,
          "path",
          timing,
        );
      }
      if (options.query) {
        payload.query = yield* decodeLocation(
          options.query,
          yield* HttpServerRequest.ParsedSearchParams,
          "query",
          timing,
        );
      }
      if (options.header) {
        payload.header = yield* decodeLocation(
          options.header,
          context.request.headers,
          "header",
          timing,
        );
      }
      if (options.body) {
        const model = bodySchema(options.body).model;
        const body = yield* readBody(context, options.body, timing);
        payload.body = yield* decodeLocation(model, body, "body", timing);
      }
      context.payload = Object.freeze(payload);
    });
  }
}
