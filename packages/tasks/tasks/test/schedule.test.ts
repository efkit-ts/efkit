import type { TaskPlan } from "@efkit/tasks";
import { InvalidTaskInput } from "@efkit/tasks";
import { UnknownTask } from "@efkit/tasks";
import { InvalidTaskSchedule } from "@efkit/tasks";
import {
  assertPortableCron,
  every,
  firstOccurrence,
  normalizeCron,
  snapshotJson,
  taskBackendKeys,
} from "@efkit/tasks";
import { Option } from "effect";
import { DateTime } from "effect";
import * as Cron from "effect/Cron";
import { describe, expect, it } from "vitest";
import { prepareSchedule } from "../src/schedules/prepare-schedule.js";

const utc = (iso: string) => Date.parse(iso);

describe("normalizeCron", () => {
  it("parses five- and six-field expressions into UTC by default", () => {
    const five = normalizeCron("0 9 * * 1");
    expect(five.timezone).toBe("UTC");
    expect(five.text).toBe("0 0 9 * * 1");
    expect(Cron.next(five.cron, utc("2027-01-04T09:00:00Z")).toISOString()).toBe(
      "2027-01-11T09:00:00.000Z",
    );
    const six = normalizeCron("*/10 * * * * *");
    expect(six.text).toBe("0-50/10 * * * * *");
    expect(Cron.next(six.cron, utc("2027-01-04T09:00:05Z")).toISOString()).toBe(
      "2027-01-04T09:00:10.000Z",
    );
  });

  it("accepts the Cron every() returns and gives it the requested zone", () => {
    const zoned = normalizeCron(every("day").at("8:00"), { timezone: "Asia/Bangkok" });
    expect(zoned.timezone).toBe("Asia/Bangkok");
    // 08:00 in Bangkok is 01:00 UTC, whatever the host zone is.
    expect(Cron.next(zoned.cron, utc("2027-01-04T01:00:00Z")).toISOString()).toBe(
      "2027-01-05T01:00:00.000Z",
    );
    expect(Cron.next(zoned.cron, utc("2027-01-04T00:59:59Z")).toISOString()).toBe(
      "2027-01-04T01:00:00.000Z",
    );
    // `every()` leaves the zone unset, so the same expression follows the zone it is given.
    const utcCron = normalizeCron(every("day").at("8:00"));
    expect(Cron.next(utcCron.cron, utc("2027-01-04T08:00:00Z")).toISOString()).toBe(
      "2027-01-05T08:00:00.000Z",
    );
  });

  it("keeps a native Cron's own zone and requires agreement with the timezone option", () => {
    const own = normalizeCron(Cron.parseUnsafe("0 9 * * *", "America/New_York"));
    expect(own.timezone).toBe("America/New_York");
    expect(Cron.next(own.cron, utc("2027-01-04T14:00:00Z")).toISOString()).toBe(
      "2027-01-05T14:00:00.000Z",
    );
    // Case and spacing do not make another zone.
    expect(normalizeCron(Cron.parseUnsafe("0 9 * * *", "UTC"), { timezone: "utc" }).timezone).toBe(
      "UTC",
    );
    expect(() =>
      normalizeCron(Cron.parseUnsafe("0 9 * * *", "Asia/Bangkok"), { timezone: "UTC" }),
    ).toThrow(InvalidTaskSchedule);
    expect(() =>
      normalizeCron(Cron.parseUnsafe("0 9 * * *", "Asia/Bangkok"), { timezone: "Asia/Bangkok" }),
    ).not.toThrow();
  });

  it("rejects what it cannot evaluate: bad expressions, unknown zones and offsets", () => {
    expect(() => normalizeCron("not a cron")).toThrow(InvalidTaskSchedule);
    try {
      normalizeCron("not a cron");
      expect.unreachable("an invalid expression must throw");
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidTaskSchedule);
      expect((error as { cause?: unknown }).cause).toBeInstanceOf(Cron.CronParseError);
    }
    expect(() => normalizeCron("61 * * * *")).toThrow(InvalidTaskSchedule);
    expect(() => normalizeCron("* * * * * * *")).toThrow(InvalidTaskSchedule);
    expect(() => normalizeCron("0 9 * * *", { timezone: "Mars/Olympus" })).toThrow(
      /not a named timezone/,
    );
    expect(() => normalizeCron("0 9 * * *", { timezone: "+07:00" })).toThrow(/not a UTC offset/);
    expect(() => normalizeCron(Cron.parseUnsafe("0 9 * * *", "+07:00"))).toThrow(
      /not a UTC offset/,
    );
    expect(() => normalizeCron(42 as never)).toThrow(InvalidTaskSchedule);
  });

  it("keeps the native day matching and overlap policy when it adds a zone", () => {
    const both = Cron.make({
      minutes: [0],
      hours: [9],
      days: [1],
      months: [],
      weekdays: [1],
      and: true,
      onDstOverlap: "later",
    });
    const rebuilt = normalizeCron(both);
    expect(DateTime.zoneToString(Option.getOrThrow(rebuilt.cron.tz))).toBe("UTC");
    expect("and" in rebuilt.cron && rebuilt.cron.and).toBe(true);
    expect(rebuilt.cron.onDstOverlap).toBe("later");
    // Both must match: 1 February 2027 is the first Monday falling on the first of a month.
    expect(Cron.next(rebuilt.cron, utc("2027-01-01T09:00:00Z")).toISOString()).toBe(
      "2027-02-01T09:00:00.000Z",
    );
    const either = normalizeCron(
      Cron.make({ minutes: [0], hours: [9], days: [1], months: [], weekdays: [1] }),
    );
    expect(Cron.next(either.cron, utc("2027-01-01T09:00:00Z")).toISOString()).toBe(
      "2027-01-04T09:00:00.000Z",
    );
  });
});

