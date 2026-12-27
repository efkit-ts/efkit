import { Context, Effect, Layer } from "effect";
import type { WritableStore } from "../store/types.js";
import type { SseClient, SseOptions, SseService, SseStatus, SseStore } from "./types.js";
import { clientServices } from "../services/client-services.js";
import { createStore } from "../store/store.js";

let sequence = 0;

interface Connection {
  readonly source: EventSource;
  readonly listeners: AbortController;
  readonly keepAlive: boolean;
}

interface Subscription {
  readonly name: string;
  readonly listener: EventListener;
}

function attach({ source }: Connection, { name, listener }: Subscription) {
  source.addEventListener(name, listener);
}

function createClient(
  store: WritableStore<SseStatus>,
  { url, withCredentials = false, onError }: SseOptions,
) {
  let disposed = false;
  let connection: Connection | undefined;
  const subscriptions = new Set<Subscription>();

  function release(status: "idle" | "closed") {
    const active = connection;
    connection = undefined;
    if (active) {
      active.listeners.abort();
      for (const { name, listener } of subscriptions) {
        active.source.removeEventListener(name, listener);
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
    for (const subscription of subscriptions) {
      attach(active, subscription);
    }
    store.set("connecting");
  }

  function assertLive() {
    if (disposed) {
      throw new Error("Cannot use a disposed SseService");
    }
  }

  const on: SseClient["on"] = (name, handler) => {
    assertLive();
    if (!connection && store.get() === "idle") {
      start(false);
    }
    const subscription: Subscription = {
      name,
      listener: (event) => {
        if (event instanceof MessageEvent && typeof event.data === "string") {
          handler(event);
        }
      },
    };
    subscriptions.add(subscription);
    if (connection) {
      attach(connection, subscription);
    }
    return () => {
      if (subscriptions.delete(subscription) && connection) {
        connection.source.removeEventListener(name, subscription.listener);
        if (subscriptions.size === 0 && !connection.keepAlive) {
          release("idle");
        }
      }
    };
  };

  return {
    client: {
      get status() {
        return store.get();
      },
      connect() {
        assertLive();
        if (!connection) {
          start(subscriptions.size === 0);
        }
      },
      close: () => release("closed"),
      on,
    } satisfies SseClient,
    dispose: () => {
      disposed = true;
      release("closed");
      subscriptions.clear();
    },
  };
}

/** Registers an EventSource client layer for browser startup and returns its distinct service token. */
export function createSseClient(options: SseOptions): SseService {
  const id = ++sequence;
  const token = Context.Service<SseService, SseClient>(`efkit/ui/SseService#${id}`);
  const store = Context.Service<SseStore, WritableStore<SseStatus>>(`efkit/ui/SseStore#${id}`);
  const clientLayer = Layer.effect(
    token,
    Effect.gen(function* () {
      const status = yield* store;
      const runtime = createClient(status, options);
      yield* Effect.addFinalizer(() => Effect.sync(runtime.dispose));
      return runtime.client;
    }),
  );
  const layer = Layer.provideMerge(
    clientLayer,
    Layer.sync(store, () => createStore<SseStatus>("idle")),
  );
  clientServices.register(layer);
  return Object.assign(token, { layer, store });
}
