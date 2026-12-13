import { vi } from "vitest";

/** The wall clock the adapter reads, set by hand. `restore` gives the real one back. */
export function manualTime(start = 1_000_000) {
  let now = start;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  return {
    advance(millis: number) {
      now += millis;
    },
    restore() {
      vi.restoreAllMocks();
    },
  };
}
