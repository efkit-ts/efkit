import { Middleware, OnStage } from "@effex/events";
import { decode } from "@effex/schema";
import { Effect } from "effect";
import { httpPayloadInput } from "../payload/input.js";
import { readBody } from "../payload/read-body.js";
import { bodySchema } from "../payload/body-schema.js";
import type { HttpEventContext } from "../types/context.js";
import type { HttpPayloadOptions } from "../types/payload.js";

@Middleware()
export class HttpPayloadMiddleware {
  @OnStage("validate")
  validate(context: HttpEventContext, options: HttpPayloadOptions) {
    return Effect.gen(function* () {
      const { path, query } = context.store.get(httpPayloadInput);
      const payload: {
        path?: unknown;
        query?: unknown;
        header?: unknown;
        body?: unknown;
      } = {};
      if (options.path) {
        payload.path = yield* decode(options.path)(path);
      }
      if (options.query) {
        payload.query = yield* decode(options.query)(query);
      }
      if (options.header) {
        payload.header = yield* decode(options.header)(context.request.headers);
      }
      if (options.body) {
        const model = bodySchema(options.body).model;
        payload.body = yield* decode(model)(yield* readBody(context, options.body));
      }
      context.payload = Object.freeze(payload);
    });
  }
}
