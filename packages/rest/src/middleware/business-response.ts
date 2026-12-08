import { EventPriority, Middleware, OnStage } from "@efkit/events";
import { HttpRequestLifecycle } from "@efkit/http";
import { Effect } from "effect";
import { Headers, HttpEffect, HttpServerResponse } from "effect/http";
import { businessResponseMarker } from "./business-response-marker.js";

@Middleware()
export class BusinessResponseMiddleware {
  @OnStage(HttpRequestLifecycle, "request", { priority: EventPriority.FIRST })
  mark() {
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
