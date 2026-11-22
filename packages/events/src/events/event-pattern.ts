
/** One compiled segment of an event pattern. */
type Segment =
  | { readonly kind: "static"; readonly text: string }
  | { readonly kind: "param"; readonly name: string }
  | { readonly kind: "wildcard" };

export interface EventPattern {
  /** Declared pattern body, used for diagnostics. */
  readonly source: string;
  readonly segments: readonly Segment[];
}

/** A handler compiled against one pattern; `select` receives frozen params on a hit. */
export interface PatternHit<T> {
  readonly value: T;
  readonly params: Readonly<Record<string, string>>;
}

export interface PatternGroup<T> {
  readonly select: (key: string) => PatternHit<T> | undefined;
}

/** A declaration is a pattern when any segment carries `{name}` or `*`. */
export function isPattern(source: string): boolean {
  return /[*{}]/.test(source);
}

/**
 * Derive the routing key for a decoded transport message: the message itself
 * when it is the event-name string, its `eventName` property when the codec
 * normalizes envelopes, otherwise nothing (no handler). Transports hand this
 * key to selection; the decoded value still reaches the context untouched.
 */
export function eventRoutingKey(message: unknown): unknown {
  if (typeof message === "string") {
    return message;
  }
  if (message !== null && typeof message === "object") {
    const { eventName } = message as { readonly eventName?: unknown };
    if (typeof eventName === "string") {
      return eventName;
    }
  }
  return undefined;
}

/** Parameter segments are `{name}` with an identifier-like name; anything else with braces is invalid. */
const paramName = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function parseEventPattern(source: string): EventPattern {
  const segments = source.split(".").map((text): Segment => {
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

const walk = (
  segments: readonly Segment[],
  key: string,
): Record<string, string> | undefined => {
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
};

/** Match one key against one pattern; used where no compiled group exists. */
export function matchPattern(
  pattern: EventPattern,
  key: string,
): Record<string, string> | undefined {
  return walk(pattern.segments, key);
}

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
