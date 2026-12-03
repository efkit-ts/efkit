import { describe, expect, expectTypeOf, it } from "@effect/vitest";
import { Clock, Effect, Fiber, Schedule } from "effect";
import * as Cron from "effect/Cron";
import { TestClock } from "effect/testing";
import { every } from "../src/lib/every.js";

function fields(cron: Cron.Cron) {
  const list = (values: ReadonlySet<number>) => [...values].sort((left, right) => left - right);
  return {
    seconds: list(cron.seconds),
    minutes: list(cron.minutes),
    hours: list(cron.hours),
    days: list(cron.days),
    months: list(cron.months),
    weekdays: list(cron.weekdays),
  };
}

function minutes(cron: Cron.Cron) {
  const { seconds, minutes: value, hours, days, months, weekdays } = fields(cron);
  expect({ seconds, hours, days, months, weekdays }).toEqual({
    seconds: [0],
    hours: [],
    days: [],
    months: [],
    weekdays: [],
  });
  return value;
}

describe("every", () => {
  it("returns a native Cron without a timezone", () => {
    const cron = every(5, "minutes");
    expectTypeOf(cron).toEqualTypeOf<Cron.Cron>();
    expectTypeOf(every("day").at("8:00")).toEqualTypeOf<Cron.Cron>();
    expect(Cron.isCron(cron)).toBe(true);
    expect(cron.tz._tag).toBe("None");
    expect(minutes(cron)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
  });

  it("keeps the interval grammar for seconds, minutes, hours and days", () => {
    expect(fields(every(10, "seconds"))).toEqual({
      seconds: [0, 10, 20, 30, 40, 50],
      minutes: [],
      hours: [],
      days: [],
      months: [],
      weekdays: [],
    });
    expect(fields(every(2, "hours")).hours).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22]);
    expect(fields(every(3, "day")).days).toEqual([1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31]);
    expect(minutes(every(1, "minutes"))).toEqual([]);
  });

  it("keeps the .at() grammar for hours, days and weekdays", () => {
    expect(minutes(every("hours").at(30))).toEqual([30]);
    expect(minutes(every("hours").at("0,30"))).toEqual([0, 30]);
    expect(minutes(every("hours").at("*/15"))).toEqual([0, 15, 30, 45]);
    expect(fields(every("day").at("14:30"))).toMatchObject({ minutes: [30], hours: [14] });
    expect(fields(every("day").at(900))).toMatchObject({ minutes: [0], hours: [15] });
    expect(fields(every("day").at("9,17:00"))).toMatchObject({ minutes: [0], hours: [9, 17] });
    expect(fields(every("day").at("*/2:00"))).toMatchObject({
      minutes: [0],
      hours: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22],
    });
    expect(fields(every("week").at("monday")).weekdays).toEqual([1]);
    expect(fields(every("week").at("fri")).weekdays).toEqual([5]);
    expect(fields(every("week").at("mon,fri")).weekdays).toEqual([1, 5]);
    expect(fields(every("week").at("Tuesday, 4")).weekdays).toEqual([2, 4]);
    expect(fields(every("week").at(0)).weekdays).toEqual([0]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    "rejects the interval %s",
    (interval) => {
      expect(() => every(interval, "minutes")).toThrow(RangeError);
    },
  );

  it("rejects numeric weeks and subsecond intervals at runtime and in types", () => {
    // @ts-expect-error Numeric week intervals cannot be represented by cron.
    expect(() => every(1, "week")).toThrow("Unsupported unit: week");
    // @ts-expect-error Subsecond intervals cannot be represented by cron.
    expect(() => every(1, "milliseconds")).toThrow("Unsupported unit: milliseconds");
  });

  it("offers .at() only for hours, days and weeks", () => {
    // @ts-expect-error `.at()` accepts only hours, day and week.
    expect(() => every("minutes").at(5)).toThrow("Unsupported unit: minutes");
    // @ts-expect-error `.at()` accepts only hours, day and week.
    expect(() => every("seconds").at(5)).toThrow("Unsupported unit: seconds");
  });

  it("rejects values that are not cron fields", () => {
    expect(() => every("day").at("25:00")).toThrow(Cron.CronParseError);
    expect(() => every("hours").at(61)).toThrow(Cron.CronParseError);
    expect(() => every("week").at("someday")).toThrow(Cron.CronParseError);
    expect(() => every("week").at(8)).toThrow(Cron.CronParseError);
  });

  it("computes the next instants strictly after a date in the host zone", () => {
    const daily = every("day").at("8:00");
    expect(Cron.next(daily, new Date(2027, 0, 1, 0, 0))).toEqual(new Date(2027, 0, 1, 8, 0));
    expect(Cron.next(daily, new Date(2027, 0, 1, 8, 0))).toEqual(new Date(2027, 0, 2, 8, 0));
    // Day steps reset at month boundaries: 31 January, then 1 February.
    const step = every(2, "day");
    const first = Cron.next(step, new Date(2027, 0, 29, 12));
    expect(first).toEqual(new Date(2027, 0, 31));
    expect(Cron.next(step, first)).toEqual(new Date(2027, 1, 1));
  });

  it.effect("drives Schedule.cron under a controlled clock", () =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const start = clock.currentTimeMillisUnsafe();
      const first = Cron.next(every(1, "minutes"), start).getTime();
      const ticks: number[] = [];
      const repeater = yield* Effect.repeat(
        Effect.sync(() => ticks.push(clock.currentTimeMillisUnsafe())),
        Schedule.cron(every(1, "minutes")),
      ).pipe(Effect.forkChild({ startImmediately: true }));
      yield* Effect.yieldNow;
      // `Effect.repeat` runs its effect once before the schedule's first interval.
      expect(ticks).toEqual([start]);
      yield* TestClock.adjust(first - start - 1);
      expect(ticks).toEqual([start]);
      yield* TestClock.adjust(1);
      expect(ticks).toEqual([start, first]);
      yield* TestClock.adjust(30_000);
      expect(ticks).toEqual([start, first]);
      yield* TestClock.adjust(30_000);
      expect(ticks).toEqual([start, first, first + 60_000]);
      yield* Fiber.interrupt(repeater);
    }),
  );
});
