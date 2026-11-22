import { walk } from "./walk-pattern.js";
import type { EventPattern, PatternGroup, PatternHit } from "./event-pattern.js";

const staticCount = (pattern: EventPattern) =>
  pattern.segments.reduce((count, s) => count + (s.kind === "static" ? 1 : 0), 0);

const specificity = (a: EventPattern, b: EventPattern) =>
  staticCount(b) - staticCount(a) || b.segments.length - a.segments.length;

/** True when two patterns can both match the same key: equal arity and statics never disagree. */
const overlaps = (a: EventPattern, b: EventPattern) =>
  a.segments.length === b.segments.length &&
  a.segments.every((left, index) => {
    const right = b.segments[index]!;
    return !(left.kind === "static" && right.kind === "static" && left.text !== right.text);
  });

/**
 * Specificity-ordered flat scan over precompiled matchers: static before
 * parameter before wildcard, ties by declaration order. The walk counts key
 * segments with indexOf, fast-rejects on arity and first static segment, and
 * compares segment-by-segment without splitting the key. The frozen params
 * object is the only allocation, and only on a hit.
 */
export function patternGroup<T>(
  candidates: readonly { readonly pattern: EventPattern; readonly value: T }[],
): PatternGroup<T> {
  const order = new Map(candidates.map((candidate, position) => [candidate, position]));
  const ordered = [...candidates].sort(
    (a, b) => specificity(a.pattern, b.pattern) || order.get(a)! - order.get(b)!,
  );
  for (let i = 0; i < ordered.length; i += 1) {
    for (let j = i + 1; j < ordered.length; j += 1) {
      if (overlaps(ordered[i]!.pattern, ordered[j]!.pattern)) {
        throw new Error(
          `Ambiguous event patterns: ${ordered[i]!.pattern.source} and ${ordered[j]!.pattern.source}`,
        );
      }
    }
  }
  const compiled = ordered.map((entry) => ({
    value: entry.value,
    segments: entry.pattern.segments,
    arity: entry.pattern.segments.length,
    firstStatic: entry.pattern.segments.find(
      (segment): segment is { kind: "static"; text: string } => segment.kind === "static",
    )?.text,
  }));
  return {
    select(key: string): PatternHit<T> | undefined {
      let count = 1;
      for (let i = key.indexOf("."); i !== -1; i = key.indexOf(".", i + 1)) {
        count += 1;
      }
      matchers: for (const matcher of compiled) {
        if (matcher.arity !== count) {
          continue;
        }
        if (matcher.firstStatic !== undefined && !key.includes(matcher.firstStatic)) {
          continue;
        }
        const params = walk(matcher.segments, key);
        if (params !== undefined) {
          return { value: matcher.value, params: Object.freeze(params) };
        }
        continue matchers;
      }
      return undefined;
    },
  };
}
