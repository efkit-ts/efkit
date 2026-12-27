import { Context, Effect, Layer } from "effect";
import type { ChannelClient, ChannelToken } from "../channel/types.js";
import type { WritableStore } from "../store/types.js";
import type { WsChannelEvents, WsClient, WsOptions, WsService, WsState, WsStore } from "./types.js";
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
export function createWsClient<Events extends WsChannelEvents = WsChannelEvents>(
  options: WsOptions = {},
): WsService<Events> {
  const id = ++sequence;
  const token = Context.Service<WsService<Events>, WsClient<Events>>(`efkit/ui/WsService#${id}`);
  const store = Context.Service<WsStore, WritableStore<WsState>>(`efkit/ui/WsStore#${id}`);
  const channel = Context.Service<ChannelToken<Events>, ChannelClient<Events>>(
    `efkit/ui/WsChannel#${id}`,
  );
  const clientLayer = Layer.effectContext(
    Effect.gen(function* () {
      const state = yield* store;
      const runtime = createWsRuntime<Events>(state, options, `efkit:ui/ws#${id}`);
      yield* Effect.addFinalizer(() => Effect.promise(() => runtime.dispose()));
      return Context.make(token, runtime.client).pipe(Context.add(channel, runtime.channel));
    }),
  );
  const layer = Layer.provideMerge(
    clientLayer,
    Layer.sync(store, () => createStore(initialState())),
  );
  clientServices.register(layer);
  return Object.assign(token, { layer, store, channel });
}
