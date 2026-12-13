import { eventNamespaces } from "./event-namespaces.js";

/** The parts of a wire `type`: `<prefix>.<namespace>.<event>`. */
export interface EventType {
  readonly prefix: string;
  readonly namespace: string;
  readonly event: string;
}

/** The prefix: dot-separated segments, each a letter then letters, digits, hyphens or underscores. */
const prefixPattern = /^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+$/;

/**
 * Splits a wire `type` at its namespace, the first segment after the first that names one.
 * `undefined` when the type is not `<prefix>.<namespace>.<event>`.
 */
export function parseEventType(type: string): EventType | undefined {
  const parts = type.split(".");
  const at = parts.findIndex((part, index) => index > 0 && eventNamespaces.includes(part));
  if (at < 1) {
    return undefined;
  }
  const prefix = parts.slice(0, at).join(".");
  const event = parts.slice(at + 1).join(".");
  return prefixPattern.test(prefix) && event !== ""
    ? // `at >= 1` and `at < parts.length`: the namespace segment exists.
      { prefix, namespace: parts[at]!, event }
    : undefined;
}
