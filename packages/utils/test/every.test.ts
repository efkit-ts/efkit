import { describe, expect, it } from "vitest";
import { every } from "../src/lib/every.js";

describe("every", () => {
  it.each([1, 2])("rejects numeric week intervals (%i)", (interval) => {
    // @ts-expect-error Numeric week intervals cannot be represented by cron.
    expect(() => every(interval, "week")).toThrow("Unsupported unit: week");
  });

  it("preserves weekly weekday schedules and supported intervals", () => {
    expect(every("week").at("monday")).toBe("0 0 * * 1");
    expect(every(5, "minutes")).toBe("*/5 * * * *");
  });
});
