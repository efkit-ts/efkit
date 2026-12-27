import type * as Effect from "effect/Effect";
import type { CurrentLifecycle } from "../services/current-lifecycle.js";
import { prepareStage } from "./prepare-stage.js";

export function runLifecycle<A, E, R>(
  name: string,
  stage: string,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, CurrentLifecycle>> {
  return prepareStage(name, stage)(effect);
}
