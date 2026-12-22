import type { CloudEvent, PatternGroup } from "@efkit/event-bus";
import { parseEventPattern, patternGroup } from "@efkit/event-bus";
import { CloudEventCodec, parseEventType } from "@efkit/events";
import { Cause, Effect, Exit, Fiber } from "effect";
import * as Socket from "effect/socket/Socket";
import type { WritableStore } from "../types/store.js";
import type {
  WsClient,
  WsCloseInfo,
  WsConnectedData,
  WsDisconnectedData,
  WsEvent,
  WsListener,
  WsOptions,
  WsState,
  WsStatus,
} from "../types/ws.js";
import { wsControl } from "../lib/ws-control.js";
import { startWsHeartbeat, type WsHeartbeat } from "../lib/ws-heartbeat.js";
import { newWsId } from "../lib/ws-id.js";
import { localWsEvent } from "../lib/ws-local-event.js";
import { wsNetwork } from "../lib/ws-network.js";
import { wsRetry } from "../lib/ws-retry.js";
import { resolveWsUrl } from "../lib/ws-url.js";

interface Subscription {
  readonly selector: PatternGroup<string>;
  readonly listeners: Set<WsListener>;
  readonly server: boolean;
}

interface ActiveSession {
  readonly socketId: string;
  readonly write: (text: string) => void;
  heartbeat?: WsHeartbeat | undefined;
}

type SessionResultKind = "close" | "open-error" | "error" | "config" | "heartbeat" | "interrupted";

interface SessionResult {
  readonly opened: boolean;
  readonly socketId?: string | undefined;
  readonly kind: SessionResultKind;
  readonly code?: number | undefined;
  readonly reason?: string | undefined;
  readonly error?: string | undefined;
}

const heartbeatTimeout = Symbol("efkit.ui.ws.heartbeatTimeout");

function createSelector(pattern: string): PatternGroup<string> {
  return patternGroup([{ pattern: parseEventPattern(pattern), value: pattern }]);
}

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function defaultWebSocket(
  url: string,
  protocols?: string | readonly string[],
): Socket.WebSocketLike {
  const Constructor = globalThis.WebSocket;
  if (typeof Constructor !== "function") {
    throw new Error("WebSocket is unavailable in this environment");
  }
  const list =
    protocols === undefined || typeof protocols === "string" ? protocols : [...protocols];
  return new Constructor(url, list) as unknown as Socket.WebSocketLike;
}

function resolveUrl(options: WsOptions): string {
  const url = typeof options.url === "function" ? options.url() : options.url;
  return resolveWsUrl(url);
}

function parseFrame(raw: string | Uint8Array): unknown {
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return JSON.parse(text) as unknown;
}

function classifyExit(
  exit: Exit.Exit<void, unknown>,
  opened: boolean,
  socketId: string | undefined,
): SessionResult {
  const base = {
    opened,
    ...(socketId === undefined ? {} : { socketId }),
  };
  if (Exit.isSuccess(exit)) {
    return { ...base, kind: "interrupted" };
  }
  if (Cause.hasInterruptsOnly(exit.cause)) {
    return { ...base, kind: "interrupted" };
  }
  const error = Cause.squash(exit.cause);
  if (error === heartbeatTimeout) {
    return {
      ...base,
      kind: "heartbeat",
      code: 1006,
      reason: "heartbeat timeout",
      error: "WebSocket heartbeat timed out",
    };
  }
  if (Socket.isSocketError(error)) {
    const reason = error.reason;
    if (reason._tag === "SocketCloseError") {
      return {
        ...base,
        kind: "close",
        code: reason.code,
        ...(reason.closeReason === undefined ? {} : { reason: reason.closeReason }),
      };
    }
    return {
      ...base,
      kind: reason._tag === "SocketOpenError" ? "open-error" : "error",
      error: error.message,
    };
  }
  return {
    ...base,
    kind: opened ? "error" : "config",
    error: messageOf(error),
  };
}

