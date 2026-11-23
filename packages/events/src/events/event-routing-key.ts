/**
 * Derive the routing key for a decoded transport message. Routed messages
 * are envelope objects extending the event-metadata shape: the key is their
 * `eventName` property. A bare string is application data, never an event;
 * messages without a string `eventName` have no key (no handler).
 */
export function eventRoutingKey(message: unknown): unknown {
  if (message !== null && typeof message === "object") {
    const { eventName } = message as { readonly eventName?: unknown };
    if (typeof eventName === "string") {
      return eventName;
    }
  }
  return undefined;
}
