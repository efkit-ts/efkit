import { DateTime, Option } from "effect";
import { InvalidTaskSchedule } from "../errors/invalid-task-schedule.js";

const offsetZone = /^(?:gmt|utc)?[+-]/i;

/** Intl also accepts offsets such as `+07:00` as zone names; schedules take named zones only. */
export function namedZone(zoneId: string, what: string): DateTime.TimeZone.Named {
  const zone = DateTime.zoneMakeNamed(zoneId);
  if (Option.isNone(zone)) {
    throw new InvalidTaskSchedule({ message: `${what} is not a named timezone: ${zoneId}` });
  }
  if (offsetZone.test(zone.value.id)) {
    throw new InvalidTaskSchedule({
      message: `${what} must be a named timezone such as Asia/Bangkok, not a UTC offset`,
    });
  }
  return zone.value;
}
