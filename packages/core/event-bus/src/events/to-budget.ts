import * as Duration from "effect/Duration";
import * as Option from "effect/Option";

/**
 * Converts a duration input to a budget in milliseconds. An infinite budget
 * is `undefined`: it installs no timer. Anything else that is not a
 * non-negative duration throws a `TypeError`.
 */
export function toBudget(input: Duration.Input, label: string): number | undefined {
  // Effect normalizes a NaN number to zero, so it is rejected before parsing.
  const millis =
    typeof input === "number" && Number.isNaN(input)
      ? undefined
      : Option.getOrUndefined(Option.map(Duration.fromInput(input), Duration.toMillis));
  if (millis === undefined || millis < 0) {
    throw new TypeError(`${label} must be a non-negative duration`);
  }
  return Number.isFinite(millis) ? millis : undefined;
}
