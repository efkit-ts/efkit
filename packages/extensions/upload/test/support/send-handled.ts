import { Deferred, Effect } from "effect";
import { HttpEffect, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HttpApp } from "./http-app.js";

/** POSTs the multipart `form` to `app`; like a server, a failed request becomes its HTTP response. */
export function sendHandled(app: HttpApp, path: string, form: FormData) {
  return Effect.scoped(
    Effect.gen(function* () {
      const encoded = new Response(form);
      const body = yield* Effect.promise(() => encoded.arrayBuffer());
      const request = HttpServerRequest.fromWeb(
        new Request(`http://localhost${path}`, {
          method: "POST",
          body,
          headers: { "content-type": encoded.headers.get("content-type") ?? "" },
        }),
      );
      const settled = yield* Deferred.make<HttpServerResponse.HttpServerResponse>();
      yield* HttpEffect.toHandled(app, (_, response) => Deferred.succeed(settled, response)).pipe(
        Effect.provideService(HttpServerRequest.HttpServerRequest, request),
        Effect.exit,
      );
      return yield* Deferred.await(settled);
    }),
  );
}
