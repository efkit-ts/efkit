import * as Cron from "effect/Cron";

export type TimeUnit = "milliseconds" | "seconds" | "minutes" | "hours" | "day" | "week" | "month";

type IntervalUnit = "seconds" | "minutes" | "hours" | "day" | "month";
type AtUnit = "hours" | "day" | "week" | "month";

const weekdays: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

function intervalUnit(interval: number, unit: string): void {
  if (!Number.isSafeInteger(interval) || interval <= 0) {
    throw new RangeError(`every(${interval}, "${unit}") requires a positive safe-integer interval`);
  }
}

/** `every(5, "minutes")` → minute 0, 5, 10...; `every(1, "day")` → midnight; `every(3, "month")` → the 1st of every third month. */
function everyInterval(interval: number, unit: IntervalUnit): Cron.Cron {
  intervalUnit(interval, unit);
  switch (unit) {
    case "seconds":
      return Cron.parseUnsafe(`*/${interval} * * * * *`);
    case "minutes":
      return Cron.parseUnsafe(`*/${interval} * * * *`);
    case "hours":
      return Cron.parseUnsafe(`0 */${interval} * * *`);
    case "day":
      return Cron.parseUnsafe(`0 0 */${interval} * *`);
    case "month":
      return Cron.parseUnsafe(`0 0 1 */${interval} *`);
  }
}

/** `every("hours").at(30)` → `30 * * * *`; a minute list or a step passes through unchanged. */
function hourly(value: string | number): string {
  if (typeof value === "number" || typeof value === "string") {
    return `${value} * * * *`;
  }
  throw new TypeError('every("hours").at() expects a minute, list or step');
}

/** `every("day").at("14:30")` → `30 14 * * *`; a number is minutes since midnight. */
function daily(value: string | number): string {
  if (typeof value === "string" && value.includes(":")) {
    const [hours, minutes] = value.split(":");
    return `${minutes} ${hours} * * *`;
  }
  if (typeof value === "number") {
    return `${value % 60} ${Math.floor(value / 60)} * * *`;
  }
  throw new TypeError('every("day").at() expects "HH:MM" or minutes since midnight');
}

function weekdayNames(value: string): string {
  if (value.includes(",")) {
    return value
      .split(",")
      .map((day) => weekdays[day.trim().toLowerCase()] ?? day.trim())
      .join(",");
  }
  return String(weekdays[value.toLowerCase()] ?? value);
}

/** `every("week").at("monday")` → `0 0 * * 1`; names, numbers and lists are accepted. */
function weekly(value: string | number): string {
  if (typeof value === "string") {
    return `0 0 * * ${weekdayNames(value)}`;
  }
  if (typeof value === "number") {
    return `0 0 * * ${value}`;
  }
  throw new TypeError('every("week").at() expects a weekday name, number or list');
}

function unitInterval(value: number, unit: TimeUnit | undefined): Cron.Cron {
  if (unit === "week" || unit === "milliseconds") {
    throw new TypeError(`Unsupported unit: ${unit}`);
  }
  return everyInterval(value, unit as IntervalUnit);
}

/**
 * `every("month").at(1)` → `0 0 1 * *`; `.at("1,15")` → the 1st and 15th at midnight;
 * `.at("1, 9:00")` → 09:00 on the 1st. A last segment with `:` is the time, the rest are days.
 */
function monthly(value: string | number): string {
  if (typeof value === "number") {
    return `0 0 ${value} * *`;
  }
  if (typeof value === "string") {
    const parts = value.split(",").map((part) => part.trim());
    const last = parts.at(-1) ?? "";
    if (last.includes(":")) {
      const [hours, minutes] = last.split(":");
      return `${minutes} ${hours} ${parts.slice(0, -1).join(",")} * *`;
    }
    return `0 0 ${parts.join(",")} * *`;
  }
  throw new TypeError(
    'every("month").at() expects a day of the month, a list of days, or "days, HH:MM"',
  );
}

function at(unit: AtUnit, value: string | number): Cron.Cron {
  switch (unit) {
    case "hours":
      return Cron.parseUnsafe(hourly(value));
    case "day":
      return Cron.parseUnsafe(daily(value));
    case "week":
      return Cron.parseUnsafe(weekly(value));
    case "month":
      return Cron.parseUnsafe(monthly(value));
  }
}

/**
 * A cron schedule without a timezone: `every(5, "minutes")` or `every("day").at("8:00")`.
 * Task registration sets the timezone; `Schedule.cron` uses the host zone directly.
 */
export function every(interval: number, unit: IntervalUnit): Cron.Cron;
export function every(unit: AtUnit): { at: (value: string | number) => Cron.Cron };
export function every(
  value: number | TimeUnit,
  unit?: TimeUnit,
): Cron.Cron | { at: (value: string | number) => Cron.Cron } {
  if (typeof value === "number") {
    return unitInterval(value, unit);
  }
  if (value === "hours" || value === "day" || value === "week" || value === "month") {
    return { at: (options: string | number) => at(value, options) };
  }
  throw new TypeError(`Unsupported unit: ${value}`);
}
