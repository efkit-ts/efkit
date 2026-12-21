import { Effect } from "effect";
import type { DialogEffect } from "../types/dialog.js";

/** The Effect with the Promise an event handler awaits instead of running it. */
export function withPromise<A>(effect: Effect.Effect<A>): DialogEffect<A> {
  return Object.assign(effect, { promise: () => Effect.runPromise(effect) });
}
