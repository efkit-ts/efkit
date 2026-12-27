import type * as Effect from "effect/Effect";
import type { WsFrame, WsPublishOptions } from "./ws.js";

/** One open connection the hub writes to; its subscription patterns are read at publish time. */
export interface WsHubConnection {
  readonly subscriptions: ReadonlySet<string>;
  readonly write: (frame: WsFrame) => Effect.Effect<void, unknown>;
}

/** Fans published events out to the connections whose subscriptions match. */
export interface WsHub {
  register(connection: WsHubConnection): () => void;
  publish<T>(eventName: string, data: T, options?: WsPublishOptions): Effect.Effect<void, unknown>;
}
