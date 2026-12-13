import type { ClientCallContext } from "@efkit/client";
import type { Duration } from "effect";
import type { HttpClientRequest, HttpClientResponse } from "effect/http";

export interface FetchClientOptions {
  /** Prepended to every request URL. */
  readonly baseUrl?: string | URL;
  /** Sent with every request; a request's own headers override them. */
  readonly headers?: Record<string, string>;
  /** Fails a request that gets no response in this time, aborting its `fetch`. */
  readonly timeout?: Duration.Input;
  /** The fetch implementation. Defaults to the global `fetch`. */
  readonly fetch?: typeof fetch;
}

/** The context of one fetch call. `result` is the response once the `result` stage runs. */
export interface FetchCallContext extends ClientCallContext<
  HttpClientRequest.HttpClientRequest,
  HttpClientResponse.HttpClientResponse
> {
  result: HttpClientResponse.HttpClientResponse;
}
