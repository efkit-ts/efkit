import { isApiRequest, type ApiRequest } from "@efkit/utils";
import { Context, Effect, ManagedRuntime } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import type { HttpCallContext, HttpState } from "../types/http-internal.js";
import type {
  HttpClient as UiHttpClient,
  HttpClientConfig,
  HttpRequestEffect,
  RawRequestOptions,
  ResponseParser,
  TypedRequestOptions,
} from "../types/http.js";
import type { WritableStore } from "../types/store.js";
import { UiHttpHandler } from "../events/http-handler.js";
import { UiHttpLifecycle } from "../events/http-lifecycle.js";
import { resolveParser } from "../lib/http-parser.js";
import { HttpAuthMiddleware } from "../middleware/http-auth.js";
import { HttpEnvelopeMiddleware } from "../middleware/http-envelope.js";
import { HttpResponseMiddleware } from "../middleware/http-response.js";
import { createEventBus } from "./create-event-bus.js";
import { httpRequest } from "./http-request.js";

function requestEffect<A, E>(effect: Effect.Effect<A, E, never>): HttpRequestEffect<A, E> {
  return Object.assign(effect, { promise: () => Effect.runPromise(effect) });
}

/** Creates one unmanaged browser HTTP client backed by a hidden EventBus and Effect HttpClient. */
export function createHttpClientRuntime<ProviderError = never, ParseError = never>(
  config: HttpClientConfig<ProviderError, ParseError>,
  store: WritableStore<HttpState>,
): UiHttpClient<ProviderError, ParseError> {
  const provider = typeof config.headers === "function" ? config.headers : undefined;
  const staticHeaders = typeof config.headers === "function" ? undefined : config.headers;
  const bus = createEventBus(UiHttpLifecycle, {
    handlers: [UiHttpHandler],
    middleware: [
      { middleware: HttpAuthMiddleware, parameters: { headers: provider } },
      {
        middleware: HttpEnvelopeMiddleware,
        parameters: { baseUrl: config.baseUrl, headers: staticHeaders },
      },
      HttpResponseMiddleware,
    ],
  });
  const dispatch = bus.prepareMessageDispatch<HttpCallContext>([UiHttpHandler], {
    source: "ui-http",
  });

  const runtime =
    config.httpClient === undefined ? ManagedRuntime.make(FetchHttpClient.layer) : undefined;
  const staticContext =
    config.httpClient === undefined
      ? undefined
      : Context.make(
          HttpClient.HttpClient,
          config.timeout === undefined
            ? config.httpClient
            : HttpClient.timeout(config.httpClient, config.timeout),
        );

  const provideTransport = <A, E>(effect: Effect.Effect<A, E, never>): Effect.Effect<A, E, never> =>
    Effect.suspend(() => {
      if (store.get().closed) {
        return Effect.die(new Error("EventBus is shut down")) as unknown as Effect.Effect<
          A,
          E,
          never
        >;
      }
      if (staticContext !== undefined) {
        return Effect.provideContext(effect, staticContext);
      }
      if (runtime === undefined) {
        return effect;
      }
      const withContext = Effect.flatMap(runtime.contextEffect, (context) => {
        const base = Context.get(context, HttpClient.HttpClient);
        const client =
          config.timeout === undefined ? base : HttpClient.timeout(base, config.timeout);
        const configured = Context.add(context, HttpClient.HttpClient, client);
        let provided = Effect.provideContext(effect, configured);
        if (config.fetch !== undefined) {
          provided = Effect.provideService(provided, FetchHttpClient.Fetch, config.fetch);
        }
        if (config.requestInit !== undefined) {
          provided = Effect.provideService(
            provided,
            FetchHttpClient.RequestInit,
            config.requestInit,
          );
        }
        return provided;
      });
      return withContext as Effect.Effect<A, E, never>;
    });

  const request = (
    input: ApiRequest<unknown, unknown> | RawRequestOptions,
    options?: TypedRequestOptions<unknown, unknown>,
  ) => {
    if (isApiRequest(input) || options !== undefined) {
      const apiRequest = input as ApiRequest<unknown, unknown>;
      const prepared = httpRequest.fromApi(apiRequest);
      const parser = resolveParser(
        config.parser as ResponseParser<unknown, unknown> | undefined,
        options,
      );
      const effect = dispatch("http-api:request", (store) => ({
        input: apiRequest,
        request: prepared,
        schema: parser,
        raw: false,
        store,
        result: undefined,
      }));
      return requestEffect(provideTransport(effect as Effect.Effect<unknown, unknown, never>));
    }
    const rawOptions = input as RawRequestOptions;
    const prepared = httpRequest.fromRaw(rawOptions);
    const effect = dispatch("http-api:request", (store) => ({
      input: rawOptions,
      request: prepared,
      raw: true,
      store,
      result: undefined,
    }));
    return requestEffect(provideTransport(effect as Effect.Effect<unknown, unknown, never>));
  };

  const get = (url: string | URL, options?: HttpClientRequest.Options.NoUrl) => {
    const prepared = httpRequest.fromGet(url, options);
    const input: RawRequestOptions = { method: "GET", url };
    const effect = dispatch("http-api:request", (store) => ({
      input,
      request: prepared,
      raw: true,
      store,
      result: undefined,
    }));
    return requestEffect(provideTransport(effect as Effect.Effect<unknown, unknown, never>));
  };

  let closePromise: Promise<void> | undefined;
  const close = (): Promise<void> => {
    if (!store.get().closed) {
      store.set({ closed: true });
    }
    closePromise ??= (async () => {
      try {
        await bus.close();
      } finally {
        await runtime?.dispose();
      }
    })();
    return closePromise;
  };

  return {
    request: request as UiHttpClient<ProviderError, ParseError>["request"],
    get: get as UiHttpClient<ProviderError, ParseError>["get"],
    close,
  };
}
