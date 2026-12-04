import { ClientLifecycle } from "@efkit/client";
import { Middleware, OnStage } from "@efkit/events";
import { Effect } from "effect";
import { HttpClientRequest } from "effect/http";
import type { TokenEndpointAuthOptions } from "../types/auth.js";
import type { FetchCallContext } from "../types/fetch.js";
import { oauthState } from "../auth/oauth-state.js";
import { oauthToken } from "../auth/oauth-token.js";

/**
 * Calls an OAuth 2 token endpoint, caches the access token until it nears expiry, and sends it as
 * a bearer token. Concurrent requests share one token request. A `401` drops the cached token, so
 * the next request fetches a new one.
 */
@Middleware()
export class TokenEndpointAuthMiddleware {
  @OnStage(ClientLifecycle, "auth")
  auth(context: FetchCallContext, options: TokenEndpointAuthOptions) {
    return Effect.map(
      oauthToken(options, () =>
        Effect.succeed({
          tokenEndpoint: options.tokenUrl,
          clientAuth: options.clientAuth ?? "basic",
        }),
      ),
      (token) => {
        context.request = HttpClientRequest.bearerToken(context.request, token);
      },
    );
  }

  @OnStage(ClientLifecycle, "result")
  result(context: FetchCallContext, options: TokenEndpointAuthOptions) {
    if (context.result.status === 401) {
      oauthState(options).token.value = undefined;
    }
  }
}
