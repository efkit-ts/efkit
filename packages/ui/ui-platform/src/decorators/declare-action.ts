import type { Schema } from "effect";
import type { UiClass } from "../types/ui.js";

/**
 * `@Action` as the browser has it: the handler class stays in the browser's module graph without
 * its `handle()`, and without the event machinery that runs it.
 */
export function declareAction(_message: Schema.Constraint): (target: UiClass) => void {
  return () => {};
}
