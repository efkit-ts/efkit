import { Context, Effect, Layer } from "effect";
import type { WritableStore } from "../store/types.js";
import type { WsClient, WsOptions, WsService, WsState, WsStore } from "./types.js";
import { clientServices } from "../services/client-services.js";
import { createStore } from "../store/store.js";
import { createWsRuntime } from "./ws-client.js";

let sequence = 0;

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

/** Registers a WebSocket client layer for browser startup and returns its distinct service token. */
export function createWsClient(options: WsOptions = {}): WsService {
  const id = ++sequence;
  const token = Context.Service<WsService, WsClient>(`efkit/ui/WsService#${id}`);
  const store = Context.Service<WsStore, WritableStore<WsState>>(`efkit/ui/WsStore#${id}`);
  const clientLayer = Layer.effect(
    token,
    Effect.gen(function* () {
      const state = yield* store;
      const runtime = createWsRuntime(state, options);
      yield* Effect.addFinalizer(() => Effect.promise(() => runtime.dispose()));
      return runtime.client;
    }),
  );
  const layer = Layer.provideMerge(
    clientLayer,
    Layer.sync(store, () => createStore(initialState())),
  );
  clientServices.register(layer);
  return Object.assign(token, { layer, store });
}