describe("persistent cron restrictions", () => {
  it("rejects day and weekday together and non-default overlap policies", () => {
    expect(() => assertPortableCron(normalizeCron("0 9 1 * 1"), "x")).toThrow(
      /restricts both day of month and weekday/,
    );
    expect(() =>
      assertPortableCron(
        normalizeCron(
          Cron.make({
            minutes: [0],
            hours: [9],
            days: [],
            months: [],
            weekdays: [],
            onDstOverlap: "both",
          }),
        ),
        "x",
      ),
    ).toThrow(/daylight-overlap policy/);
    expect(() => assertPortableCron(normalizeCron("0 9 * * 1"), "x")).not.toThrow();
    expect(() => assertPortableCron(normalizeCron("0 9 1 * *"), "x")).not.toThrow();
  });
});

describe("firstOccurrence", () => {
  const daily = normalizeCron(every("day").at("8:00")).cron;

  it("is strictly after now", () => {
    expect(firstOccurrence(daily, utc("2027-01-04T08:00:00Z"))).toBe(utc("2027-01-05T08:00:00Z"));
    expect(firstOccurrence(daily, utc("2027-01-04T07:59:59.999Z"))).toBe(
      utc("2027-01-04T08:00:00Z"),
    );
  });

  it("starts at a later startFrom, which may itself be the first occurrence", () => {
    const now = utc("2026-12-01T00:00:00Z");
    expect(firstOccurrence(daily, now, utc("2027-01-04T08:00:00Z"))).toBe(
      utc("2027-01-04T08:00:00Z"),
    );
    expect(firstOccurrence(daily, now, utc("2027-01-04T08:00:00.001Z"))).toBe(
      utc("2027-01-05T08:00:00Z"),
    );
    // A startFrom in the past or equal to now changes nothing: the next occurrence after now.
    expect(firstOccurrence(daily, now, now - 86_400_000)).toBe(utc("2026-12-01T08:00:00Z"));
    expect(firstOccurrence(daily, now, now)).toBe(utc("2026-12-01T08:00:00Z"));
  });
});