function cleanClose(result: SessionResult): boolean {
  return result.kind === "close" && (result.code === 1000 || result.code === 1001);
}

/** Creates one browser WebSocket client over its layer-owned state store. */
export function createWsRuntime(
  store: WritableStore<WsState>,
  options: WsOptions = {},
): { readonly client: WsClient; readonly dispose: () => Promise<void> } {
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

  const subscriptions = new Map<string, Subscription>();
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
    for (const subscription of subscriptions.values()) {
      const hit = subscription.selector.select(event.name);
      if (!hit) {
        continue;
      }
      const delivered =
        Object.keys(hit.params).length === 0 ? event : { ...event, params: hit.params };
      for (const listener of subscription.listeners) {
        try {
          listener(delivered);
        } catch {
          // One listener must not stop the others.
        }
      }
    }
  };

  const sendControl = (frame: string): void => {
    session?.write(frame);
  };

  const handleFrame = (raw: string | Uint8Array, active: ActiveSession): void => {
    active.heartbeat?.onFrame();
    let parsed: unknown;
    try {
      parsed = parseFrame(raw);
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

  const runSession = (gen: number): Effect.Effect<SessionResult> =>
    Effect.gen(function* () {
      let url: string;
      try {
        url = resolveUrl(options);
      } catch (error) {
        return {
          opened: false,
          kind: "config",
          error: messageOf(error),
        } satisfies SessionResult;
      }
      const constructor = options.webSocket ?? defaultWebSocket;
      const protocols =
        options.protocols === undefined
          ? undefined
          : typeof options.protocols === "string"
            ? options.protocols
            : [...options.protocols];
      const openTimeout = options.openTimeout ?? 10_000;
      let opened = false;
      let socketId: string | undefined;
      let heartbeatFail: (() => void) | undefined;

      const exit = yield* Effect.exit(
        Effect.scoped(
          Effect.gen(function* () {
            const socket = yield* Socket.makeWebSocket(url, {
              openTimeout,
              ...(protocols === undefined ? {} : { protocols }),
            });
            const reader = yield* socket.reader;
            const writer = yield* socket.writer;
            const id = newWsId();
            const reconnected = hasConnected;
            opened = true;
            socketId = id;
            hasConnected = true;
            const active: ActiveSession = {
              socketId: id,
              write: (text) => {
                void Effect.runPromise(writer.write(text)).catch(() => undefined);
              },
            };
            session = active;
            yield* Effect.addFinalizer(() =>
              Effect.sync(() => {
                active.heartbeat?.stop();
                if (session === active) {
                  session = undefined;
                }
              }),
            );
            update({
              status: "connected",
              socketId: id,
              retryAttempt: 0,
              nextRetryAt: null,
              error: null,
            });
            for (const [pattern, subscription] of subscriptions) {
              if (subscription.server) {
                active.write(wsControl.subscribe(pattern));
              }
            }
            emit(localWsEvent<WsConnectedData>("connected", { socketId: id, reconnected }));
            if (heartbeat !== undefined) {
              active.heartbeat = startWsHeartbeat({
                interval: heartbeat.interval,
                timeout: heartbeat.timeout,
                send: (frame) => active.write(frame),
                onTimeout: () => heartbeatFail?.(),
              });
            }
            const heartbeatFailure = Effect.callback<never, typeof heartbeatTimeout>((resume) => {
              heartbeatFail = () => resume(Effect.fail(heartbeatTimeout));
              return Effect.sync(() => {
                heartbeatFail = undefined;
              });
            });
            const readLoop = Effect.gen(function* () {
              while (true) {
                const frames = yield* reader.pull;
                for (const frame of frames) {
                  handleFrame(frame, active);
                }
              }
            });
            return yield* Effect.raceFirst(readLoop, heartbeatFailure);
          }),
        ).pipe(
          Effect.provideService(Socket.WebSocketConstructor, (url, protocols) =>
            constructor(url, protocols as string | readonly string[] | undefined),
          ),
        ),
      );
      if (gen !== generation) {
        return { opened, kind: "interrupted" };
      }
      return classifyExit(exit, opened, socketId);
    });

  const runLoop = (gen: number): Effect.Effect<void> =>
    Effect.gen(function* () {
      yield* Effect.yieldNow;
      let retryAttempt = 0;
      while (gen === generation && desired && !disposed) {
        if (wsNetwork.isOffline()) {
          update({
            status: "offline",
            socketId: null,
            retryAttempt: 0,
            nextRetryAt: null,
          });
          return;
        }
        update({
          status: retryAttempt > 0 || hasConnected ? "reconnecting" : "connecting",
          socketId: null,
          retryAttempt,
          nextRetryAt: null,
        });
        const result = yield* runSession(gen);
        if (gen !== generation || !desired || disposed || result.kind === "interrupted") {
          return;
        }
        const clean = cleanClose(result);
        const retryContext = {
          ...(result.code === undefined ? {} : { code: result.code }),
          ...(result.reason === undefined ? {} : { reason: result.reason }),
          wasClean: clean,
          attempt: retryAttempt,
        };
        const canRetry =
          result.kind !== "config" &&
          wsRetry.shouldRetry(retryContext, {
            reconnect,
            ...(options.retryOnClose === undefined ? {} : { retryOnClose: options.retryOnClose }),
          });
        const nextRetry = retryAttempt + 1;
        const willRetry = canRetry && nextRetry <= maxRetries;
        const lastClose: WsCloseInfo = {
          ...(result.code === undefined ? {} : { code: result.code }),
          ...(result.reason === undefined ? {} : { reason: result.reason }),
          wasClean: clean,
          willRetry,
          at: Date.now(),
        };
        if (result.opened) {
          const disconnected: WsDisconnectedData = {
            socketId: result.socketId ?? null,
            ...(result.code === undefined ? {} : { code: result.code }),
            ...(result.reason === undefined ? {} : { reason: result.reason }),
            willRetry,
          };
          emit(localWsEvent<WsDisconnectedData>("disconnected", disconnected));
        }
        const error = result.error ?? null;
        if (!willRetry) {
          desired = false;
          update({
            status: "closed",
            socketId: null,
            retryAttempt,
            nextRetryAt: null,
            lastClose,
            error,
          });
          return;
        }
        retryAttempt = nextRetry;
        const delay = wsRetry.delay(retryAttempt, reconnectDelay, reconnectMaxDelay);
        update({
          status: "reconnecting",
          socketId: null,
          retryAttempt,
          nextRetryAt: Date.now() + delay,
          lastClose,
          error,
        });
        if (delay > 0) {
          yield* Effect.sleep(delay);
        } else {
          yield* Effect.yieldNow;
        }
      }
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          if (generation === gen) {
            loopFiber = undefined;
          }
        }),
      ),
    );

  const startLoop = (gen: number): void => {
    loopFiber = Effect.runFork(runLoop(gen));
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
      subscriptions.clear();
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

  const on = (pattern: string, listener: WsListener): (() => void) => {
    let subscription = subscriptions.get(pattern);
    if (subscription === undefined) {
      subscription = {
        selector: createSelector(pattern),
        listeners: new Set(),
        server: pattern.includes(":"),
      };
      subscriptions.set(pattern, subscription);
      if (subscription.server) {
        sendControl(wsControl.subscribe(pattern));
      }
    }
    subscription.listeners.add(listener);
    return () => {
      const current = subscriptions.get(pattern);
      if (current === undefined) {
        return;
      }
      current.listeners.delete(listener);
      if (current.listeners.size === 0) {
        subscriptions.delete(pattern);
        if (current.server) {
          sendControl(wsControl.unsubscribe(pattern));
        }
      }
    };
  };

  const client: WsClient = {
    get socketId() {
      return store.get().socketId;
    },
    get status() {
      return store.get().status;
    },
    connect,
    close,
    on,
  };

  return { client, dispose };
}
