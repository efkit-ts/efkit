import { ClientLifecycle } from "@effex/client";
import { Middleware, OnStage } from "@effex/events";
import { Effect } from "effect";
import { HttpClientRequest } from "effect/http";
import type { OidcAuthOptions } from "../types/auth.js";
import type { FetchCallContext } from "../types/fetch.js";
import { discover } from "../auth/discover.js";
import { oauthState } from "../auth/oauth-state.js";
import { oauthToken } from "../auth/oauth-token.js";

/**
 * Like `TokenEndpointAuthMiddleware`, but finds the token endpoint from the issuer's OpenID Connect
 * discovery document, which is fetched once and cached.
 */
@Middleware()
export class OidcAuthMiddleware {
  @OnStage(ClientLifecycle, "auth")
  auth(context: FetchCallContext, options: OidcAuthOptions) {
    return Effect.map(
      oauthToken(options, (state) => discover(options, state)),
      (token) => {
        context.request = HttpClientRequest.bearerToken(context.request, token);
      },
    );
  }

  @OnStage(ClientLifecycle, "result")
  result(context: FetchCallContext, options: OidcAuthOptions) {
    if (context.result.status === 401) {
      oauthState(options).token.value = undefined;
    }
  }
}
