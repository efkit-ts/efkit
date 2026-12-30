import { Effect } from "effect";
import { HttpServerRequest } from "effect/http";
import type { HttpApp } from "./http-app.js";

/** POSTs the multipart `form` to `app` as one request. A failure escapes; see `sendHandled`. */
export function send(app: HttpApp, path: string, form: FormData) {
  return Effect.gen(function* () {
    const encoded = new Response(form);
    const body = yield* Effect.promise(() => encoded.arrayBuffer());
    const request = HttpServerRequest.fromWeb(
      new Request(`http://localhost${path}`, {
        method: "POST",
        body,
        headers: { "content-type": encoded.headers.get("content-type") ?? "" },
      }),
    );
    return yield* Effect.scoped(
      Effect.provideService(app, HttpServerRequest.HttpServerRequest, request),
    );
  });
}
