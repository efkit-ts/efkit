import type { Effect } from "effect";
import { Context } from "effect";
import { prepareTrace } from "./prepare.js";

export function traceEffect<A, E, R>(
  effect: Effect.Effect<A, E, R>,
  name: string,
): Effect.Effect<A, E, R> {
  return prepareTrace(name, () => Context.empty())(effect);
}
