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
