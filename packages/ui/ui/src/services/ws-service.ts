import { Context, Effect, Layer } from "effect";
import type { WsClient, WsOptions, WsState } from "../types/ws.js";
import { createStore } from "./store.js";
import { createWsClient } from "./ws-client.js";
import { WsStore } from "./ws-store.js";

function initialState(): WsState {
  return {
    status: "idle",
    socketId: null,
    retryAttempt: 0,
    nextRetryAt: null,
    lastClose: null,
    error: null,
  };
}

/** The page's WebSocket service and its layer. */
export class WsService extends Context.Service<WsService, WsClient>()("efkit/ui/WsService") {
  /** Builds the client and its state store; the store is exposed for runtime hooks. */
  static layer(options: WsOptions = {}): Layer.Layer<WsService> {
    const storeLayer = Layer.sync(WsStore, () => createStore<WsState>(initialState()));
    const serviceLayer = Layer.effect(
      WsService,
      Effect.gen(function* () {
        const store = yield* WsStore;
        const runtime = createWsClient(store, options);
        yield* Effect.addFinalizer(() => Effect.promise(() => runtime.dispose()));
        return runtime.client;
      }),
    );
    return Layer.provideMerge(serviceLayer, storeLayer);
  }
}
