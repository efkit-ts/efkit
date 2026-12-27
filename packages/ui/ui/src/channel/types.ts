import type { Context, Layer } from "effect";

/** The event type of a wildcard listener. */
export type ChannelAllEvents = "*";

/** One event of a channel: the event name and its typed payload. */
export type ChannelEvent<Events> = {
  readonly [K in keyof Events & string]: {
    readonly type: K;
    readonly payload: Events[K];
  };
}[keyof Events & string];

/** The listener of one named event; it receives that event's payload. */
export type ChannelListener<Payload> = (payload: Payload) => void;

/** The listener of every event on a channel; it receives the discriminated event union. */
export type ChannelAllListener<Events> = (event: ChannelEvent<Events>) => void;

/** A component handler for one event; it may return a value, Promise, generator or Effect. */
export type ChannelHandler<Payload> = (payload: Payload) => unknown;

/** A component handler for every event; it may return a value, Promise, generator or Effect. */
export type ChannelAllHandler<Events> = (event: ChannelEvent<Events>) => unknown;

/** The channel client: publish events and subscribe to named or wildcard events. */
export interface ChannelClient<Events> {
  readonly name: string;
  /** Delivers an event to local listeners and sends it to other same-origin tabs. */
  emit<K extends keyof Events & string>(type: K, payload: Events[K]): void;
  /** Subscribes to every event and returns the function that stops the subscription. */
  on(type: ChannelAllEvents, listener: ChannelAllListener<Events>): () => void;
  /** Subscribes to one event and returns the function that stops the subscription. */
  on<K extends keyof Events & string>(type: K, listener: ChannelListener<Events[K]>): () => void;
}

/** The cross-tab wire a channel runtime uses; the default uses BroadcastChannel. */
export interface ChannelTransport {
  /** Sends one event to other browsing contexts; local listeners are called separately. */
  publish(type: string, payload: unknown): void;
  /** Subscribes to events from other browsing contexts and returns the unsubscribe function. */
  subscribe(listener: (type: string, payload: unknown) => void): () => void;
  /** Releases the transport's resources. */
  dispose(): void;
}

/** Creates the cross-tab wire for a named channel. */
export type ChannelTransportFactory = (name: string) => ChannelTransport;

/** What a channel declaration takes. */
export interface ChannelOptions {
  /** Overrides the cross-tab wire; defaults to BroadcastChannel when the browser provides it. */
  readonly transport?: ChannelTransportFactory | undefined;
}

/** A channel token: a service key that resolves to its channel client. */
export interface ChannelToken<Events> extends Context.Key<
  ChannelToken<Events>,
  ChannelClient<Events>
> {}

/** The channel service token returned by `createChannel`. */
export type ChannelService<Events> = ChannelToken<Events> & {
  readonly layer: Layer.Layer<ChannelToken<Events>>;
};

/** The hook `createChannelHook` returns for one channel token. */
export interface ChannelHook<Events> {
  (type: ChannelAllEvents, handler: ChannelAllHandler<Events>): void;
  <K extends keyof Events & string>(type: K, handler: ChannelHandler<Events[K]>): void;
}
