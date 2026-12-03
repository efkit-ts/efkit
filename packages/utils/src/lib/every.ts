export type TimeUnit = "milliseconds" | "seconds" | "minutes" | "hours" | "day" | "week";

function formatHourly(value: string | number): string {
  // every("hours").at(30) → "30 * * * *"
  // every("hours").at("0,30") → "0,30 * * * *"
  // every("hours").at("*/15") → "*/15 * * * *"
  if (typeof value === "number" || typeof value === "string") {
    return `${value} * * * *`;
  }
  throw new Error("Invalid .at() for hours");
}

function formatDaily(value: string | number): string {
  // every("day").at("14:30") → "30 14 * * *"
  // every("day").at("9,17:00") → "0 9,17 * * *"
  // every("day").at("*/2:00") → "0 */2 * * *"
  if (typeof value === "string" && value.includes(":")) {
    const [h, m] = value.split(":");
    return `${m} ${h} * * *`;
  }
  if (typeof value === "number") {
    const h = Math.floor(value / 60);
    const m = value % 60;
    return `${m} ${h} * * *`;
  }
  throw new Error("Invalid .at() for day");
}

function parseDayNames(value: string, days: Record<string, number>): string {
  if (value.includes(",")) {
    const dayValues = value
      .split(",")
      .map((d) => {
        const dayNum = days[d.trim().toLowerCase()];
        return dayNum ?? d.trim();
      })
      .join(",");
    return dayValues;
  }

  const d = days[value.toLowerCase()];
  if (d !== undefined) {
    return String(d);
  }
  return value;
}

function formatWeekly(value: string | number): string {
  const days: Record<string, number> = {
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

  if (typeof value === "string") {
    const dayValues = parseDayNames(value, days);
    return `0 0 * * ${dayValues}`;
  }

  if (typeof value === "number") {
    return `0 0 * * ${value}`;
  }
  throw new Error("Invalid .at() for week");
}

export function every(interval: number, unit: Exclude<TimeUnit, "milliseconds" | "week">): string;
export function every(unit: Exclude<TimeUnit, "milliseconds">): {
  at: (value: string | number) => string;
};
export function every(
  arg1: number | TimeUnit,
  arg2?: TimeUnit,
): string | { at: (value: string | number) => string } {
  if (typeof arg1 === "number" && arg2) {
    const interval = arg1;
    const unit = arg2;

    switch (unit) {
      case "seconds":
        return `*/${interval} * * * * *`; // 6-field cron
      case "minutes":
        return `*/${interval} * * * *`;
      case "hours":
        return `0 */${interval} * * *`;
      case "day":
        return `0 0 */${interval} * *`;
      default:
        throw new Error(`Unsupported unit: ${unit}`);
    }
  }

  if (typeof arg1 === "string") {
    const unit = arg1;

    return {
      at: (value: string | number): string => {
        switch (unit) {
          case "hours":
            return formatHourly(value);
          case "day":
            return formatDaily(value);
          case "week":
            return formatWeekly(value);
          default:
            throw new Error(`Unsupported unit: ${unit}`);
        }
      },
    };
  }

  throw new Error("Invalid arguments to every()");
}
