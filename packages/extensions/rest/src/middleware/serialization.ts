import type { HttpEventContext } from "@efkit/http";
import { Middleware, OnStage } from "@efkit/events";
import { HttpRequestLifecycle } from "@efkit/http";
import * as Effect from "effect/Effect";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Schema from "effect/Schema";
import { RestResponseEnvelopeMiddleware } from "./envelope.js";

/** The status a REST response is written with, and the codec of the handler's result. */
export interface RestResult {
  readonly status: number;
  /** The codec differs from the documented wire model: it describes what the handler returns. */
  readonly model: Schema.Constraint;
}

/**
 * Writes the handler's result with its own codec, and leaves the written
 * response with the encoded value in the lifecycle store for the envelope
 * middleware.
 */
@Middleware()
export class RestResponseMiddleware {
  @OnStage(HttpRequestLifecycle, "result")
  serialize(context: HttpEventContext, result: RestResult) {
    const data = context.result;
    if (HttpServerResponse.isHttpServerResponse(data)) {
      return Effect.void;
    }
    const encoded = Schema.encodeUnknownEffect(result.model)(data);
    return Effect.flatMap(encoded, (value) => {
      const response =
        result.status === 204
          ? Effect.succeed(HttpServerResponse.empty({ status: 204 }))
          : HttpServerResponse.json(value, { status: result.status });
      return Effect.map(response, (response) => {
        context.result = response;
        context.store.set(RestResponseEnvelopeMiddleware.serialized, {
          response,
          encoded: value as { readonly data: unknown; readonly total?: number },
        });
      });
    });
  }
}
