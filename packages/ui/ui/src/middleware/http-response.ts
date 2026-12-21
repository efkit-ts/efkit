import { Middleware, OnStage } from "@efkit/event-bus";
import { Effect } from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpCallContext } from "../types/http-internal.js";
import { ApiError } from "../errors/http-api-error.js";
import { UiHttpLifecycle } from "../events/http-lifecycle.js";

function emptyResponse(response: HttpClientResponse.HttpClientResponse): boolean {
  return (
    response.status === 204 ||
    response.status === 205 ||
    response.headers["content-length"]?.trim() === "0"
  );
}

/** Parses typed responses, maps non-2xx to ApiError and leaves raw responses untouched. */
@Middleware()
export class HttpResponseMiddleware {
  @OnStage(UiHttpLifecycle, "response")
  response(context: HttpCallContext) {
    if (context.raw) {
      return;
    }
    const response = context.result as HttpClientResponse.HttpClientResponse;
    return Effect.gen(function* () {
      const empty = emptyResponse(response);
      if (response.status >= 200 && response.status < 300) {
        if (empty) {
          context.result = undefined;
          context.data = undefined;
          return;
        }
        const parser = context.schema;
        const data = parser === undefined ? yield* response.json : yield* parser(response);
        context.result = data;
        context.data = data;
        return;
      }
      const body = empty ? undefined : yield* Effect.orElseSucceed(response.json, () => undefined);
      const failure = new ApiError({ status: response.status, body, response });
      return yield* Effect.fail(failure);
    });
  }
}
