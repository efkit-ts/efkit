import { Context, Effect, Layer } from "effect";
import type { ChannelClient } from "../channel/types.js";
import type { WritableStore } from "../store/types.js";
import type { Auth, AuthChannelEvents, AuthOptions, AuthState } from "./types.js";
import { createStore } from "../store/store.js";
import { createAuthRuntime } from "./auth.js";

export function authLayer<A, S, C>(
  token: Context.Key<A, Auth>,
  store: Context.Key<S, WritableStore<AuthState>>,
  channel: Context.Key<C, ChannelClient<AuthChannelEvents>>,
  options: AuthOptions,
): Layer.Layer<A | S | C> {
  const serviceLayer = Layer.effectContext(
    Effect.gen(function* () {
      const state = yield* store;
      const runtime = createAuthRuntime(state, options);
      yield* Effect.addFinalizer(() => Effect.promise(runtime.dispose));
      return Context.make(token, runtime.auth).pipe(Context.add(channel, runtime.channel));
    }),
  );
  const storeLayer = Layer.sync(store, () =>
    createStore<AuthState>({ status: "loading", user: null, error: null, returnTo: undefined }),
  );
  return Layer.provideMerge(serviceLayer, storeLayer);
}
