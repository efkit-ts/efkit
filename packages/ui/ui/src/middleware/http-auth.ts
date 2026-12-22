import { Middleware, OnStage } from "@efkit/event-bus";
import { Effect } from "effect";
import { Headers, HttpClientRequest } from "effect/http";
import type { HttpCallContext } from "../types/http-internal.js";
import { UiHttpLifecycle } from "../events/http-lifecycle.js";

/** Parameters of the hidden auth/header middleware: an optional generic header provider. */
export interface HttpAuthOptions {
  readonly headers?: (() => Effect.Effect<Headers.Input, unknown>) | undefined;
}

/** Runs the generic header provider before the request is sent; provider headers win. */
@Middleware()
export class HttpAuthMiddleware {
  @OnStage(UiHttpLifecycle, "auth")
  auth(context: HttpCallContext, options?: HttpAuthOptions) {
    const provider = options?.headers;
    if (provider === undefined) {
      return;
    }
    return Effect.flatMap(
      Effect.suspend(() => provider()),
      (headers) => {
        context.request = HttpClientRequest.setHeaders(
          context.request,
          Headers.merge(context.request.headers, Headers.fromInput(headers)),
        );
        return Effect.void;
      },
    );
  }
}
