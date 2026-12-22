import type { HttpServerRequest } from "effect/http";
import { Cause, Effect, Option, Scope } from "effect";
import { HttpServerRequest as Request, HttpServerResponse } from "effect/http";
import { RequestScope } from "./request-scope.js";

/** Bridges a scoped Fetch implementation to an HTTP event handler. */
export class FetchHandler {
  #fetch: ((request: globalThis.Request) => Promise<Response>) | undefined;

  prepare(fetch: (request: globalThis.Request) => Promise<Response>) {
    return Effect.acquireRelease(
      Effect.sync(() => {
        if (this.#fetch) {
          throw new Error("HTTP adapter is already prepared");
        }
        this.#fetch = fetch;
      }),
      () =>
        Effect.sync(() => {
          this.#fetch = undefined;
        }),
    );
  }

  handle(request: HttpServerRequest.HttpServerRequest) {
    const fetch = this.#fetch;
    if (!fetch) {
      return Effect.die(new Error("HTTP adapter is not ready"));
    }
    const fetchRequest = Effect.gen(function* () {
      const controller = yield* Effect.acquireRelease(
        Effect.sync(() => new AbortController()),
        (value) => Effect.sync(() => value.abort()),
      );
      const web = yield* Request.toWeb(request, { signal: controller.signal });
      // The copy streams the source's body, so reading it marks the source's body as read.
      const incoming =
        request.source instanceof globalThis.Request
          ? new globalThis.Request(web.url, {
              method: web.method,
              headers: web.headers,
              body: web.body,
              signal: AbortSignal.any([web.signal, controller.signal]),
            })
          : web;
      const response = yield* Effect.tryPromise({
        try: () => fetch(incoming),
        catch: (cause) =>
          new Cause.UnknownError(cause, cause instanceof Error ? cause.message : String(cause)),
      });
      return HttpServerResponse.fromWeb(response);
    });
    return Effect.flatMap(Effect.serviceOption(RequestScope), (scope) =>
      Option.isSome(scope)
        ? Scope.provide(fetchRequest, scope.value)
        : Effect.die(new Error("Fetch handler requires an HTTP request scope")),
    );
  }
}
