import type { ApplicationSettings } from "@efkit/core";
import * as Duration from "effect/Duration";
import * as Option from "effect/Option";

/**
 * Converts `app.shutdown.timeout` to a budget in milliseconds. An infinite budget is
 * `undefined`: it bounds nothing. Anything else that is not a non-negative duration throws.
 */
export function shutdownBudget(settings: ApplicationSettings | undefined): number | undefined {
  const input = settings?.app?.shutdown?.timeout;
  if (input === undefined) {
    return undefined;
  }
  // Effect normalizes a NaN number to zero, so it is rejected before parsing.
  const millis =
    typeof input === "number" && Number.isNaN(input)
      ? undefined
      : Option.getOrUndefined(Option.map(Duration.fromInput(input), Duration.toMillis));
  if (millis === undefined || millis < 0) {
    throw new TypeError("app.shutdown.timeout must be a non-negative duration");
  }
  return Number.isFinite(millis) ? millis : undefined;
}