describe("every month", () => {
  const fields = (cron: Cron.Cron) => ({
    minutes: [...cron.minutes],
    hours: [...cron.hours],
    days: [...cron.days],
    months: [...cron.months],
  });

  it("builds the first day, a list of days, and a time on those days", () => {
    expect(fields(every("month").at(1))).toEqual({
      minutes: [0],
      hours: [0],
      days: [1],
      months: [],
    });
    expect(fields(every("month").at("1,15"))).toEqual({
      minutes: [0],
      hours: [0],
      days: [1, 15],
      months: [],
    });
    expect(fields(every("month").at("1, 9:00"))).toEqual({
      minutes: [0],
      hours: [9],
      days: [1],
      months: [],
    });
    const firstAtNine = normalizeCron(every("month").at("1, 9:00")).cron;
    expect(Cron.next(firstAtNine, utc("2026-12-04T00:00:00Z")).toISOString()).toBe(
      "2027-01-01T09:00:00.000Z",
    );
    expect(Cron.next(firstAtNine, utc("2027-01-01T09:00:00Z")).toISOString()).toBe(
      "2027-02-01T09:00:00.000Z",
    );
    expect(() => every("month").at("32")).toThrow(Cron.CronParseError);
    expect(() => every("month").at("1, 25:00")).toThrow(Cron.CronParseError);
    expect(() => every("month").at("monday")).toThrow(Cron.CronParseError);
  });

  it("steps months from January and resets at year boundaries", () => {
    expect(fields(every(3, "month"))).toEqual({
      minutes: [0],
      hours: [0],
      days: [1],
      months: [1, 4, 7, 10],
    });
    const quarterly = normalizeCron(every(3, "month")).cron;
    expect(Cron.next(quarterly, utc("2027-01-01T00:00:00Z")).toISOString()).toBe(
      "2027-04-01T00:00:00.000Z",
    );
    expect(Cron.next(quarterly, utc("2027-10-01T00:00:00Z")).toISOString()).toBe(
      "2028-01-01T00:00:00.000Z",
    );
    expect(() => every(0, "month")).toThrow(RangeError);
  });
});

const Model = { orderId: 1 };
const plan: TaskPlan = Object.freeze({
  owner: class Owner {},
  handlers: Object.freeze([]),
  tasks: new Map([
    [
      "refund-order",
      {
        name: "refund-order",
        handler: class H {
          handle() {}
        },
        schema: Model as never,
      },
    ],
  ]),
  schedules: Object.freeze([]),
  scheduleIds: new Set(["daily-report"]),
  timezone: undefined,
});

describe("prepareSchedule", () => {
  const now = utc("2026-12-04T00:00:00Z");

  it("validates the JSON input once and snapshots it", () => {
    const input = { orderId: 4, action: { deep: ["refund"] } };
    const prepared = prepareSchedule(
      plan,
      "refund-order",
      { id: "refund-4", at: new Date("2026-12-10T09:00:00Z") },
      input,
      now,
    );
    expect(prepared).toMatchObject({ id: "refund-4", task: "refund-order", repeat: undefined });
    expect(prepared.first).toBe(utc("2026-12-10T09:00:00Z"));
    expect(Object.isFrozen(prepared)).toBe(true);
    expect(Object.isFrozen(prepared.input)).toBe(true);
    expect(() => {
      (prepared.input as { orderId: number }).orderId = 5;
    }).toThrow();
    input.orderId = 9;
    expect(prepared.input).toEqual({ orderId: 4, action: { deep: ["refund"] } });
    expect(() =>
      prepareSchedule(plan, "refund-order", { id: "x", at: new Date() }, { when: new Date() }, now),
    ).toThrow(InvalidTaskInput);
    expect(() =>
      prepareSchedule(plan, "refund-order", { id: "x", at: new Date() }, undefined, now),
    ).toThrow(InvalidTaskInput);
  });

  it("computes the first occurrence of a repeat from at, or from the call", () => {
    const weekly = { id: "water", at: new Date("2027-01-04T00:00:00Z"), repeat: "0 9 * * 1" };
    // 4 January 2027 is a Monday: the boundary itself is eligible.
    expect(prepareSchedule(plan, "refund-order", weekly, Model, now).first).toBe(
      utc("2027-01-04T09:00:00Z"),
    );
    const justAfter = {
      id: "water",
      at: new Date("2027-01-04T09:00:00.001Z"),
      repeat: "0 9 * * 1",
    };
    expect(prepareSchedule(plan, "refund-order", justAfter, Model, now).first).toBe(
      utc("2027-01-11T09:00:00Z"),
    );
    // `repeat` alone starts from the call: 4 December 2026 is a Friday.
    expect(
      prepareSchedule(plan, "refund-order", { id: "water", repeat: "0 9 * * 1" }, Model, now).first,
    ).toBe(utc("2026-12-07T09:00:00Z"));
    // A past `at` with no repeat runs as soon as the worker can.
    expect(
      prepareSchedule(plan, "refund-order", { id: "late", at: new Date(now - 5_000) }, Model, now)
        .first,
    ).toBe(now - 5_000);
  });

  it("evaluates a schedule without its own zone in the application's timezone", () => {
    const bangkok = Object.freeze({ ...plan, timezone: "Asia/Bangkok" });
    const plain = prepareSchedule(
      bangkok,
      "refund-order",
      { id: "morning", repeat: "0 0 8 * * *" },
      Model,
      now,
    );
    expect(plain.repeat?.timezone).toBe("Asia/Bangkok");
    // 08:00 in Bangkok is 01:00 UTC on the same day.
    expect(plain.first).toBe(utc("2026-12-04T01:00:00Z"));
    const own = prepareSchedule(
      bangkok,
      "refund-order",
      { id: "morning", repeat: "0 0 8 * * *", timezone: "Europe/Paris" },
      Model,
      now,
    );
    expect(own.repeat?.timezone).toBe("Europe/Paris");
    const carried = prepareSchedule(
      bangkok,
      "refund-order",
      { id: "morning", repeat: Cron.parseUnsafe("0 0 8 * * *", "Europe/Paris") },
      Model,
      now,
    );
    expect(carried.repeat?.timezone).toBe("Europe/Paris");
    expect(
      prepareSchedule(plan, "refund-order", { id: "morning", repeat: "0 0 8 * * *" }, Model, now)
        .repeat?.timezone,
    ).toBe("UTC");
  });

  it("rejects what a schedule cannot be built from", () => {
    const at = new Date(now + 60_000);
    expect(() => prepareSchedule(plan, "daily-report", { id: "x", at }, {}, now)).toThrow(
      UnknownTask,
    );
    expect(() => prepareSchedule(plan, "refund-order", { id: "", at }, Model, now)).toThrow(
      InvalidTaskSchedule,
    );
    expect(() => prepareSchedule(plan, "refund-order", { id: "a:b", at }, Model, now)).toThrow(
      InvalidTaskSchedule,
    );
    expect(() =>
      prepareSchedule(plan, "refund-order", { id: "daily-report", at }, Model, now),
    ).toThrow(/belongs to an @OnSchedule handler/);
    expect(() => prepareSchedule(plan, "refund-order", { id: "x" }, Model, now)).toThrow(
      /needs "at" or "repeat"/,
    );
    expect(() =>
      prepareSchedule(plan, "refund-order", { id: "x", at: new Date("nope") }, Model, now),
    ).toThrow(/valid Date/);
    expect(() =>
      prepareSchedule(
        plan,
        "refund-order",
        { id: "x", at: "2027-01-01" as unknown as Date },
        Model,
        now,
      ),
    ).toThrow(/valid Date/);
    expect(() =>
      prepareSchedule(plan, "refund-order", { id: "x", repeat: "every day" }, Model, now),
    ).toThrow(InvalidTaskSchedule);
    expect(() =>
      prepareSchedule(
        plan,
        "refund-order",
        { id: "x", repeat: "0 9 * * *", timezone: "Mars/Olympus" },
        Model,
        now,
      ),
    ).toThrow(/not a named timezone/);
  });
});

