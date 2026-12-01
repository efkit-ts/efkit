import type { Duration } from "effect";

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
