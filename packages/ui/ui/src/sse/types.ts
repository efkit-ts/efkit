import type { Context, Layer } from "effect";
import type { Store } from "../store/types.js";

/** A component handler; it may return a value, Promise, generator or Effect. */
export type SseHandler = (event: MessageEvent<string>) => unknown;

export type SseStatus = "idle" | "connecting" | "connected" | "reconnecting" | "closed";

export interface SseOptions extends EventSourceInit {
  /** The endpoint URL; relative URLs resolve against the page. */
  readonly url: string | URL;
  /** Observes native connection errors, including those followed by a reconnect. */
  readonly onError?: ((event: Event) => void) | undefined;
}

export interface SseClient {
  readonly status: SseStatus;
  /** Starts or resumes the endpoint; no-op while an active source exists. */
  connect(): void;
  /** Stops the connection and native retries without removing subscriptions. */
  close(): void;
  /** Subscribes to an exact event name and returns the unsubscribe function. */
  on(name: string, listener: (event: MessageEvent<string>) => void): () => void;
}

export type SseStore = { readonly _tag: "SseStore" };

/** The SSE service token returned by `createSseClient`. */
export interface SseService extends Context.Key<SseService, SseClient> {
  readonly layer: Layer.Layer<SseService | SseStore>;
  /** @internal Used by renderer hooks to follow this connection. */
  readonly store: Context.Key<SseStore, Store<SseStatus>>;
}
