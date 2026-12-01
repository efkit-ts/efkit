import type { ClientDefinition } from "@effex/client";
import { Effect } from "effect";
import type { FetchApi } from "../types/api.js";
import type { FetchClientOptions } from "../types/fetch.js";
import { makeApi } from "../api/make-api.js";
import { fetchClient } from "./fetch-client.js";

/**
 * A client typed by an OpenAPI spec: `UseClient({ token, client: fetchApi<paths>(options) })`, where
 * `paths` is the interface `openapi-typescript` generates from the spec. It takes the same options as
 * `fetchClient`, and `UseClient({ middleware })` applies the same lifecycle to every call.
 */
export function fetchApi<Paths>(
  options: FetchClientOptions = {},
): ClientDefinition<FetchApi<Paths>> {
  const raw = fetchClient(options);
  return {
    acquire: () => Effect.map(raw.acquire(), (http) => makeApi<Paths>(http)),
    intercept: (api, call) => makeApi<Paths>(raw.intercept!(api.http, call)),
  };
}
