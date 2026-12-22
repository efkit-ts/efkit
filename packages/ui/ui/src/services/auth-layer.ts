import { Effect, Layer, type Context } from "effect";
import type { Auth, AuthOptions, AuthState } from "../types/auth.js";
import type { WritableStore } from "../types/store.js";
import { createAuthRuntime } from "./auth.js";
import { createStore } from "./store.js";

export function authLayer<A, S>(
  token: Context.Key<A, Auth>,
  store: Context.Key<S, WritableStore<AuthState>>,
  options: AuthOptions,
): Layer.Layer<A | S> {
  const serviceLayer = Layer.effect(
    token,
    Effect.gen(function* () {
      const state = yield* store;
      const runtime = createAuthRuntime(state, options);
      yield* Effect.addFinalizer(() => Effect.promise(runtime.dispose));
      return runtime.auth;
    }),
  );
  const storeLayer = Layer.sync(store, () =>
    createStore<AuthState>({ status: "loading", user: null, error: null, returnTo: undefined }),
  );
  return Layer.provideMerge(serviceLayer, storeLayer);
}
