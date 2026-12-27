import { Context, Effect, Layer } from "effect";
import type { HttpState } from "./internal-types.js";
import type { HttpClient as UiHttpClient, HttpClientConfig, HttpService } from "./types.js";
import { clientServices } from "../services/client-services.js";
import { createStore } from "../store/store.js";
import { createHttpClientRuntime } from "./http-runtime.js";
import { HttpStore } from "./http-store.js";

let sequence = 0;

/** Registers an HTTP client layer for browser startup and returns its distinct service token. */
export function createHttpClient<ProviderError = never, ParseError = never>(
  config: HttpClientConfig<ProviderError, ParseError> = {},
): HttpService<ProviderError, ParseError> {
  const token = Context.Service<
    HttpService<ProviderError, ParseError>,
    UiHttpClient<ProviderError, ParseError>
  >(`efkit/ui/http/HttpService#${++sequence}`);
  const storeLayer = Layer.sync(HttpStore, () => createStore<HttpState>({ closed: false }));
  const serviceLayer = Layer.effect(
    token,
    Effect.gen(function* () {
      const store = yield* HttpStore;
      const client = createHttpClientRuntime(config, store);
      yield* Effect.addFinalizer(() => Effect.promise(() => client.close()));
      return client;
    }),
  );
  const layer = Layer.provide(serviceLayer, storeLayer) as Layer.Layer<
    HttpService<ProviderError, ParseError>
  >;
  const create = (): UiHttpClient<ProviderError, ParseError> =>
    createHttpClientRuntime(config, createStore<HttpState>({ closed: false }));
  clientServices.register(layer);
  return Object.assign(token, { layer, create }) as HttpService<ProviderError, ParseError>;
}
