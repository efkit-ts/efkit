import { Context, Effect, Layer } from "effect";
import type { ChannelClient, ChannelEvent, ChannelToken } from "../channel/types.js";
import type { WritableStore } from "../store/types.js";
import type {
  SseChannelEvents,
  SseClient,
  SseOptions,
  SseService,
  SseStatus,
  SseStore,
} from "./types.js";
import { ALL_EVENTS } from "../channel/all-events.js";
import { createChannelRuntime } from "../channel/channel-runtime.js";
import { localChannelTransport } from "../channel/local-transport.js";
import { clientServices } from "../services/client-services.js";
import { createStore } from "../store/store.js";

let sequence = 0;

interface Connection {
  readonly source: EventSource;
  readonly listeners: AbortController;
  readonly keepAlive: boolean;
}

interface NativeSubscription {
  readonly name: string;
  readonly listener: EventListener;
}

function attach({ source }: Connection, { name, listener }: NativeSubscription) {
  source.addEventListener(name, listener);
}

function createClient<Events extends SseChannelEvents>(
  store: WritableStore<SseStatus>,
  { url, withCredentials = false, onError }: SseOptions,
  channelName: string,
) {
  const channel = createChannelRuntime<Events>(channelName, {
    transport: localChannelTransport,
  });
  let disposed = false;
  let connection: Connection | undefined;
  const nativeListeners = new Map<string, NativeSubscription>();

  function release(status: "idle" | "closed") {
    const active = connection;
    connection = undefined;
    if (active) {
      active.listeners.abort();
      for (const subscription of nativeListeners.values()) {
        active.source.removeEventListener(subscription.name, subscription.listener);
      }
      active.source.close();
    }
    store.set(status);
  }

  function start(keepAlive: boolean) {
    const source = new EventSource(url, { withCredentials });
    const listeners = new AbortController();
    const active = { source, listeners, keepAlive };
    connection = active;
    const options = { signal: listeners.signal };
    source.addEventListener(
      "open",
      (event) => {
        if (!(event instanceof MessageEvent)) {
          store.set("connected");
        }
      },
      options,
    );
    source.addEventListener(
      "error",
      (event) => {
        if (event instanceof MessageEvent) {
          return;
        }
        const terminal = source.readyState === EventSource.CLOSED;
        if (terminal) {
          release("closed");
        } else {
          store.set("reconnecting");
        }
        if (onError) {
          onError(event);
        } else if (terminal) {
          console.error("EventSource connection failed", event);
        }
      },
      options,
    );
    for (const subscription of nativeListeners.values()) {
      attach(active, subscription);
    }
    store.set("connecting");
  }

  function assertLive() {
    if (disposed) {
      throw new Error("Cannot use a disposed SseService");
    }
  }

  function subscribeNative(name: string) {
    if (nativeListeners.has(name)) {
      return;
    }
    const subscription: NativeSubscription = {
      name,
      listener: (event) => {
        if (event instanceof MessageEvent && typeof event.data === "string") {
          channel.client.emit(
            name as keyof Events & string,
            event as Events[keyof Events & string],
          );
        }
      },
    };
    nativeListeners.set(name, subscription);
    if (connection) {
      attach(connection, subscription);
    }
  }

  function unsubscribeNative(name: string) {
    const subscription = nativeListeners.get(name);
    if (!subscription) {
      return;
    }
    nativeListeners.delete(name);
    if (connection) {
      connection.source.removeEventListener(subscription.name, subscription.listener);
    }
  }

  const stopSubscribe = channel.onSubscribe((name) => {
    if (name === ALL_EVENTS) {
      return;
    }
    subscribeNative(name);
    if (!connection && store.get() === "idle") {
      start(false);
    }
  });

  const stopUnsubscribe = channel.onUnsubscribe((name) => {
    if (name === ALL_EVENTS) {
      return;
    }
    unsubscribeNative(name);
    if (nativeListeners.size === 0 && connection && !connection.keepAlive) {
      release("idle");
    }
  });

  const on = (name: string, listener: (event: never) => void): (() => void) => {
    assertLive();
    if (name === ALL_EVENTS) {
      return channel.client.on(ALL_EVENTS, listener as (event: ChannelEvent<Events>) => void);
    }
    return channel.client.on(
      name as keyof Events & string,
      listener as (event: Events[keyof Events & string]) => void,
    );
  };

  const client = {
    get status() {
      return store.get();
    },
    connect() {
      assertLive();
      if (!connection) {
        start(nativeListeners.size === 0);
      }
    },
    close: () => release("closed"),
    on,
  } as unknown as SseClient<Events>;

  return {
    client,
    channel: channel.client,
    dispose: () => {
      disposed = true;
      stopSubscribe();
      stopUnsubscribe();
      release("closed");
      nativeListeners.clear();
      channel.dispose();
    },
  };
}

/** Registers an EventSource client layer for browser startup and returns its distinct service token. */
export function createSseClient<Events extends SseChannelEvents = SseChannelEvents>(
  options: SseOptions,
): SseService<Events> {
  const id = ++sequence;
  const token = Context.Service<SseService<Events>, SseClient<Events>>(`efkit/ui/SseService#${id}`);
  const store = Context.Service<SseStore, WritableStore<SseStatus>>(`efkit/ui/SseStore#${id}`);
  const channel = Context.Service<ChannelToken<Events>, ChannelClient<Events>>(
    `efkit/ui/SseChannel#${id}`,
  );
  const clientLayer = Layer.effectContext(
    Effect.gen(function* () {
      const status = yield* store;
      const runtime = createClient<Events>(status, options, `efkit:ui/sse#${id}`);
      yield* Effect.addFinalizer(() => Effect.sync(runtime.dispose));
      return Context.make(token, runtime.client).pipe(Context.add(channel, runtime.channel));
    }),
  );
  const layer = Layer.provideMerge(
    clientLayer,
    Layer.sync(store, () => createStore<SseStatus>("idle")),
  );
  clientServices.register(layer);
  return Object.assign(token, { layer, store, channel });
}
