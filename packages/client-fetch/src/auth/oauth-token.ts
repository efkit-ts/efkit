import { Effect } from "effect";
import type { OAuthClientOptions } from "../types/auth.js";
import { memoized } from "./memoized.js";
import { oauthState } from "./oauth-state.js";
import { requestToken } from "./token-request.js";

/** The cached access token for `options`, requested from the endpoint `resolve` finds when needed. */
export function oauthToken(
  options: OAuthClientOptions,
  resolve: (
    state: ReturnType<typeof oauthState>,
  ) => Effect.Effect<
    { readonly tokenEndpoint: string; readonly clientAuth: "basic" | "post" },
    unknown
  >,
) {
  const state = oauthState(options);
  return memoized(
    state.token,
    Effect.flatMap(resolve(state), ({ tokenEndpoint, clientAuth }) =>
      requestToken(options, state, tokenEndpoint, clientAuth),
    ),
  );
}
