import type { ChannelClient, ChannelEvent } from "@efkit/ui/channel";
import type { WsChannelEvents, WsEvent, WsOptions, WsWebSocketConstructor } from "@efkit/ui/ws";
import type { WebSocketEvent, WebSocketLike } from "effect/socket/Socket";
import { ALL_EVENTS } from "@efkit/ui/channel";
import { createWsClient } from "@efkit/ui/ws";
import { Context, Effect, Exit, Layer, Scope } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import type { Store } from "../src/store.js";
import type { WsClient, WsState } from "../src/ws.js";

type Listener = (event: WebSocketEvent) => void;

class FakeSocket implements WebSocketLike {
  readyState: number;
  binaryType = "blob";
  readonly sent: string[] = [];
  readonly listeners = new Map<string, Set<Listener>>();
  closed: { readonly code?: number; readonly reason?: string } | undefined;

  constructor(
    readonly url: string,
    readonly protocols?: string | readonly string[],
    readyState = 1,
  ) {
    this.readyState = readyState;
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: Listener) {
    const listeners = this.listeners.get(type) ?? new Set<Listener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: Listener) {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string | Uint8Array) {
    this.sent.push(typeof data === "string" ? data : new TextDecoder().decode(data));
  }

  close(code?: number, reason?: string) {
    this.closed = {
      ...(code === undefined ? {} : { code }),
      ...(reason === undefined ? {} : { reason }),
    };
    this.readyState = 3;
  }

  emit(type: string, event: WebSocketEvent) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  message(data: unknown) {
    this.emit("message", { type: "message", data });
  }

  drop(code = 1006, reason?: string) {
    this.readyState = 3;
    this.emit("close", { type: "close", code, ...(reason === undefined ? {} : { reason }) });
  }

  failOpen() {
    this.readyState = 3;
    this.emit("error", { type: "error" });
  }
}

function socketFactory(options: { readonly failFirstOpen?: boolean } = {}): {
  readonly webSocket: WsWebSocketConstructor;
  readonly sockets: FakeSocket[];
} {
  const sockets: FakeSocket[] = [];
  const webSocket: WsWebSocketConstructor = (url, protocols) => {
    const socket = new FakeSocket(
      url,
      protocols,
      options.failFirstOpen === true && sockets.length === 0 ? 0 : 1,
    );
    sockets.push(socket);
    return socket;
  };
  return { webSocket, sockets };
}

async function until<T>(read: () => T | undefined, timeout = 1000): Promise<T> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = read();
    if (value !== undefined && value !== false) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error("The expected state did not settle in time");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

interface WsPage {
  readonly ws: WsClient;
  readonly channel: ChannelClient<WsChannelEvents>;
  readonly store: Store<WsState>;
  dispose(): Promise<void>;
}

const pages: WsPage[] = [];
afterEach(async () => {
  await Promise.all(pages.splice(0).map((page) => page.dispose()));
});

function page(options: WsOptions): WsPage {
  const scope = Effect.runSync(Scope.make());
  const token = createWsClient(options);
  const context = Effect.runSync(Scope.provide(Layer.build(token.layer), scope));
  const created: WsPage = {
    ws: Context.get(context, token),
    channel: Context.get(context, token.channel),
    store: Context.get(context, token.store),
    dispose: () =>
      Effect.runPromise(Scope.close(scope, Exit.void)).then(
        () => undefined,
        () => undefined,
      ),
  };
  pages.push(created);
  return created;
}

function create(options: WsOptions): WsPage {
  return page({ reconnect: false, heartbeat: false, ...options });
}

