import type { ApiRequest } from "@efkit/utils";
import type { Context, Duration, Effect, Layer, Schema } from "effect";
import type {
  Headers,
  HttpClient as EffectHttpClient,
  HttpClientError,
  HttpClientRequest,
  HttpClientResponse,
  HttpMethod,
  UrlParams,
} from "effect/http";

/** A parser turns a response into the typed value a request returns. */
export type ResponseParser<A = unknown, E = never> = (
  response: HttpClientResponse.HttpClientResponse,
) => Effect.Effect<A, E, never>;

/** The error type of a response parser; `never` when no parser is supplied. */
export type ParserError<E = never> = E;

/** An HTTP request Effect with the Promise an event handler awaits. */
export interface HttpRequestEffect<A, E> extends Effect.Effect<A, E, never> {
  /** The result, for an event handler that awaits it instead of running the Effect. */
  promise(): Promise<A>;
}

/** One raw request: the response is returned unparsed and without status mapping. */
export interface RawRequestOptions {
  readonly method: HttpMethod.HttpMethod;
  readonly url: string | URL;
  readonly headers?: Headers.Input | undefined;
  readonly query?: UrlParams.Input | undefined;
  /** Plain data is JSON-encoded; an `HttpBody` value is sent as it is. */
  readonly body?: unknown;
}

/** Parser options for one typed request. */
export interface TypedRequestOptions<A, ParserE = never> {
  /** An Effect Schema or a parser function; overrides the client's parser. */
  readonly schema?: ResponseParser<A, ParserE> | Schema.Schema<A> | undefined;
  /** A parser function; overrides the client's parser. */
  readonly parser?: ResponseParser<A, ParserE> | undefined;
}

/** What `createHttpClient` takes. */
export interface HttpClientConfig<ProviderError = unknown, ParseError = unknown> {
  /** Prepended to relative request URLs; absolute URLs are left unchanged. */
  readonly baseUrl?: string | URL | undefined;
  /** Default headers or a per-request header provider. Provider headers win. */
  readonly headers?:
    | Headers.Input
    | (() => Effect.Effect<Headers.Input, ProviderError>)
    | undefined;
  /** Fails a request that gets no response in this time. */
  readonly timeout?: Duration.Input | undefined;
  /** Fetch implementation; defaults to globalThis.fetch. */
  readonly fetch?: typeof globalThis.fetch | undefined;
  /** Default fetch options such as credentials, cache and redirect. */
  readonly requestInit?: globalThis.RequestInit | undefined;
  /** Default response parser; JSON when omitted. */
  readonly parser?: ResponseParser<unknown, ParseError> | undefined;
  /** Optional configured HttpClient instead of the default FetchHttpClient. */
  readonly httpClient?: EffectHttpClient.HttpClient | undefined;
}

/** The UI HTTP client service: typed data-only requests, raw access and close. */
export interface HttpClient<ProviderError = never, ParseError = never> {
  request<A, E>(
    request: ApiRequest<A, E>,
  ): HttpRequestEffect<A, HttpClientError.HttpClientError | E | ProviderError | ParseError>;
  request<A, E, ParserE>(
    request: ApiRequest<A, E>,
    options: { readonly parser: ResponseParser<A, ParserE>; readonly schema?: undefined },
  ): HttpRequestEffect<
    A,
    HttpClientError.HttpClientError | E | ProviderError | ParseError | ParserE
  >;
  request<A, E, ParserE>(
    request: ApiRequest<A, E>,
    options: { readonly schema: ResponseParser<A, ParserE>; readonly parser?: undefined },
  ): HttpRequestEffect<
    A,
    HttpClientError.HttpClientError | E | ProviderError | ParseError | ParserE
  >;
  request<A, E>(
    request: ApiRequest<A, E>,
    options: { readonly schema: Schema.Schema<A>; readonly parser?: undefined },
  ): HttpRequestEffect<
    A,
    HttpClientError.HttpClientError | E | ProviderError | ParseError | Schema.SchemaError
  >;
  request<A, E, ParserE = never>(
    request: ApiRequest<A, E>,
    options?: TypedRequestOptions<A, ParserE>,
  ): HttpRequestEffect<
    A,
    HttpClientError.HttpClientError | E | ProviderError | ParseError | ParserE
  >;
  request(
    options: RawRequestOptions,
  ): HttpRequestEffect<
    HttpClientResponse.HttpClientResponse,
    HttpClientError.HttpClientError | ProviderError
  >;
  get(
    url: string | URL,
    options?: HttpClientRequest.Options.NoUrl,
  ): HttpRequestEffect<
    HttpClientResponse.HttpClientResponse,
    HttpClientError.HttpClientError | ProviderError
  >;
  /** Drains/closes the internal bus and releases the owned transport. */
  close(): Promise<void>;
}

/** The UI HTTP client token: one per `createHttpClient(config)` call. */
export interface HttpService<ProviderError = never, ParseError = never> extends Context.Key<
  HttpService<ProviderError, ParseError>,
  HttpClient<ProviderError, ParseError>
> {
  /** The layer providing this client; its finalizer closes the client. */
  readonly layer: Layer.Layer<HttpService<ProviderError, ParseError>>;
  /** Creates an unmanaged client for plain code and tests. */
  create(): HttpClient<ProviderError, ParseError>;
}
