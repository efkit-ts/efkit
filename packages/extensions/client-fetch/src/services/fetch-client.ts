import type { ClientDefinition } from "@efkit/client";
import { isApiRequest, type ApiRequest } from "@efkit/utils";
import { Deferred, Effect } from "effect";
import {
  FetchHttpClient,
  Headers,
  HttpBody,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
  type HttpClientError,
} from "effect/http";
import type {
  FetchClient,
  FetchClientOptions,
  RawRequestOptions,
  ResponseParser,
  TypedRequestOptions,
} from "../types/fetch.js";
import { ApiError } from "../api/api-error.js";

const scheme = /^[a-zA-Z][a-zA-Z\d+.-]*:/;

function absolute(url: string): boolean {
  return scheme.test(url) || url.startsWith("//");
}

function withBody(
  request: HttpClientRequest.HttpClientRequest,
  body: unknown,
): HttpClientRequest.HttpClientRequest {
  if (body === undefined) {
    return request;
  }
  return HttpBody.isHttpBody(body)
    ? HttpClientRequest.setBody(request, body)
    : HttpClientRequest.bodyJsonUnsafe(request, body);
}

function rawHttpRequest(options: RawRequestOptions): HttpClientRequest.HttpClientRequest {
  const request = HttpClientRequest.make(options.method)(options.url, {
    ...(options.headers === undefined ? {} : { headers: options.headers }),
    ...(options.query === undefined ? {} : { urlParams: options.query }),
  });
  return withBody(request, options.body);
}

function apiHttpRequest(
  request: ApiRequest<unknown, unknown>,
): HttpClientRequest.HttpClientRequest {
  const prepared = HttpClientRequest.make(request.method)(
    request.url,
    request.headers === undefined ? {} : { headers: request.headers },
  );
  return withBody(prepared, request.body);
}

function emptyResponse(response: HttpClientResponse.HttpClientResponse): boolean {
  return (
    response.status === 204 || response.status === 205 || response.headers["content-length"] === "0"
  );
}

function parseSuccess<A, E>(
  response: HttpClientResponse.HttpClientResponse,
  parser: ResponseParser<A, E> | undefined,
): Effect.Effect<A, E | HttpClientError.HttpClientError> {
  return parser === undefined
    ? (response.json as Effect.Effect<A, HttpClientError.HttpClientError>)
    : parser(response);
}

function executeApi<A, E, ParserE>(
  client: HttpClient.HttpClient,
  request: ApiRequest<A, E>,
  options?: TypedRequestOptions<A, ParserE>,
): Effect.Effect<A, HttpClientError.HttpClientError | E | ParserE> {
  return Effect.gen(function* () {
    const response = yield* client.execute(apiHttpRequest(request));
    const empty = emptyResponse(response);
    if (response.status >= 200 && response.status < 300) {
      if (empty) {
        return undefined as A;
      }
      return yield* parseSuccess(response, options?.parser);
    }
    const body = empty ? undefined : yield* Effect.orElseSucceed(response.json, () => undefined);
    const failure = new ApiError({ status: response.status, body, response });
    return yield* Effect.fail(failure) as Effect.Effect<never, E>;
  });
}

function attachRequest(client: HttpClient.HttpClient): FetchClient {
  const request = ((
    input: RawRequestOptions | ApiRequest<unknown, unknown>,
    options?: TypedRequestOptions<unknown, unknown>,
  ) => {
    if (isApiRequest(input) || options !== undefined) {
      return executeApi(client, input as ApiRequest<unknown, unknown>, options);
    }
    return client.execute(rawHttpRequest(input as RawRequestOptions));
  }) as FetchClient["request"];
  return Object.assign(Object.create(Object.getPrototypeOf(client)) as FetchClient, client, {
    request,
  });
}

/**
 * An outbound HTTP client: Effect's `HttpClient` over `fetch`, as `UseClient({ token, client: fetchClient(options) })`.
 *
 * With `UseClient({ middleware })` each request runs the client lifecycle (`auth`, `envelope`, the
 * fetch, `result`): middleware rewrites `context.request` before it is sent and `context.result`
 * after, like an axios interceptor.
 *
 * `request(options)` returns the raw `HttpClientResponse`. `request(apiRequest, options?)` executes
 * a descriptor from `@efkit/utils`'s `createApi`, parses its body and maps non-2xx responses to
 * `ApiError`.
 *
 * Abort control is Effect's: interrupting a request aborts its `fetch`, and `timeout` fails a request
 * that gets no response in time. Closing the client's scope also aborts every request still waiting
 * for its response, and later requests are interrupted. Response bodies are read by the caller, so
 * bound them with `Effect.timeout` or interruption.
 */
export function fetchClient(options: FetchClientOptions = {}): ClientDefinition<FetchClient> {
  const { baseUrl, headers, timeout, fetch: fetchImpl } = options;
  return {
    intercept: (client, call) =>
      attachRequest(
        HttpClient.makeWith(
          (request) =>
            Effect.flatMap(request, (prepared) =>
              call(prepared, (outgoing) => client.postprocess(Effect.succeed(outgoing))),
            ),
          client.preprocess,
        ) as HttpClient.HttpClient,
      ),
    *acquire() {
      const closed = yield* Deferred.make<never>();
      yield* Effect.addFinalizer(() => Deferred.interrupt(closed));
      const base = yield* Effect.provideService(
        Effect.provide(HttpClient.HttpClient, FetchHttpClient.layer),
        FetchHttpClient.Fetch,
        fetchImpl,
      );
      const withDefaults = HttpClient.mapRequest(base, (request) => {
        const prefixed =
          baseUrl === undefined || absolute(request.url)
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
      const transformed = HttpClient.transformResponse(timed, (response) =>
        Effect.suspend(() =>
          Deferred.isDoneUnsafe(closed)
            ? Effect.interrupt
            : Effect.raceFirst(response, Deferred.await(closed)),
        ),
      );
      return attachRequest(transformed);
    },
  };
}
