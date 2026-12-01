import type { ClientDefinition } from "@effex/client";
import { Deferred, Effect } from "effect";
import { FetchHttpClient, Headers, HttpClient, HttpClientRequest } from "effect/http";
import type { FetchClientOptions } from "../types/fetch.js";

/**
 * An outbound HTTP client: Effect's `HttpClient` over `fetch`, as `UseClient({ token, client: fetchClient(options) })`.
 *
 * With `UseClient({ middleware })` each request runs the client lifecycle (`auth`, `envelope`, the
 * fetch, `result`): middleware rewrites `context.request` before it is sent and `context.result`
 * after, like an axios interceptor.
 *
 * Abort control is Effect's: interrupting a request aborts its `fetch`, and `timeout` fails a request
 * that gets no response in time. Closing the client's scope also aborts every request still waiting
 * for its response, and later requests are interrupted. Response bodies are read by the caller, so
 * bound them with `Effect.timeout` or interruption.
 */
export function fetchClient(
  options: FetchClientOptions = {},
): ClientDefinition<HttpClient.HttpClient> {
  const { baseUrl, headers, timeout, fetch: fetchImpl } = options;
  return {
    intercept: (client, call) =>
      HttpClient.makeWith(
        (request) =>
          Effect.flatMap(request, (prepared) =>
            call(prepared, (outgoing) => client.postprocess(Effect.succeed(outgoing))),
          ),
        client.preprocess,
      ) as HttpClient.HttpClient,
    acquire: () =>
      Effect.gen(function* () {
        const closed = yield* Deferred.make<never>();
        yield* Effect.addFinalizer(() => Deferred.interrupt(closed));
        const base = yield* HttpClient.HttpClient;
        const withDefaults = HttpClient.mapRequest(base, (request) => {
          const prefixed =
            baseUrl === undefined
              ? request
              : HttpClientRequest.prependUrl(request, String(baseUrl));
          return headers === undefined
            ? prefixed
            : HttpClientRequest.setHeaders(
                prefixed,
                Headers.merge(Headers.fromInput(headers), prefixed.headers),
              );
        });
        const timed =
          timeout === undefined ? withDefaults : HttpClient.timeout(withDefaults, timeout);
        return HttpClient.transformResponse(timed, (response) =>
          Effect.suspend(() =>
            Deferred.isDoneUnsafe(closed)
              ? Effect.interrupt
              : Effect.raceFirst(response, Deferred.await(closed)),
          ),
        );
      }).pipe(Effect.provide(FetchHttpClient.layer), (acquire) =>
        fetchImpl === undefined
          ? acquire
          : Effect.provideService(acquire, FetchHttpClient.Fetch, fetchImpl),
      ),
  };
}
