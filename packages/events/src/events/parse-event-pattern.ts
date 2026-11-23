import type { EventPattern, Segment } from "./event-pattern.js";

/** Parameter segments are `{name}` with an identifier-like name; anything else with braces is invalid. */
const paramName = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function parseEventPattern(source: string): EventPattern {
  // The `namespace:` prefix is a whole-string literal; only the event part
  // after the first colon is segmented.
  const separator = source.indexOf(":");
  const body = separator === -1 ? source : source.slice(separator + 1);
  const segments = body.split(".").map((text): Segment => {
    if (text === "*") {
      return { kind: "wildcard" };
    }
    if (text.length >= 3 && text.startsWith("{") && text.endsWith("}")) {
      const name = text.slice(1, -1);
      if (!paramName.test(name)) {
        throw new TypeError(`Invalid event parameter: ${text} in ${source}`);
      }
      return { kind: "param", name };
    }
    if (text === "" || /[*{}]/.test(text)) {
      throw new TypeError(`Invalid event segment: ${text} in ${source}`);
    }
    return { kind: "static", text };
  });
  const seen = new Set<string>();
  for (const segment of segments) {
    if (segment.kind === "param") {
      if (seen.has(segment.name)) {
        throw new TypeError(`Duplicate event parameter: ${segment.name} in ${source}`);
      }
      seen.add(segment.name);
    }
  }
  return { source, segments };
}