describe("WsService", () => {
  it("delivers events through its feature channel and keeps server subscriptions in sync", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws, channel } = create({ url: "ws://test/ws", webSocket });
    const received: WsEvent[] = [];
    const all: ChannelEvent<WsChannelEvents>[] = [];
    const off = channel.on("product_detail:42", (event) => received.push(event));
    const offAll = channel.on(ALL_EVENTS, (event) => all.push(event));

    ws.connect();
    const socket = await until(() => sockets[0]);
    const subscribe = await until(() => socket.sent.find((text) => text.includes("subscribe")));
    expect(JSON.parse(subscribe)).toEqual({
      efkit: "ws",
      action: "subscribe",
      pattern: "product_detail:42",
    });
    socket.message(
      JSON.stringify({
        specversion: "1.0",
        id: "detail-1",
        source: "ws",
        type: "com.efkit.product_detail.42",
        time: "2026-12-22T00:00:00.000Z",
        data: { id: "42" },
      }),
    );
    const event = await until(() => received[0]);
    expect(event).toMatchObject({ id: "detail-1", name: "product_detail:42", data: { id: "42" } });
    expect(all.at(-1)).toEqual({ type: "product_detail:42", payload: event });

    off();
    const unsubscribe = await until(() => socket.sent.find((text) => text.includes("unsubscribe")));
    expect(JSON.parse(unsubscribe)).toEqual({
      efkit: "ws",
      action: "unsubscribe",
      pattern: "product_detail:42",
    });
    offAll();
  });

  it("connects lazily, exposes state and emits connected with reconnected false", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws, store } = create({ url: "ws://test/ws", webSocket });
    const events: WsEvent[] = [];
    ws.on("connected", (event) => events.push(event));

    expect(ws.status).toBe("idle");
    expect(sockets).toHaveLength(0);

    ws.connect();
    const socket = await until(() => sockets[0]);
    const event = await until(() => events[0]);

    expect(socket.url).toBe("ws://test/ws");
    expect(store.get()).toMatchObject({
      status: "connected",
      socketId: expect.any(String),
      retryAttempt: 0,
      nextRetryAt: null,
      error: null,
    });
    expect(ws.status).toBe("connected");
    expect(ws.socketId).toEqual(expect.any(String));
    expect(event).toMatchObject({
      name: "connected",
      type: "connected",
      data: { socketId: ws.socketId, reconnected: false },
    });
    expect(socket.sent).toEqual([]);
  });

  it("subscribes an exact event name on the server and delivers its CloudEvents", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws } = create({ url: "ws://test/ws", webSocket });
    const received: WsEvent[] = [];
    const off = ws.on("product_update:42", (event) => received.push(event));

    ws.connect();
    const socket = await until(() => sockets[0]);
    const subscribe = await until(() => socket.sent.find((text) => text.includes("subscribe")));
    expect(JSON.parse(subscribe)).toEqual({
      efkit: "ws",
      action: "subscribe",
      pattern: "product_update:42",
    });

    socket.message(
      JSON.stringify({
        specversion: "1.0",
        id: "evt-1",
        source: "ws",
        type: "com.efkit.product_update.42",
        time: "2026-12-22T00:00:00.000Z",
        data: { name: "Widget", prodId: "42" },
      }),
    );
    const event = await until(() => received[0]);
    expect(event).toMatchObject({
      id: "evt-1",
      name: "product_update:42",
      type: "com.efkit.product_update.42",
      data: { name: "Widget", prodId: "42" },
    });

    off();
    const unsubscribe = await until(() => socket.sent.find((text) => text.includes("unsubscribe")));
    expect(JSON.parse(unsubscribe)).toEqual({
      efkit: "ws",
      action: "unsubscribe",
      pattern: "product_update:42",
    });
  });

  it("uses the configured CloudEvents prefix and ignores malformed or foreign frames", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws } = create({ url: "ws://test/ws", prefix: "com.acme", webSocket });
    const received: WsEvent[] = [];
    ws.on("product_update:7", (event) => received.push(event));

    ws.connect();
    const socket = await until(() => sockets[0]);
    socket.message("not json");
    socket.message(
      JSON.stringify({
        specversion: "1.0",
        id: "foreign",
        source: "ws",
        type: "com.other.product_update.42",
        time: "2026-12-22T00:00:00.000Z",
        data: {},
      }),
    );
    socket.message(
      JSON.stringify({
        specversion: "1.0",
        id: "ours",
        source: "ws",
        type: "com.acme.product_update.7",
        time: "2026-12-22T00:00:00.000Z",
        data: {},
      }),
    );
    const event = await until(() => received[0]);
    expect(event.id).toBe("ours");
    expect(received).toHaveLength(1);
  });

  it("answers server ping control frames with pong", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws } = create({ url: "ws://test/ws", webSocket });
    const received: WsEvent[] = [];
    ws.on("product_update:42", (event) => received.push(event));

    ws.connect();
    const socket = await until(() => sockets[0]);
    socket.message(JSON.stringify({ efkit: "ws", action: "ping" }));
    const pong = await until(() => socket.sent.find((text) => text.includes("pong")));
    expect(JSON.parse(pong)).toEqual({ efkit: "ws", action: "pong" });
    expect(received).toEqual([]);
  });

  it("reconnects with a new socket id, resubscribes and marks the connected event reconnected", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws, store } = page({
      url: "ws://test/ws",
      webSocket,
      reconnect: true,
      reconnectDelay: 0,
      heartbeat: false,
    });
    const connected: WsEvent[] = [];
    const disconnected: WsEvent[] = [];
    ws.on("connected", (event) => connected.push(event));
    ws.on("disconnected", (event) => disconnected.push(event));
    ws.on("product_update:42", () => undefined);

    ws.connect();
    const first = await until(() => sockets[0]);
    await until(() => connected[0]);
    const firstSocketId = ws.socketId;

    first.drop(1006);
    const disconnectedEvent = await until(() => disconnected[0]);
    expect(disconnectedEvent.data).toMatchObject({
      socketId: firstSocketId,
      code: 1006,
      willRetry: true,
    });

    const second = await until(() => sockets[1]);
    await until(() => connected[1]);
    expect(connected[1]?.data).toMatchObject({
      socketId: ws.socketId,
      reconnected: true,
    });
    expect(ws.socketId).toEqual(expect.any(String));
    expect(ws.socketId).not.toBe(firstSocketId);
    expect(store.get().retryAttempt).toBe(0);
    const subscribe = await until(() => second.sent.find((text) => text.includes("subscribe")));
    expect(JSON.parse(subscribe)).toEqual({
      efkit: "ws",
      action: "subscribe",
      pattern: "product_update:42",
    });
  });

  it("retries after an open failure and then connects", async () => {
    const { webSocket, sockets } = socketFactory({ failFirstOpen: true });
    const { ws, store } = page({
      url: "ws://test/ws",
      webSocket,
      reconnect: true,
      reconnectDelay: 0,
      heartbeat: false,
    });
    const connected: WsEvent[] = [];
    ws.on("connected", (event) => connected.push(event));

    ws.connect();
    const first = await until(() => sockets[0]);
    first.failOpen();
    const second = await until(() => sockets[1]);
    await until(() => connected[0]);

    expect(second.url).toBe("ws://test/ws");
    expect(connected[0]?.data).toMatchObject({ reconnected: false });
    expect(store.get().status).toBe("connected");
  });

  it("does not retry a non-retryable close code and reopens on connect", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws, store } = page({
      url: "ws://test/ws",
      webSocket,
      reconnect: true,
      reconnectDelay: 0,
      heartbeat: false,
    });
    const connected: WsEvent[] = [];
    const disconnected: WsEvent[] = [];
    ws.on("connected", (event) => connected.push(event));
    ws.on("disconnected", (event) => disconnected.push(event));

    ws.connect();
    const first = await until(() => sockets[0]);
    await until(() => connected[0]);
    first.drop(1008, "policy violation");
    const event = await until(() => disconnected[0]);
    expect(event.data).toMatchObject({ code: 1008, reason: "policy violation", willRetry: false });
    expect(store.get().status).toBe("closed");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sockets).toHaveLength(1);

    ws.connect();
    await until(() => sockets[1]);
    await until(() => connected[1]);
    expect(connected[1]?.data).toMatchObject({ reconnected: false });
    expect(store.get().status).toBe("connected");
  });

  it("stops retrying when maxRetries is exhausted", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws, store } = page({
      url: "ws://test/ws",
      webSocket,
      reconnect: true,
      reconnectDelay: 0,
      maxRetries: 1,
      heartbeat: false,
    });
    const disconnected: WsEvent[] = [];
    ws.on("disconnected", (event) => disconnected.push(event));

    ws.connect();
    const first = await until(() => sockets[0]);
    await until(() => store.get().status === "connected");
    first.drop(1006);
    await until(() => disconnected[0]);
    const second = await until(() => sockets[1]);
    await until(() => store.get().status === "connected");
    second.drop(1006);
    const last = await until(() => disconnected[1]);
    expect(disconnected[0]?.data).toMatchObject({ willRetry: true });
    expect(last.data).toMatchObject({ willRetry: false });
    expect(store.get().status).toBe("closed");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sockets).toHaveLength(2);
  });

  it("uses retryOnClose to override the default close-code policy", async () => {
    const { webSocket, sockets } = socketFactory();
    const seen: unknown[] = [];
    const { ws } = page({
      url: "ws://test/ws",
      webSocket,
      reconnect: true,
      reconnectDelay: 0,
      heartbeat: false,
      retryOnClose: (close) => {
        seen.push(close);
        return true;
      },
    });

    ws.connect();
    const first = await until(() => sockets[0]);
    await until(() => ws.status === "connected");
    first.drop(4001, "custom");
    await until(() => sockets[1]);
    expect(seen[0]).toMatchObject({ code: 4001, reason: "custom", attempt: 0 });
  });

  it("closes without reconnecting", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws, store } = create({ url: "ws://test/ws", webSocket });
    const disconnected: WsEvent[] = [];
    ws.on("disconnected", (event) => disconnected.push(event));
    ws.connect();
    const socket = await until(() => sockets[0]);
    await until(() => ws.status === "connected");
    await ws.close();

    expect(store.get()).toMatchObject({
      status: "closed",
      socketId: null,
      retryAttempt: 0,
      nextRetryAt: null,
      lastClose: { code: 1000, reason: "closed", willRetry: false },
    });
    expect(ws.socketId).toBeNull();
    expect(disconnected[0]?.data).toMatchObject({
      code: 1000,
      reason: "closed",
      willRetry: false,
    });
    expect(socket.closed).toMatchObject({ code: 1000 });
    await expect(ws.close()).resolves.toBeUndefined();
    expect(sockets).toHaveLength(1);

    ws.connect();
    await until(() => sockets[1]);
    await until(() => store.get().status === "connected");
  });

  it("pings after the idle interval, reconnects when no frame answers, and stays connected after pong", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws, store } = page({
      url: "ws://test/ws",
      webSocket,
      reconnect: true,
      reconnectDelay: 0,
      heartbeat: { interval: 25, timeout: 15 },
    });
    const disconnected: WsEvent[] = [];
    ws.on("disconnected", (event) => disconnected.push(event));

    ws.connect();
    const first = await until(() => sockets[0]);
    await until(() => first.sent.find((text) => text.includes("ping")));
    const timeoutEvent = await until(() => disconnected[0]);
    expect(timeoutEvent.data).toMatchObject({
      code: 1006,
      reason: "heartbeat timeout",
      willRetry: true,
    });

    const second = await until(() => sockets[1]);
    await until(() => store.get().status === "connected");
    await until(() => second.sent.find((text) => text.includes("ping")));
    second.message(JSON.stringify({ efkit: "ws", action: "pong" }));
    let answered = 0;
    const pump = setInterval(() => {
      while (answered < second.sent.length) {
        const frame = second.sent[answered++];
        if (frame !== undefined && frame.includes("ping")) {
          second.message(JSON.stringify({ efkit: "ws", action: "pong" }));
        }
      }
    }, 5);
    await new Promise((resolve) => setTimeout(resolve, 100));
    clearInterval(pump);
    expect(store.get().status).toBe("connected");
    expect(disconnected).toHaveLength(1);
  });

  it("disposes terminal resources without emitting disconnected", async () => {
    const { webSocket, sockets } = socketFactory();
    const created = page({
      url: "ws://test/ws",
      webSocket,
      heartbeat: false,
    });
    const disconnected: WsEvent[] = [];
    created.ws.on("disconnected", (event) => disconnected.push(event));
    created.ws.connect();
    const socket = await until(() => sockets[0]);
    await until(() => created.ws.status === "connected");

    await created.dispose();
    expect(created.store.get().status).toBe("closed");
    expect(socket.closed).toMatchObject({ code: 1000 });
    expect(disconnected).toEqual([]);
  });
});
