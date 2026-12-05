import { DateTime, Option, Result } from "effect";
import * as Cron from "effect/Cron";
import type { NormalizedCron } from "../types/task-plan.js";
import { InvalidTaskSchedule } from "../errors/invalid-task-schedule.js";
import { namedZone } from "./named-zone.js";

/**
 * One cron value for `@OnSchedule` and `scheduleTask`: a five- or six-field expression, or the native
 * `Cron` `every()` returns. It is evaluated in the Cron's own zone, else `timezone`, else `UTC`.
 */
export function normalizeCron(
  input: string | Cron.Cron,
  options: { readonly timezone?: string | undefined } = {},
): NormalizedCron {
  let native: Cron.Cron;
  if (Cron.isCron(input)) {
    native = input;
  } else if (typeof input === "string") {
    const parsed = Cron.parse(input);
    if (Result.isFailure(parsed)) {
      throw new InvalidTaskSchedule({
        message: `Invalid cron expression: ${input}`,
        cause: parsed.failure,
      });
    }
    native = parsed.success;
  } else {
    throw new InvalidTaskSchedule({
      message: "A schedule needs a cron expression or an every() Cron",
    });
  }
  const own = Option.getOrUndefined(native.tz);
  if (own !== undefined && !DateTime.isTimeZoneNamed(own)) {
    throw new InvalidTaskSchedule({
      message: "A cron timezone must be a named zone such as Asia/Bangkok, not a UTC offset",
    });
  }
  const requested =
    options.timezone === undefined ? undefined : namedZone(options.timezone as string, "timezone");
  if (own !== undefined && requested !== undefined && own.id !== requested.id) {
    throw new InvalidTaskSchedule({
      message: `The Cron runs in ${own.id} but timezone asks for ${requested.id}`,
    });
  }
  const zone = own ?? requested ?? DateTime.zoneMakeNamedUnsafe("UTC");
  const cron = Option.isSome(native.tz)
    ? native
    : Cron.make({
        seconds: native.seconds,
        minutes: native.minutes,
        hours: native.hours,
        days: native.days,
        months: native.months,
        weekdays: native.weekdays,
        tz: zone,
        and: "and" in native && native.and === true,
        onDstOverlap: native.onDstOverlap,
      });
  return Object.freeze({
    cron,
    text: Cron.format(cron, { includeSeconds: true }),
    timezone: zone.id,
  });
}
