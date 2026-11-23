import type { Segment } from "./event-pattern.js";

/** Walk a key segment-by-segment against compiled segments; params only on a hit. */
export function walk(
  segments: readonly Segment[],
  key: string,
): Record<string, string> | undefined {
  let count = 1;
  for (let index = key.indexOf("."); index !== -1; index = key.indexOf(".", index + 1)) {
    count += 1;
  }
  if (segments.length !== count) {
    return undefined;
  }
  const params: Record<string, string> = {};
  let position = 0;
  for (let s = 0; s < segments.length; s += 1) {
    const last = s === segments.length - 1;
    const end = last ? key.length : key.indexOf(".", position);
    if (end === -1) {
      return undefined;
    }
    const segment = segments[s]!;
    if (segment.kind === "static") {
      if (!key.startsWith(segment.text, position) || end - position !== segment.text.length) {
        return undefined;
      }
    } else if (end === position) {
      return undefined;
    } else if (segment.kind === "param") {
      params[segment.name] = key.slice(position, end);
    }
    position = end + 1;
  }
  return params;
}
