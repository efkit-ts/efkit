import { isRecord } from "./is-record.js";

/**
 * Hands `visit` every `Date` below `value`, in property order. A date changes
 * in place without any write a proxy could observe, so a change records the
 * dates its working copy holds and compares their times before it reuses a patch.
 */
export function datesIn(value: unknown, visit: (date: Date) => void): void {
  if (value instanceof Date) {
    visit(value);
  } else if (isRecord(value) || Array.isArray(value)) {
    for (const item of Object.values(value)) {
      datesIn(item, visit);
    }
  }
}
