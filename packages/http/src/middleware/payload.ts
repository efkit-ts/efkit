import { Middleware, OnStage } from "@effex/events";
import { decode } from "@effex/schema";
import { Effect } from "effect";
import { readBody } from "../payload/read-body.js";
import type { HttpEventContext } from "../types/context.js";
import type { HttpPayloadOptions } from "../types/payload.js";

@Middleware()
export class HttpPayloadMiddleware {
  @OnStage("validate")
  validate(context: HttpEventContext, options: HttpPayloadOptions) {
    return Effect.gen(function* () {
      const payload: Record<string, unknown> = {};
      const input = {
        path: context.params,
        query: context.query,
        header: context.headers,
      };
      for (const location of ["path", "query", "header"] as const) {
        const model = options[location];
        if (model) payload[location] = yield* decode(model)(input[location]);
      }
      if (options.body)
        payload.body = yield* decode(options.body.model)(yield* readBody(context, options.body));
      context.payload = Object.freeze(payload);
    });
  }
}
