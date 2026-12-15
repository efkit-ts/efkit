/** The parts of a wire `type`: `<prefix>.<namespace>.<event>`. */
export interface EventType {
  readonly prefix: string;
  readonly namespace: string;
  readonly event: string;
}

/**
 * Splits a wire `type` that carries `prefix` into the namespace after it and the event.
 * `undefined` when the type is not `<prefix>.<namespace>.<event>`.
 */
export function parseEventType(type: string, prefix: string): EventType | undefined {
  if (!type.startsWith(`${prefix}.`)) {
    return undefined;
  }
  const rest = type.slice(prefix.length + 1);
  const at = rest.indexOf(".");
  return at > 0 && at < rest.length - 1
    ? { prefix, namespace: rest.slice(0, at), event: rest.slice(at + 1) }
    : undefined;
}
