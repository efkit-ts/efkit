import { Context } from "effect";
import type { ChannelClient, ChannelToken } from "../channel/types.js";
import type { WritableStore } from "../store/types.js";
import type {
  Auth,
  AuthChannelEvents,
  AuthOptions,
  AuthServiceStore,
  AuthServiceToken,
  AuthState,
} from "./types.js";
import { clientServices } from "../services/client-services.js";
import { authLayer } from "./auth-layer.js";

let sequence = 0;

/** Registers an OIDC client layer for browser startup and returns its distinct service token. */
export function createOidcClient(options: AuthOptions = {}): AuthServiceToken {
  const id = ++sequence;
  const token = Context.Service<AuthServiceToken, Auth>(`efkit/ui/OidcClient#${id}`);
  const store = Context.Service<AuthServiceStore, WritableStore<AuthState>>(
    `efkit/ui/OidcClientStore#${id}`,
  );
  const channel = Context.Service<
    ChannelToken<AuthChannelEvents>,
    ChannelClient<AuthChannelEvents>
  >(`efkit/ui/OidcClientChannel#${id}`);
  const layer = authLayer(token, store, channel, options);
  clientServices.register(layer);
  return Object.assign(token, { layer, store, channel });
}
