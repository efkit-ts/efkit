import { walk } from "./walk-pattern.js";
import type { EventPattern } from "./event-pattern.js";

/** Match one key against one pattern; used where no compiled group exists. */
export function matchPattern(
  pattern: EventPattern,
  key: string,
): Record<string, string> | undefined {
  return walk(pattern.segments, key);
}
