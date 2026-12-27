import { Context, type Layer } from "effect";
import type { ChannelClient, ChannelToken } from "../channel/types.js";
import type { Auth, AuthChannelEvents, AuthOptions } from "./types.js";
import { authLayer } from "./auth-layer.js";
import { AuthStore } from "./auth-store.js";

const channel = Context.Service<ChannelToken<AuthChannelEvents>, ChannelClient<AuthChannelEvents>>(
  "efkit/ui/AuthChannel",
);

/** The page's OIDC auth service and its layer. */
export class AuthService extends Context.Service<AuthService, Auth>()("efkit/ui/AuthService") {
  /** The channel of auth state and error events. */
  static readonly channel = channel;

  /** Builds the auth service, its state store and its event channel. */
  static layer(
    options: AuthOptions = {},
  ): Layer.Layer<AuthService | ChannelToken<AuthChannelEvents>> {
    return authLayer(AuthService, AuthStore, AuthService.channel, options);
  }
}
