import type { Environment } from "@efkit/ui-platform-react/environment";
import type { WsHandler, WsService, WsWebSocketConstructor } from "@efkit/ui-react/ws";
import type { WebSocketEvent, WebSocketLike } from "effect/socket/Socket";
import { createClientEnvironment, LevelEnvironment } from "@efkit/ui-platform-react/hydration";
import { createWsClient } from "@efkit/ui-react/ws";
import { Context, Effect, Layer } from "effect";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { WsProbe } from "./fixtures/ws.tsx";

type Listener = (event: WebSocketEvent) => void;

class FakeSocket implements WebSocketLike {
  readyState = 1;
  binaryType = "blob";
  readonly sent: string[] = [];
  readonly listeners = new Map<string, Set<Listener>>();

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

  close() {
    this.readyState = 3;
  }

  message(data: unknown) {
    for (const listener of this.listeners.get("message") ?? []) {
      listener({ type: "message", data });
    }
  }
}

function socketFactory(): {
  readonly webSocket: WsWebSocketConstructor;
  readonly sockets: FakeSocket[];
} {
  const sockets: FakeSocket[] = [];
  const webSocket: WsWebSocketConstructor = (url, protocols) => {
    const socket = new FakeSocket();
    void url;
    void protocols;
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

function wsEvent(
  name: string,
  data: unknown,
  params: Readonly<Record<string, string>> | undefined,
  id = "evt-1",
) {
  return {
    specversion: "1.0",
    id,
    name,
    type: `com.efkit.${name.replace(":", ".")}`,
    source: "ws",
    time: "2026-12-22T00:00:00.000Z",
    data,
    ...(params === undefined ? {} : { params }),
  };
}

class Lookup extends Context.Service<Lookup, { readonly describe: (id: string) => string }>()(
  "test/ws/Lookup",
) {}

let root: Root | undefined;
let environment: (Environment & { dispose(): Promise<void> }) | undefined;
afterEach(async () => {
  root?.unmount();
  root = undefined;
  await environment?.dispose();
  environment = undefined;
  document.body.innerHTML = "";
});

function render(token: WsService, onUpdate?: WsHandler): HTMLElement {
  const target = document.body.appendChild(document.createElement("div"));
  root = createRoot(target);
  root.render(
    createElement(
      LevelEnvironment,
      { value: environment! },
      createElement(WsProbe, { token, onUpdate }),
    ),
  );
  return target;
}

const text = (target: HTMLElement, selector: string) =>
  target.querySelector(selector)?.textContent ?? null;

describe("React ws hooks", () => {
  it("connects on mount, follows state and events, and unsubscribes on unmount", async () => {
    const { webSocket, sockets } = socketFactory();
    const Updates = createWsClient({ url: "ws://test/ws", webSocket, heartbeat: false });
    environment = await createClientEnvironment();
    const target = render(Updates);
    const socket = await until(() => sockets[0]);
    await until(() => text(target, ".ws-status") === "connected");
    expect(text(target, ".ws-socket")).toEqual(expect.any(String));
    expect(text(target, ".ws-socket")).not.toBe("");
    expect(text(target, ".ws-event")).toEqual(expect.any(String));

    const subscribe = await until(() => socket.sent.find((frame) => frame.includes("subscribe")));
    expect(JSON.parse(subscribe)).toEqual({
      efkit: "ws",
      action: "subscribe",
      pattern: "product_update:{prodId}",
    });

    socket.message(
      JSON.stringify(
        wsEvent(
          "product_update:prod-42",
          { name: "Widget", prodId: "prod-42" },
          { prodId: "prod-42" },
          "update-1",
        ),
      ),
    );
    await until(() => text(target, ".ws-update") === "prod-42:Widget");

    root?.unmount();
    root = undefined;
    const unsubscribe = await until(() =>
      socket.sent.find((frame) => frame.includes("unsubscribe")),
    );
    expect(JSON.parse(unsubscribe)).toEqual({
      efkit: "ws",
      action: "unsubscribe",
      pattern: "product_update:{prodId}",
    });
    await environment?.dispose();
    expect(socket.readyState).toBe(3);
  });

  it("selects independent connections, event subscriptions and state in one environment", async () => {
    const productSocket = socketFactory();
    const chatSocket = socketFactory();
    const Products = createWsClient({
      url: "ws://test/products",
      webSocket: productSocket.webSocket,
      heartbeat: false,
      reconnect: false,
    });
    const Chat = createWsClient({
      url: "ws://test/chat",
      webSocket: chatSocket.webSocket,
      heartbeat: false,
    });
    const browser = await createClientEnvironment();
    environment = browser;
    const target = document.body.appendChild(document.createElement("div"));
    root = createRoot(target);
    root.render(
      createElement(
        LevelEnvironment,
        { value: environment },
        createElement(
          "div",
          { className: "products" },
          createElement(WsProbe, { token: Products }),
        ),
        createElement("div", { className: "chat" }, createElement(WsProbe, { token: Chat })),
      ),
    );
    const products = await until(() => productSocket.sockets[0]);
    const chat = await until(() => chatSocket.sockets[0]);
    await until(() => text(target, ".products .ws-status") === "connected");
    await until(() => text(target, ".chat .ws-status") === "connected");
    products.message(JSON.stringify(wsEvent("product_update:p", { name: "Product" }, undefined)));
    chat.message(JSON.stringify(wsEvent("product_update:c", { name: "Chat" }, undefined)));
    await until(() => text(target, ".products .ws-update") === "p:Product");
    await until(() => text(target, ".chat .ws-update") === "c:Chat");
    await browser.resolve(Products)?.close();
    await until(() => text(target, ".products .ws-status") === "closed");
    expect(text(target, ".chat .ws-status")).toBe("connected");
  });

  it("runs sync, async, generator and Effect handlers in the page environment", async () => {
    const { webSocket, sockets } = socketFactory();
    const Updates = createWsClient({ url: "ws://test/ws", webSocket, heartbeat: false });
    environment = await createClientEnvironment(
      Layer.merge(Layer.succeed(Lookup, { describe: (id) => `product:${id}` }), Updates.layer),
    );
    const seen: string[] = [];
    const handlers: readonly [string, WsHandler][] = [
      [
        "sync",
        (event) => {
          seen.push(`sync:${String(event.params?.prodId)}`);
        },
      ],
      [
        "async",
        async (event) => {
          await Promise.resolve();
          seen.push(`async:${String(event.params?.prodId)}`);
        },
      ],
      [
        "generator",
        function* (event) {
          const lookup = yield* Lookup;
          seen.push(lookup.describe(String(event.params?.prodId)));
        },
      ],
      [
        "effect",
        (event) =>
          Effect.gen(function* () {
            const lookup = yield* Lookup;
            seen.push(lookup.describe(String(event.params?.prodId)));
          }),
      ],
    ];

    for (const [name, handler] of handlers) {
      const existing = sockets[0];
      const before = existing?.sent.filter((frame) => frame.includes("subscribe")).length ?? 0;
      const target = render(Updates, handler);
      const socket = await until(() => sockets[0]);
      await until(() => text(target, ".ws-status") === "connected");
      await until(() => socket.sent.filter((frame) => frame.includes("subscribe")).length > before);
      socket.message(
        JSON.stringify(
          wsEvent("product_update:prod-42", { name: "Widget" }, { prodId: "prod-42" }),
        ),
      );
      await until(() => seen.length > 0);
      const expected = name === "sync" || name === "async" ? `${name}:prod-42` : "product:prod-42";
      expect(seen.splice(0)).toEqual([expected]);
      root?.unmount();
      root = undefined;
    }
  });
});
