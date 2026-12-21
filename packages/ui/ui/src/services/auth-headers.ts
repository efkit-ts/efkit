import type { Headers } from "effect/http";
import { Effect } from "effect";
import type { AuthError } from "../errors/auth-error.js";
import type { AuthContext } from "../types/auth.js";

/** Turns an auth context into the generic header provider the UI HTTP client accepts. */
export function authHeaders(auth: AuthContext): () => Effect.Effect<Headers.Input, AuthError> {
  return () =>
    Effect.flatMap(auth.accessToken(), (token) =>
      Effect.succeed(token === null ? {} : { authorization: `Bearer ${token}` }),
    );
}
