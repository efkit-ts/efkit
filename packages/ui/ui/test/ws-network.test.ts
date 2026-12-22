// @vitest-environment jsdom
import type { WsEvent, WsOptions, WsWebSocketConstructor } from "@efkit/ui/ws";
import type { WebSocketEvent, WebSocketLike } from "effect/socket/Socket";
import { WsService, WsStore } from "@efkit/ui/ws";
import { Context, Effect, Exit, Layer, Scope } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import type { WritableStore } from "../src/store.js";
import type { WsClient, WsState } from "../src/ws.js";

type Listener = (event: WebSocketEvent) => void;

class FakeSocket implements WebSocketLike {
  readyState = 1;
  binaryType = "blob";
  readonly sent: string[] = [];
  readonly listeners = new Map<string, Set<Listener>>();
  closed: { readonly code?: number } | undefined;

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

  close(code?: number) {
    this.closed = code === undefined ? {} : { code };
    this.readyState = 3;
  }
}

function socketFactory(): {
  readonly webSocket: WsWebSocketConstructor;
  readonly sockets: FakeSocket[];
} {
  const sockets: FakeSocket[] = [];
  const webSocket: WsWebSocketConstructor = () => {
    const socket = new FakeSocket();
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
  readonly store: WritableStore<WsState>;
  dispose(): Promise<void>;
}

const pages: WsPage[] = [];
afterEach(async () => {
  await Promise.all(pages.splice(0).map((page) => page.dispose()));
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
  Object.defineProperty(document, "hidden", { value: false, configurable: true });
});

function page(options: WsOptions): WsPage {
  const scope = Effect.runSync(Scope.make());
  const context = Effect.runSync(Scope.provide(Layer.build(WsService.layer(options)), scope));
  const created: WsPage = {
    ws: Context.get(context, WsService),
    store: Context.get(context as unknown as Context.Context<WsStore>, WsStore),
    dispose: () =>
      Effect.runPromise(Scope.close(scope, Exit.void)).then(
        () => undefined,
        () => undefined,
      ),
  };
  pages.push(created);
  return created;
}

describe("WsService network lifecycle", () => {
  it("goes offline, pauses reconnects and reconnects immediately when online", async () => {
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

    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    window.dispatchEvent(new Event("offline"));
    const event = await until(() => disconnected[0]);
    expect(event.data).toMatchObject({ reason: "offline", willRetry: true });
    expect(store.get().status).toBe("offline");
    expect(first.closed).toMatchObject({ code: 1000 });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(sockets).toHaveLength(1);

    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    window.dispatchEvent(new Event("online"));
    await until(() => sockets[1]);
    await until(() => connected[1]);
    expect(connected[1]?.data).toMatchObject({ reconnected: true });
    expect(store.get().status).toBe("connected");
  });

  it("starts offline and connects when online arrives", async () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    const { webSocket, sockets } = socketFactory();
    const { ws, store } = page({
      url: "ws://test/ws",
      webSocket,
      reconnect: true,
      reconnectDelay: 0,
      heartbeat: false,
    });

    ws.connect();
    await until(() => store.get().status === "offline");
    expect(sockets).toHaveLength(0);

    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    window.dispatchEvent(new Event("online"));
    await until(() => sockets[0]);
    await until(() => store.get().status === "connected");
  });

  it("pauses heartbeat while hidden and probes when visible", async () => {
    const { webSocket, sockets } = socketFactory();
    const { ws, store } = page({
      url: "ws://test/ws",
      webSocket,
      heartbeat: { interval: 25, timeout: 15 },
    });

    ws.connect();
    const socket = await until(() => sockets[0]);
    await until(() => store.get().status === "connected");

    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(socket.sent.some((frame) => frame.includes("ping"))).toBe(false);
    expect(store.get().status).toBe("connected");

    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    const ping = await until(() => socket.sent.find((frame) => frame.includes("ping")));
    expect(JSON.parse(ping)).toEqual({ efkit: "ws", action: "ping" });
    socket.send(JSON.stringify({ efkit: "ws", action: "pong" }));
    // Let the pong reach the client; no heartbeat timeout follows.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(store.get().status).toBe("connected");
  });

  it("reconnects after pagehide when pageshow restores the page", async () => {
    const { webSocket, sockets } = socketFactory();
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
    await until(() => sockets[0]);
    await until(() => connected[0]);

    window.dispatchEvent(new Event("pagehide"));
    await until(() => store.get().status === "reconnecting");
    expect(sockets).toHaveLength(1);

    window.dispatchEvent(new Event("pageshow"));
    await until(() => sockets[1]);
    await until(() => connected[1]);
    expect(connected[1]?.data).toMatchObject({ reconnected: true });
  });
});
