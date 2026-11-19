import { prepareStage } from "./prepare-stage.js";
import type { Effect } from "effect";
import type { CurrentLifecycle } from "../services/current-lifecycle.js";

export function runLifecycle<A, E, R>(
  name: string,
  stage: string,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, CurrentLifecycle>> {
  return prepareStage(name, stage)(effect);
}
