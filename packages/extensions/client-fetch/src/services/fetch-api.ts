import type { ClientDefinition } from "@efkit/client";
import { lazy } from "@efkit/core/extension";
import type { FetchApi } from "../types/api.js";
import type { FetchClientOptions } from "../types/fetch.js";
import { makeApi } from "../api/make-api.js";
import { fetchClient } from "./fetch-client.js";

/**
 * A client over `fetchClient` with `get`, `post`, `put`, `patch` and `delete`:
 * `UseClient({ token, client: fetchApi<Paths>(options) })`. `Paths` types every call; leave it out and
 * calls accept any path and return `unknown`. It takes the same options as `fetchClient`, and
 * `UseClient({ middleware })` applies the same lifecycle to every call.
 */
export function fetchApi<Paths = unknown>(
  options: FetchClientOptions = {},
): ClientDefinition<FetchApi<Paths>> {
  const raw = fetchClient(options);
  return {
    *acquire() {
      return makeApi<Paths>(yield* lazy(raw.acquire));
    },
    intercept: (api, call) => makeApi<Paths>(raw.intercept!(api.http, call)),
  };
}
