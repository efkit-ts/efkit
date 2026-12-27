import type { Context, Layer } from "effect";
import type { ChannelAllEvents, ChannelEvent, ChannelToken } from "../channel/types.js";
import type { Store } from "../store/types.js";

/** A component handler; it may return a value, Promise, generator or Effect. */
export type SseHandler = (event: MessageEvent<string>) => unknown;

export type SseStatus = "idle" | "connecting" | "connected" | "reconnecting" | "closed";

/** The event map an SSE channel carries: each event name's payload is its native MessageEvent. */
export interface SseChannelEvents {
  readonly message: MessageEvent<string>;
  readonly [name: string]: MessageEvent<string>;
}

export interface SseOptions extends EventSourceInit {
  /** The endpoint URL; relative URLs resolve against the page. */
  readonly url: string | URL;
  /** Observes native connection errors, including those followed by a reconnect. */
  readonly onError?: ((event: Event) => void) | undefined;
}

export interface SseClient<Events extends SseChannelEvents = SseChannelEvents> {
  readonly status: SseStatus;
  /** Starts or resumes the endpoint; no-op while an active source exists. */
  connect(): void;
  /** Stops the connection and native retries without removing subscriptions. */
  close(): void;
  /** Subscribes to every emitted event and returns the unsubscribe function. */
  on(type: ChannelAllEvents, listener: (event: ChannelEvent<Events>) => void): () => void;
  /** Subscribes to an exact event name and returns the unsubscribe function. */
  on<K extends keyof Events & string>(name: K, listener: (event: Events[K]) => void): () => void;
}

export type SseStore = { readonly _tag: "SseStore" };

/** The SSE service token returned by `createSseClient`. */
export interface SseService<Events extends SseChannelEvents = SseChannelEvents> extends Context.Key<
  SseService<Events>,
  SseClient<Events>
> {
  readonly layer: Layer.Layer<SseService<Events> | SseStore | ChannelToken<Events>>;
  /** @internal Used by renderer hooks to follow this connection. */
  readonly store: Context.Key<SseStore, Store<SseStatus>>;
  /** The channel of this client's events. */
  readonly channel: ChannelToken<Events>;
}
