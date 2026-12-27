import type { CloudEvent } from "@efkit/event-bus";
import { CloudEventCodec, parseEventType } from "@efkit/events";
import { Effect, Fiber } from "effect";
import type { ChannelClient, ChannelEvent } from "../channel/types.js";
import type { WritableStore } from "../store/types.js";
import type {
  WsChannelEvents,
  WsClient,
  WsCloseInfo,
  WsDisconnectedData,
  WsEvent,
  WsOptions,
  WsState,
  WsStatus,
} from "./types.js";
import { ALL_EVENTS } from "../channel/all-events.js";
import { createChannelRuntime } from "../channel/channel-runtime.js";
import { localChannelTransport } from "../channel/local-transport.js";
import { wsControl } from "./ws-control.js";
import { localWsEvent } from "./ws-local-event.js";
import { wsNetwork } from "./ws-network.js";
import { wsProtocol, type ActiveSession } from "./ws-protocol.js";
import { createWsReconnectLoop } from "./ws-reconnect.js";
import { createWsSession } from "./ws-session.js";

/** Creates one browser WebSocket client over its layer-owned state store and event channel. */
export function createWsRuntime<Events extends WsChannelEvents = WsChannelEvents>(
  store: WritableStore<WsState>,
  options: WsOptions = {},
  channelName = "efkit:ui/ws",
): {
  readonly client: WsClient<Events>;
  readonly channel: ChannelClient<Events>;
  readonly dispose: () => Promise<void>;
} {
  const prefix = options.prefix ?? "com.efkit";
  const reconnect = options.reconnect ?? true;
  const reconnectDelay = options.reconnectDelay ?? 500;
  const reconnectMaxDelay = options.reconnectMaxDelay ?? 30_000;
  const maxRetries = options.maxRetries ?? Number.POSITIVE_INFINITY;
  const heartbeat =
    options.heartbeat === false
      ? undefined
      : {
          interval:
            typeof options.heartbeat === "object" ? (options.heartbeat.interval ?? 30_000) : 30_000,
          timeout:
            typeof options.heartbeat === "object" ? (options.heartbeat.timeout ?? 10_000) : 10_000,
        };

  const channel = createChannelRuntime<Events>(channelName, {
    transport: localChannelTransport,
  });
  const serverEvents = new Set<string>();
  let session: ActiveSession | undefined;
  let loopFiber: Fiber.Fiber<void, never> | undefined;
  let cleanupObserver: (() => void) | undefined;
  let generation = 0;
  let desired = false;
  let disposed = false;
  let hasConnected = false;
  let pageHidden = false;
  let closing: Promise<void> | undefined;

  const update = (patch: Partial<WsState>): void => {
    store.set({ ...store.get(), ...patch });
  };

  const emit = (event: WsEvent): void => {
    channel.client.emit(
      event.name as keyof Events & string,
      event as Events[keyof Events & string],
    );
  };

  const sendControl = (frame: string): void => {
    session?.write(frame);
  };

  const stopSubscribe = channel.onSubscribe((name) => {
    if (name === ALL_EVENTS || !name.includes(":")) {
      return;
    }
    serverEvents.add(name);
    sendControl(wsControl.subscribe(name));
  });

  const stopUnsubscribe = channel.onUnsubscribe((name) => {
    if (name === ALL_EVENTS || !name.includes(":")) {
      return;
    }
    if (serverEvents.delete(name)) {
      sendControl(wsControl.unsubscribe(name));
    }
  });

  const handleFrame = (raw: string | Uint8Array, active: ActiveSession): void => {
    active.heartbeat?.onFrame();
    let parsed: unknown;
    try {
      parsed = wsProtocol.parseFrame(raw);
    } catch {
      return;
    }
    const action = wsControl.actionOf(parsed);
    if (action !== undefined) {
      if (action === "ping") {
        active.write(wsControl.pong());
      }
      return;
    }
    let envelope: CloudEvent;
    try {
      envelope = CloudEventCodec.decodeValue(parsed);
    } catch {
      return;
    }
    const type = parseEventType(envelope.type, prefix);
    if (type === undefined) {
      return;
    }
    emit({ ...envelope, name: `${type.namespace}:${type.event}` });
  };

  const sessionRunner = createWsSession({
    options,
    heartbeat,
    serverEvents,
    update,
    emit,
    handleFrame,
    generation: () => generation,
    hasConnected: () => hasConnected,
    setHasConnected: (value) => {
      hasConnected = value;
    },
    getSession: () => session,
    setSession: (value) => {
      session = value;
    },
  });
  const reconnectLoop = createWsReconnectLoop({
    options,
    reconnect,
    reconnectDelay,
    reconnectMaxDelay,
    maxRetries,
    update,
    emit,
    runSession: sessionRunner.runSession,
    isCurrent: (gen) => gen === generation && desired && !disposed,
    setDesired: (value) => {
      desired = value;
    },
    hasConnected: () => hasConnected,
    onFinished: (gen) => {
      if (generation === gen) {
        loopFiber = undefined;
      }
    },
  });

  const cancelLoop = (): Promise<void> | undefined => {
    const current = loopFiber;
    loopFiber = undefined;
    if (current === undefined) {
      return undefined;
    }
    return Effect.runPromise(Fiber.interrupt(current)).then(
      () => undefined,
      () => undefined,
    );
  };

  const startLoop = (gen: number): void => {
    loopFiber = Effect.runFork(reconnectLoop.runLoop(gen));
  };

  const begin = (gen: number): void => {
    if (wsNetwork.isOffline()) {
      update({
        status: "offline",
        socketId: null,
        retryAttempt: 0,
        nextRetryAt: null,
        error: null,
      });
      return;
    }
    update({
      status: "connecting",
      socketId: null,
      retryAttempt: 0,
      nextRetryAt: null,
      error: null,
    });
    startLoop(gen);
  };

  const restart = (): void => {
    if (disposed || !desired || wsNetwork.isOffline()) {
      return;
    }
    generation += 1;
    const gen = generation;
    update({
      status: hasConnected ? "reconnecting" : "connecting",
      socketId: null,
      retryAttempt: 0,
      nextRetryAt: null,
      error: null,
    });
    const previous = cancelLoop();
    if (previous === undefined) {
      startLoop(gen);
      return;
    }
    void previous.then(() => {
      if (gen === generation && desired && !disposed) {
        startLoop(gen);
      }
    });
  };

  const pause = (reason: string, status: WsStatus): void => {
    if (disposed || !desired) {
      return;
    }
    const current = store.get();
    if (current.status === "closed" || current.status === "idle") {
      return;
    }
    if (status === "offline" && current.status === "offline") {
      return;
    }
    generation += 1;
    void cancelLoop();
    const active = session;
    if (active !== undefined) {
      active.heartbeat?.stop();
      session = undefined;
    }
    const wasConnected = current.status === "connected";
    const close: WsCloseInfo = {
      reason,
      wasClean: false,
      willRetry: true,
      at: Date.now(),
    };
    if (wasConnected) {
      emit(
        localWsEvent<WsDisconnectedData>("disconnected", {
          socketId: current.socketId,
          reason,
          willRetry: true,
        }),
      );
    }
    update({
      status,
      socketId: null,
      retryAttempt: 0,
      nextRetryAt: null,
      lastClose: close,
      error: null,
    });
  };

  const stop = (reason: string, terminal: boolean): Promise<void> => {
    desired = false;
    const current = store.get();
    const active = session;
    generation += 1;
    const previous = cancelLoop();
    if (active !== undefined) {
      active.heartbeat?.stop();
      session = undefined;
    }
    const wasConnected = current.status === "connected";
    const close: WsCloseInfo = {
      code: 1000,
      reason,
      wasClean: true,
      willRetry: false,
      at: Date.now(),
    };
    if (wasConnected && !terminal) {
      emit(
        localWsEvent<WsDisconnectedData>("disconnected", {
          socketId: current.socketId,
          code: 1000,
          reason,
          willRetry: false,
        }),
      );
    }
    update({
      status: "closed",
      socketId: null,
      retryAttempt: 0,
      nextRetryAt: null,
      lastClose: close,
      error: null,
    });
    if (terminal) {
      cleanupObserver?.();
      cleanupObserver = undefined;
      serverEvents.clear();
    }
    return previous ?? Promise.resolve();
  };

  const close = (): Promise<void> => {
    if (disposed) {
      return Promise.resolve();
    }
    closing ??= stop("closed", false).then(
      () => undefined,
      () => undefined,
    );
    return closing;
  };

  const dispose = (): Promise<void> => {
    if (disposed) {
      return closing ?? Promise.resolve();
    }
    disposed = true;
    stopSubscribe();
    stopUnsubscribe();
    channel.dispose();
    const promise = stop("disposed", true).then(
      () => undefined,
      () => undefined,
    );
    closing = promise;
    return promise;
  };

  const onOnline = (): void => {
    if (disposed || !desired || wsNetwork.isOffline()) {
      return;
    }
    const status = store.get().status;
    if (status === "offline" || status === "reconnecting") {
      restart();
    }
  };

  const onOffline = (): void => {
    if (disposed || !desired) {
      return;
    }
    pause("offline", "offline");
  };

  const onVisibility = (visible: boolean): void => {
    if (disposed) {
      return;
    }
    session?.heartbeat?.visibility(!visible);
  };

  const onPageHide = (): void => {
    if (disposed || !desired) {
      return;
    }
    pageHidden = true;
    pause("pagehide", "reconnecting");
  };

  const onPageShow = (): void => {
    if (!pageHidden) {
      return;
    }
    pageHidden = false;
    if (disposed || !desired || wsNetwork.isOffline()) {
      return;
    }
    const status = store.get().status;
    if (status === "reconnecting" || status === "offline") {
      restart();
    }
  };

  const ensureObserver = (): void => {
    cleanupObserver ??= wsNetwork.observe({
      onOnline,
      onOffline,
      onVisibility,
      onPageHide,
      onPageShow,
    });
  };

  const connect = (): void => {
    if (disposed) {
      return;
    }
    const status = store.get().status;
    if (desired && status !== "closed" && status !== "idle") {
      return;
    }
    if (
      options.webSocket === undefined &&
      (typeof window === "undefined" || typeof globalThis.WebSocket !== "function")
    ) {
      return;
    }
    ensureObserver();
    closing = undefined;
    desired = true;
    hasConnected = false;
    generation += 1;
    const gen = generation;
    const previous = cancelLoop();
    if (previous === undefined) {
      begin(gen);
      return;
    }
    void previous.then(() => {
      if (gen === generation && desired && !disposed) {
        begin(gen);
      }
    });
  };

  const on = (name: string, listener: (event: never) => void): (() => void) => {
    if (name === ALL_EVENTS) {
      return channel.client.on(ALL_EVENTS, listener as (event: ChannelEvent<Events>) => void);
    }
    return channel.client.on(
      name as keyof Events & string,
      listener as (event: Events[keyof Events & string]) => void,
    );
  };

  const client = {
    get socketId() {
      return store.get().socketId;
    },
    get status() {
      return store.get().status;
    },
    connect,
    close,
    on,
  } as unknown as WsClient<Events>;

  return { client, channel: channel.client, dispose };
}
