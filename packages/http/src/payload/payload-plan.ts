import { Effect, Schema } from "effect";
import { HttpRouter, HttpServerRequest } from "effect/http";
import type { HttpEventContext } from "../types/context.js";
import type { HttpPayloadOptions } from "../types/payload.js";
import type { BodyParsers } from "./read-body.js";
import { bodySchema } from "./body-schema.js";
import { bracketQuery } from "./bracket-query.js";
import { prepareBodyReader } from "./read-body.js";

const decode = Schema.decodeUnknownEffect;

export function preparePayload(options: HttpPayloadOptions, parsers?: BodyParsers) {
  const path = options.path && decode(options.path);
  const queryModel = options.query;
  const nestedQuery = queryModel !== undefined && "model" in queryModel;
  const query = queryModel && decode(nestedQuery ? queryModel.model : queryModel);
  const header = options.header && decode(options.header);
  const descriptor = options.body && bodySchema(options.body);
  const body = descriptor && {
    read: prepareBodyReader(descriptor.contentType, parsers),
    decode: decode(descriptor.model),
  };
  return {
    options,
    parsers,
    validate: Effect.fnUntraced(function* (context: HttpEventContext) {
      const payload: { path?: unknown; query?: unknown; header?: unknown; body?: unknown } = {};
      if (path) {
        payload.path = yield* path(yield* HttpRouter.params);
      }
      if (query) {
        const params = yield* HttpServerRequest.ParsedSearchParams;
        payload.query = yield* query(
          nestedQuery ? yield* bracketQuery(params, context.request.originalUrl) : params,
        );
      }
      if (header) {
        payload.header = yield* header(context.request.headers);
      }
      if (body) {
        payload.body = yield* body.decode(yield* body.read(context.request));
      }
      context.payload = Object.freeze(payload);
    }),
  };
}
