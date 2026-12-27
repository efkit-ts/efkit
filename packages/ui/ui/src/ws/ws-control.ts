export type WsControlAction = "subscribe" | "unsubscribe" | "ping" | "pong";

function frame(action: WsControlAction, pattern?: string): string {
  return JSON.stringify(
    pattern === undefined ? { efkit: "ws", action } : { efkit: "ws", action, pattern },
  );
}

/** Encodes and recognizes the non-CloudEvent control frames of the WebSocket protocol. */
export const wsControl = {
  subscribe: (pattern: string): string => frame("subscribe", pattern),
  unsubscribe: (pattern: string): string => frame("unsubscribe", pattern),
  ping: (): string => frame("ping"),
  pong: (): string => frame("pong"),
  actionOf(value: unknown): WsControlAction | undefined {
    if (typeof value !== "object" || value === null) {
      return undefined;
    }
    const record = value as Record<string, unknown>;
    if (record.efkit !== "ws") {
      return undefined;
    }
    const action = record.action;
    return action === "subscribe" ||
      action === "unsubscribe" ||
      action === "ping" ||
      action === "pong"
      ? action
      : undefined;
  },
};
