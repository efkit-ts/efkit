import type { OAuthClientOptions, OAuthState } from "../types/auth.js";

const states = new WeakMap<OAuthClientOptions, OAuthState>();

/** The cache for one set of options, shared by every client that uses them. */
export function oauthState(options: OAuthClientOptions): OAuthState {
  let state = states.get(options);
  if (!state) {
    state = { token: {}, discovery: {}, refreshToken: undefined };
    states.set(options, state);
  }
  return state;
}
