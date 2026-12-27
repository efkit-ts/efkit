import type { CloudEvent } from "@efkit/event-bus";
import type { Context, Layer } from "effect";
import type { WebSocketLike } from "effect/socket/Socket";
import type { ChannelAllEvents, ChannelEvent, ChannelToken } from "../channel/types.js";
import type { Store } from "../store/types.js";

export type WsStore = { readonly _tag: "WsStore" };

/** The events a ws client emits on its channel. */
export interface WsChannelEvents {
  readonly connected: WsEvent<WsConnectedData>;
  readonly disconnected: WsEvent<WsDisconnectedData>;
  readonly [name: string]: WsEvent;
}

/** The WebSocket service token returned by `createWsClient`. */
export interface WsService<Events extends WsChannelEvents = WsChannelEvents> extends Context.Key<
  WsService<Events>,
  WsClient<Events>
> {
  readonly layer: Layer.Layer<WsService<Events> | WsStore | ChannelToken<Events>>;
  /** @internal Used by renderer hooks to follow this connection. */
  readonly store: Context.Key<WsStore, Store<WsState>>;
  /** The channel of this client's events. */
  readonly channel: ChannelToken<Events>;
}

/** The connection state a ws client reports to its readers. */
export type WsStatus = "idle" | "connecting" | "connected" | "reconnecting" | "offline" | "closed";

/** What ended a connection or attempt, and whether another attempt will follow. */
export interface WsCloseInfo {
  readonly code?: number | undefined;
  readonly reason?: string | undefined;
  readonly wasClean: boolean;
  readonly willRetry: boolean;
  /** Milliseconds since the epoch. */
  readonly at: number;
}

export interface WsState {
  readonly status: WsStatus;
  readonly socketId: string | null;
  /** The number of the retry currently pending or attempted; zero before a failure. */
  readonly retryAttempt: number;
  /** Milliseconds since the epoch when the next retry is scheduled, or null. */
  readonly nextRetryAt: number | null;
  readonly lastClose: WsCloseInfo | null;
  readonly error: string | null;
}

/** One event a ws client delivers: a CloudEvent from the server, or a local lifecycle event. */
export interface WsEvent<T = unknown> extends CloudEvent<T> {
  /** The event name: `<namespace>:<event>` for a server event, or `connected`/`disconnected`. */
  readonly name: string;
}

/** The listener a ws client calls for one event. */
export type WsListener = (event: WsEvent) => void;

/** A component handler for one event; it may return a value, Promise, generator or Effect. */
export type WsHandler = (event: WsEvent) => unknown;

/** The data of the local `connected` event. */
export interface WsConnectedData {
  readonly socketId: string;
  /** True when this connection follows a loss, rather than the first connect of the cycle. */
  readonly reconnected: boolean;
}

/** The data of the local `disconnected` event. */
export interface WsDisconnectedData {
  readonly socketId: string | null;
  readonly code?: number | undefined;
  readonly reason?: string | undefined;
  readonly willRetry: boolean;
}

/** What a custom retry policy sees when a connection or attempt ends. */
export interface WsRetryContext {
  readonly code?: number | undefined;
  readonly reason?: string | undefined;
  readonly wasClean: boolean;
  /** The number of retries already scheduled; zero on the first failure. */
  readonly attempt: number;
}

/** Client heartbeat timing, in milliseconds. */
export interface WsHeartbeatOptions {
  /** Idle time before a ping is sent; defaults to 30000. */
  readonly interval?: number | undefined;
  /** Time to wait for any frame after a ping before reconnecting; defaults to 10000. */
  readonly timeout?: number | undefined;
}

/** Builds the browser WebSocket a ws client dials; the default is globalThis.WebSocket. */
export type WsWebSocketConstructor = (
  url: string,
  protocols?: string | readonly string[],
) => WebSocketLike;

export interface WsOptions {
  /** The WebSocket endpoint; relative URLs resolve against the page and default to "/ws". */
  readonly url?: string | URL | (() => string | URL) | undefined;
  /** The application's CloudEvents prefix; defaults to "com.efkit". */
  readonly prefix?: string | undefined;
  /** WebSocket subprotocols. */
  readonly protocols?: string | readonly string[] | undefined;
  /** Reconnects after a retryable close; defaults to true. */
  readonly reconnect?: boolean | undefined;
  /** Base milliseconds between reconnection attempts; defaults to 500. */
  readonly reconnectDelay?: number | undefined;
  /** Maximum milliseconds between reconnection attempts; defaults to 30000. */
  readonly reconnectMaxDelay?: number | undefined;
  /** Maximum retries per disconnect; unlimited when omitted. */
  readonly maxRetries?: number | undefined;
  /** Overrides the default retryable close-code policy. */
  readonly retryOnClose?: ((close: WsRetryContext) => boolean) | undefined;
  /** Heartbeat timing; true uses defaults and false disables it. Defaults to true. */
  readonly heartbeat?: boolean | WsHeartbeatOptions | undefined;
  /** Milliseconds to wait for the socket to open; defaults to 10000. */
  readonly openTimeout?: number | undefined;
  /** A WebSocket constructor; defaults to globalThis.WebSocket in the browser. */
  readonly webSocket?: WsWebSocketConstructor | undefined;
}

/** The WebSocket client service: connection control and exact-name subscriptions. */
export interface WsClient<Events extends WsChannelEvents = WsChannelEvents> {
  /** The id of the open socket, or null while no socket is open. */
  readonly socketId: string | null;
  readonly status: WsStatus;
  /** Starts or resumes the connection; no-op when already connected or connecting. */
  connect(): void;
  /** Closes the connection and stops reconnecting; connect() can reopen it. */
  close(): Promise<void>;
  /** Subscribes to every locally emitted event; returns the unsubscribe function. */
  on(type: ChannelAllEvents, listener: (event: ChannelEvent<Events>) => void): () => void;
  /** Subscribes a listener to one exact event name; returns the unsubscribe function. */
  on<K extends keyof Events & string>(name: K, listener: (event: Events[K]) => void): () => void;
}
