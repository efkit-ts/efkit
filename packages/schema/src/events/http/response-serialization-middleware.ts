import type { HttpEventContext } from "@efkit/http";
import { Middleware, OnStage } from "@efkit/events";
import { HttpRequestLifecycle } from "@efkit/http";
import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";

@Middleware()
export class HttpResponseSerializationMiddleware {
  @OnStage(HttpRequestLifecycle, "result")
  serialize(
    context: HttpEventContext,
    options: { readonly status: number; readonly model: Schema.Constraint },
  ) {
    const data = context.result;
    if (data === undefined || HttpServerResponse.isHttpServerResponse(data)) {
      return Effect.void;
    }
    return Schema.decodeUnknownEffect(options.model)(data).pipe(
      Effect.flatMap((parsed) =>
        Effect.map(HttpServerResponse.json(parsed, { status: options.status }), (response) => {
          context.result = response;
        }),
      ),
    );
  }
}
