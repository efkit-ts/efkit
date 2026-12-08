import type { HttpEventContext, HttpPayloadOptions } from "@efkit/http";
import { EventPriority, Middleware, OnStage } from "@efkit/events";
import { HttpPayloadMiddleware, HttpRequestLifecycle } from "@efkit/http";
import { Effect, Schema } from "effect";
import { Headers, HttpEffect, HttpRouter, HttpServerResponse } from "effect/http";
import { InvalidInput } from "../errors/invalid-input.js";
import { businessResponseMarker } from "./business-response-marker.js";
import { queryParams } from "./query-params.js";

@Middleware()
export class RestPayloadMiddleware {
  readonly #payload = new HttpPayloadMiddleware();

  @OnStage(HttpRequestLifecycle, "request", { priority: EventPriority.FIRST })
  mark(_context: HttpEventContext, options: { readonly responses: boolean }) {
    if (options.responses) {
      return HttpEffect.appendPreResponseHandler((_request, response) =>
        Effect.sync(() => {
          if (!(businessResponseMarker in response.body)) {
            return response;
          }
          const error = response.body[businessResponseMarker] as { code: string; details?: string };
          return HttpServerResponse.jsonUnsafe(
            {
              status: "error",
              error: {
                name: "BusinessError",
                code: error.code,
                ...(error.details === undefined ? {} : { details: error.details }),
              },
            },
            {
              status: 422,
              headers: Headers.removeMany(response.headers, ["content-type", "content-length"]),
              cookies: response.cookies,
            },
          );
        }),
      );
    }
  }

  @OnStage(HttpRequestLifecycle, "validate")
  validate(
    context: HttpEventContext,
    options: {
      readonly decodePath: (value: unknown) => Effect.Effect<unknown, Schema.SchemaError, unknown>;
      readonly decodeQuery?: (
        value: unknown,
      ) => Effect.Effect<unknown, Schema.SchemaError, unknown>;
      readonly body?: HttpPayloadOptions;
      readonly list: boolean;
      readonly responses: boolean;
    },
  ) {
    const bodyMiddleware = this.#payload;
    return Effect.gen(function* () {
      const path = yield* options.decodePath(yield* HttpRouter.params);
      const query =
        options.decodeQuery === undefined
          ? undefined
          : yield* Effect.try({
              try: () => queryParams(context.request.url, options.list),
              catch: (error) => (error instanceof InvalidInput ? error : new InvalidInput(error)),
            }).pipe(Effect.flatMap(options.decodeQuery));
      const bodyContext = { ...context, payload: undefined };
      if (options.body) {
        yield* bodyMiddleware.validate(bodyContext, options.body);
      }
      context.payload = Object.freeze({
        ...(bodyContext.payload as object | undefined),
        path,
        ...(query === undefined ? {} : { query }),
      });
    });
  }
}
