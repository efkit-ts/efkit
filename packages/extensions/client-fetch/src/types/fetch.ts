import type { ClientCallContext } from "@efkit/client";
import type { ApiRequest } from "@efkit/utils";
import type { Duration, Effect } from "effect";
import type {
  Headers,
  HttpClient,
  HttpClientError,
  HttpClientRequest,
  HttpClientResponse,
  HttpMethod,
  UrlParams,
} from "effect/http";

export interface FetchClientOptions {
  /** Prepended to relative request URLs; absolute URLs are unchanged. */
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

/** One raw request: the response is returned unparsed and without status mapping. */
export interface RawRequestOptions {
  readonly method: HttpMethod.HttpMethod;
  readonly url: string | URL;
  readonly headers?: Headers.Input;
  readonly query?: UrlParams.Input;
  /** Plain data is JSON-encoded; an `HttpBody` value is sent as it is. */
  readonly body?: unknown;
}

/** A parser turns a response into the typed value a request returns. */
export type ResponseParser<A, E = never> = (
  response: HttpClientResponse.HttpClientResponse,
) => Effect.Effect<A, E, never>;

/** The error type of a response parser; `never` when no parser is supplied. */
export type ParserError<E = never> = E;

export interface TypedRequestOptions<A, E = never> {
  readonly parser?: ResponseParser<A, E>;
}

/**
 * The outbound fetch client: Effect's `HttpClient` plus a generic `request`.
 * `request(options)` returns the raw response; `request(apiRequest, options?)`
 * executes a descriptor from `createApi` and returns the parsed value.
 */
export interface FetchClient extends HttpClient.HttpClient {
  request(
    options: RawRequestOptions,
  ): Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError>;
  request<A, E, ParserE = never>(
    request: ApiRequest<A, E>,
    options?: TypedRequestOptions<A, ParserE>,
  ): Effect.Effect<A, HttpClientError.HttpClientError | E | ParserError<ParserE>>;
}
