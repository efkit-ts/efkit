import { Effect } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";

/** Effect's fetch client for the auth requests, over the given `fetch`. */
export function httpClient(fetchImpl: typeof fetch | undefined) {
  const client = Effect.provide(HttpClient.HttpClient, FetchHttpClient.layer);
  return fetchImpl === undefined
    ? client
    : Effect.provideService(client, FetchHttpClient.Fetch, fetchImpl);
}
