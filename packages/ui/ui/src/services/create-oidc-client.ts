import { Context } from "effect";
import type {
  Auth,
  AuthOptions,
  AuthServiceStore,
  AuthServiceToken,
  AuthState,
} from "../types/auth.js";
import type { WritableStore } from "../types/store.js";
import { authLayer } from "./auth-layer.js";
import { clientServices } from "./client-services.js";

let sequence = 0;

/** Registers an OIDC client layer for browser startup and returns its distinct service token. */
export function createOidcClient(options: AuthOptions = {}): AuthServiceToken {
  const id = ++sequence;
  const token = Context.Service<AuthServiceToken, Auth>(`efkit/ui/OidcClient#${id}`);
  const store = Context.Service<AuthServiceStore, WritableStore<AuthState>>(
    `efkit/ui/OidcClientStore#${id}`,
  );
  const layer = authLayer(token, store, options);
  clientServices.register(layer);
  return Object.assign(token, { layer, store });
}
