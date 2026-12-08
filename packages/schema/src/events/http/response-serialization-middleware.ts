import type { HttpEventContext } from "@efkit/http";
import { Middleware, OnStage } from "@efkit/events";
import { HttpRequestLifecycle } from "@efkit/http";
import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";

export interface HttpResponseResult {
  /** Codec for the handler's decoded result, separate from the documented wire model. */
  readonly model: Schema.Constraint;
  readonly onSerialized?: (
    context: HttpEventContext,
    response: HttpServerResponse.HttpServerResponse,
    encoded: unknown,
  ) => void;
}

@Middleware()
export class HttpResponseSerializationMiddleware {
  @OnStage(HttpRequestLifecycle, "result")
  serialize(
    context: HttpEventContext,
    options: {
      readonly status: number;
      readonly model: Schema.Constraint;
      readonly result?: HttpResponseResult | undefined;
    },
  ) {
    const data = context.result;
    if (HttpServerResponse.isHttpServerResponse(data) || (data === undefined && !options.result)) {
      return Effect.void;
    }
    const parsed = options.result
      ? Schema.encodeUnknownEffect(options.result.model)(data)
      : Schema.decodeUnknownEffect(options.model)(data);
    return parsed.pipe(
      Effect.flatMap((parsed) =>
        Effect.map(
          options.status === 204 && options.result
            ? Effect.succeed(HttpServerResponse.empty({ status: 204 }))
            : HttpServerResponse.json(parsed, { status: options.status }),
          (response) => {
            context.result = response;
            options.result?.onSerialized?.(context, response, parsed);
          },
        ),
      ),
    );
  }
}
