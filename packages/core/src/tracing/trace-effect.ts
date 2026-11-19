import { prepareTrace } from "./prepare.js";
import { Context } from "effect";
import type { Effect } from "effect";

export function traceEffect<A, E, R>(
  effect: Effect.Effect<A, E, R>,
  name: string,
): Effect.Effect<A, E, R> {
  return prepareTrace(name, () => Context.empty())(effect);
}
