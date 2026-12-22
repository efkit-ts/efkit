import { Effect } from "effect";
import type { FormEffect } from "../types/form.js";

/** An Effect with the Promise of its result, for event handlers that await instead of running it. */
export function formEffect<A, E>(effect: Effect.Effect<A, E>): FormEffect<A, E> {
  return Object.assign(effect, { promise: () => Effect.runPromise(effect) });
}
