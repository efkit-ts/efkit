import { Context, type Layer } from "effect";
import type { Auth, AuthOptions } from "../types/auth.js";
import { authLayer } from "./auth-layer.js";
import { AuthStore } from "./auth-store.js";

/** The page's OIDC auth service and its layer. */
export class AuthService extends Context.Service<AuthService, Auth>()("efkit/ui/AuthService") {
  /** Builds the auth service and its state store; the store is exposed for runtime hooks. */
  static layer(options: AuthOptions = {}): Layer.Layer<AuthService> {
    return authLayer(AuthService, AuthStore, options);
  }
}
