import type { HttpEventContext } from "@efkit/http";
import { createToken } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { HttpRequestLifecycle } from "@efkit/http";
import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";

const serialized = createToken<{
  readonly response: HttpServerResponse.HttpServerResponse;
  readonly value: unknown;
}>("efkit.http.serialized-response");

@Middleware()
export class HttpResponseSerializationMiddleware {
  /** Only returns output from this serializer, not a native or subsequently replaced response. */
  static getSerialized(context: HttpEventContext) {
    if (context.store.has(serialized)) {
      const output = context.store.get(serialized);
      if (output.response === context.result) {
        return output;
      }
    }
    return undefined;
  }

  @OnStage(HttpRequestLifecycle, "result")
  serialize(
    context: HttpEventContext,
    options: {
      readonly status: number;
      readonly model: Schema.Constraint;
      readonly capture?: boolean;
    },
  ) {
    const data = context.result;
    if (data === undefined || HttpServerResponse.isHttpServerResponse(data)) {
      return Effect.void;
    }
    return Schema.decodeUnknownEffect(options.model)(data).pipe(
      Effect.flatMap((parsed) =>
        Effect.map(HttpServerResponse.json(parsed, { status: options.status }), (response) => {
          if (options.capture) {
            context.store.set(serialized, { response, value: parsed });
          }
          context.result = response;
        }),
      ),
    );
  }
}
