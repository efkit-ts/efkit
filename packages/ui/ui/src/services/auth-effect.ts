import { Effect } from "effect";
import type { AuthError } from "../errors/auth-error.js";
import type { AuthEffect } from "../types/auth.js";

/** An Effect with the Promise of its result, for event handlers that await instead of running it. */
export function authEffect<A>(effect: Effect.Effect<A, AuthError>): AuthEffect<A> {
  return Object.assign(effect, { promise: () => Effect.runPromise(effect) });
}
