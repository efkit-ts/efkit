import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Request from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Option from "effect/Option";
import * as Scope from "effect/Scope";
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
      let incoming = web;
      if (request.source instanceof globalThis.Request) {
        // Stream the original body so reading it also marks the source's body as read.
        const init: RequestInit & { duplex: "half" } = {
          method: web.method,
          headers: web.headers,
          body: web.body,
          signal: AbortSignal.any([web.signal, controller.signal]),
          duplex: "half",
        };
        incoming = new globalThis.Request(web.url, init);
      }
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
