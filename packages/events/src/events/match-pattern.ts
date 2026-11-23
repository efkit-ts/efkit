import { walk } from "./walk-pattern.js";
import type { EventPattern } from "./event-pattern.js";

const namespaceOf = (source: string): string => {
  const separator = source.indexOf(":");
  return separator === -1 ? "" : source.slice(0, separator);
};

const bodyOf = (source: string): string => {
  const separator = source.indexOf(":");
  return separator === -1 ? source : source.slice(separator + 1);
};

/** Match one key against one pattern; used where no compiled group exists. */
export function matchPattern(
  pattern: EventPattern,
  key: string,
): Record<string, string> | undefined {
  if (namespaceOf(pattern.source) !== namespaceOf(key)) {
    return undefined;
  }
  return walk(pattern.segments, bodyOf(key));
}