describe("snapshotJson", () => {
  it("accepts plain JSON and rejects what a backend would change", () => {
    expect(snapshotJson({ a: [1, "x", null, true], b: { c: {} } })).toEqual({
      valid: true,
      value: { a: [1, "x", null, true], b: { c: {} } },
    });
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const sparse: unknown[] = [];
    sparse[1] = 1;
    const rejected: unknown[] = [
      undefined,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      10n,
      () => 1,
      Symbol("s"),
      new Date(),
      new Map(),
      { nested: { deep: [undefined] } },
      { fn: () => 1 },
      { [Symbol("s")]: 1 },
      cyclic,
      sparse,
    ];
    for (const value of rejected) {
      expect(snapshotJson(value)).toMatchObject({ valid: false });
    }
    // A frozen deep copy: later mutation of the caller's value changes nothing.
    const source = { list: [{ n: 1 }] };
    const snapshot = snapshotJson(source);
    source.list[0]!.n = 2;
    expect(snapshot).toEqual({ valid: true, value: { list: [{ n: 1 }] } });
  });
});

describe("taskBackendKeys", () => {
  it("derives keys that stay apart and identical across instances", () => {
    expect(taskBackendKeys.manual("a-b")).not.toBe(taskBackendKeys.manual("a"));
    expect(taskBackendKeys.schedule("ns", "b")).toBe("efkit-schedule-2-ns-1-b");
    expect(taskBackendKeys.scheduled("ns", "b")).toBe("efkit-scheduled-2-ns-1-b");
    expect(taskBackendKeys.schedule("n", "s-b")).not.toBe(taskBackendKeys.schedule("ns", "b"));
  });
});

it("resolves the canonical zone id the same way DateTime does", () => {
  expect(DateTime.zoneToString(DateTime.zoneMakeNamedUnsafe("utc"))).toBe("UTC");
});
