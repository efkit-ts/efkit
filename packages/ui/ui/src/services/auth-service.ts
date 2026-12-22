import { Context, Effect, Layer } from "effect";
import type { Auth, AuthOptions, AuthState } from "../types/auth.js";
import { AuthStore } from "./auth-store.js";
import { createAuthRuntime } from "./auth.js";
import { createStore } from "./store.js";

function initialState(): AuthState {
  return {
    status: "loading",
    user: null,
    error: null,
    returnTo: undefined,
  };
}

/** The page's OIDC auth service and its layer. */
export class AuthService extends Context.Service<AuthService, Auth>()("efkit/ui/AuthService") {
  /** Builds the auth service and its state store; the store is exposed for runtime hooks. */
  static layer(options: AuthOptions = {}): Layer.Layer<AuthService> {
    const storeLayer = Layer.sync(AuthStore, () => createStore<AuthState>(initialState()));
    const serviceLayer = Layer.effect(
      AuthService,
      Effect.gen(function* () {
        const store = yield* AuthStore;
        const runtime = createAuthRuntime(store, options);
        yield* Effect.addFinalizer(() => Effect.promise(() => runtime.dispose()));
        return runtime.auth;
      }),
    );
    return Layer.provideMerge(serviceLayer, storeLayer);
  }
}
