import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Schema from "effect/Schema";
import type { HttpEventContext } from "../types/context.js";
import type { HttpPayloadOptions } from "../types/payload.js";
import type { BodyParsers } from "./read-body.js";
import { bodySchema } from "./body-schema.js";
import { prepareBodyReader } from "./read-body.js";

const decode = Schema.decodeUnknownEffect;

type EnableSchemaCompiler = (schema: Schema.Constraint) => void;

function decoder(schema: Schema.Constraint, enable?: EnableSchemaCompiler) {
  enable?.(schema);
  return decode(schema);
}

export function preparePayload(
  options: HttpPayloadOptions,
  parsers?: BodyParsers,
  enable?: EnableSchemaCompiler,
) {
  const path = options.path && decoder(options.path, enable);
  const query = options.query && decoder(options.query, enable);
  const header = options.header && decoder(options.header, enable);
  const descriptor = options.body && bodySchema(options.body);
  const decodeBody =
    descriptor === undefined || descriptor.model === Schema.Unknown
      ? undefined
      : decoder(descriptor.model, enable);
  const body = descriptor && {
    read: prepareBodyReader(descriptor.contentType, parsers),
    decode: decodeBody,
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
        payload.query = yield* query(yield* HttpServerRequest.ParsedSearchParams);
      }
      if (header) {
        payload.header = yield* header(context.request.headers);
      }
      if (body) {
        const value = yield* body.read(context.request);
        payload.body = body.decode === undefined ? value : yield* body.decode(value);
      }
      context.payload = Object.freeze(payload);
    }),
  };
}
