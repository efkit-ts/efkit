import { Option } from "effect";
import * as Cron from "effect/Cron";

/** The zone to request: the schedule's own `timezone`, else the application's unless the Cron carries one. */
export function scheduleZone(
  input: unknown,
  timezone: string | undefined,
  fallback: string | undefined,
): string | undefined {
  if (timezone !== undefined) {
    return timezone;
  }
  return Cron.isCron(input) && Option.isSome(input.tz) ? undefined : fallback;
}
