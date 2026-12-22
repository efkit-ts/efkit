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
