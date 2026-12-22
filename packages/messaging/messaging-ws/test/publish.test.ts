import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { CloudEventCodec, EventBus, EventModule, MessageLifecycle, On } from "@efkit/events";
import { Effect, Fiber } from "effect";
import { HttpServerRequest } from "effect/http";
import * as Socket from "effect/socket/Socket";
import { describe, expect, it, vi } from "vitest";
import type { WsCodec, WsFrame } from "../src/index.js";
import { dispatchConnection } from "../src/events/dispatch-connection.js";
import { JsonCodec } from "../src/index.js";
import { createWsHub } from "../src/services/ws-hub.js";

const CLOSE = Symbol("close");
type ChannelItem = WsFrame | typeof CLOSE;

function frameChannel() {
  const pending: ChannelItem[] = [];
  const waiters: ((value: ChannelItem) => void)[] = [];
  return {
    push(value: ChannelItem) {
      const waiter = waiters.shift();
      if (waiter) {
        waiter(value);
      } else {
        pending.push(value);
      }
    },
    take(): Promise<ChannelItem> {
      const value = pending.shift();
      if (value !== undefined) {
        return Promise.resolve(value);
      }
      return new Promise((resolve) => waiters.push(resolve));
    },
  };
}

function waitFor<T>(read: () => T | undefined, timeout = 1000) {
  return Effect.gen(function* () {
    const deadline = Date.now() + timeout;
    while (true) {
      const value = read();
      if (value !== undefined) {
        return value;
      }
      if (Date.now() > deadline) {
        return yield* Effect.fail("The expected frame did not arrive in time");
      }
      yield* Effect.sleep(5);
    }
  });
}

const frame = (event: string, data: unknown = {}) =>
  JSON.stringify({
    specversion: "1.0",
    id: "frame-1",
    source: "client:test",
    type: `com.efkit.ws.${event}`,
    time: "2026-12-09T08:42:00.000Z",
    data,
  });

const control = (action: "subscribe" | "unsubscribe", pattern: string) =>
  JSON.stringify({ efkit: "ws", action, pattern });

describe("WebSocket publishing", () => {
  it("matches subscriptions, merges matched params into the payload and stops after unregister", async () => {
    const hub = createWsHub(JsonCodec);
    const frames: WsFrame[] = [];
    const connection = {
      subscriptions: new Set(["product_update:{prodId}"]),
      write: (frame: WsFrame) =>
        Effect.sync(() => {
          frames.push(frame);
        }),
    };
    const unregister = hub.register(connection);

    await Effect.runPromise(hub.publish("product_update:42", { name: "Widget" }));
    expect(frames).toHaveLength(1);
    expect(CloudEventCodec.decode(frames[0] as string)).toMatchObject({
      type: "com.efkit.product_update.42",
      data: { name: "Widget", prodId: "42" },
    });

    await Effect.runPromise(hub.publish("orders:created", { id: "order-1" }));
    expect(frames).toHaveLength(1);

    connection.subscriptions.add("product_update:99");
    await Effect.runPromise(hub.publish("product_update:99", "updated"));
    expect(frames).toHaveLength(2);
    expect(CloudEventCodec.decode(frames[1] as string).data).toEqual({
      data: "updated",
      prodId: "99",
    });

    unregister();
    await Effect.runPromise(hub.publish("product_update:42", { name: "Widget" }));
    expect(frames).toHaveLength(2);
  });

  it("updates a connection's subscriptions from control frames and publishes to it", async () => {
    const hub = createWsHub(JsonCodec);
    const channel = frameChannel();
    const writes: WsFrame[] = [];
    const socket = Socket.make({
      reader: Effect.acquireRelease(
        Effect.succeed({
          upgrade: Socket.SocketUpgradeError.unsupported,
          pull: Effect.gen(function* () {
            const next = yield* Effect.promise(() => channel.take());
            if (next === CLOSE) {
              return yield* Effect.fail(
                new Socket.SocketError({
                  reason: new Socket.SocketCloseError({ code: 1000 }),
                }),
              );
            }
            return [next];
          }),
        }),
        () => Effect.void,
      ),
      writer: Effect.succeed({
        write: (chunk: string | Uint8Array | Socket.CloseEvent) =>
          Effect.sync(() => {
            if (typeof chunk === "string" || chunk instanceof Uint8Array) {
              writes.push(chunk);
            }
          }),
        writeAll: () => Effect.void,
      }),
    });
    const request = HttpServerRequest.fromWeb(new Request("http://localhost/ws"));
    vi.spyOn(request, "upgrade", "get").mockReturnValue(Effect.succeed(socket));

    @On("ping")
    class Ping {
      handle() {
        return "pong";
      }
    }

    @Module()
    @UseModule(EventModule.configure({ handlers: [Ping], lifecycle: MessageLifecycle }))
    class Owner {
      onApplicationExecute(module: ModuleContext) {
        return Effect.asVoid(
          dispatchConnection([Ping], JsonCodec, hub)(request, module.get(EventBus), Owner),
        );
      }
    }

    const pingReplies = () =>
      writes.filter((frame) => typeof frame === "string" && frame.includes("ping.reply"));
    const published = () =>
      writes.find((frame) => typeof frame === "string" && frame.includes("product_update.42"));

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* Effect.forkScoped(createApplication(Owner));
          channel.push(control("subscribe", "product_update:{prodId}"));
          channel.push(frame("ping"));
          yield* waitFor(() => (pingReplies().length >= 1 ? true : undefined));

          const pong = JSON.stringify({ efkit: "ws", action: "pong" });
          channel.push(JSON.stringify({ efkit: "ws", action: "ping" }));
          expect(yield* waitFor(() => writes.find((frame) => frame === pong))).toBe(pong);
          expect(pingReplies()).toHaveLength(1);

          yield* hub.publish("product_update:42", { name: "Widget" });
          const update = yield* waitFor(published);
          expect(CloudEventCodec.decode(update as string)).toMatchObject({
            type: "com.efkit.product_update.42",
            data: { name: "Widget", prodId: "42" },
          });

          channel.push(control("unsubscribe", "product_update:{prodId}"));
          channel.push(frame("ping"));
          yield* waitFor(() => (pingReplies().length >= 2 ? true : undefined));
          const before = writes.length;
          yield* hub.publish("product_update:42", { name: "Widget" });
          yield* Effect.sleep(20);
          expect(writes.length).toBe(before);

          channel.push(CLOSE);
          yield* Fiber.join(app);
        }),
      ),
    );
  });

  it("uses the custom codec for published frames", async () => {
    const frames: Uint8Array[] = [];
    const codec: WsCodec = {
      decode(frame) {
        return JSON.parse(new TextDecoder().decode(frame as Uint8Array)) as unknown;
      },
      encode(message) {
        return new TextEncoder().encode(JSON.stringify(message));
      },
    };
    const hub = createWsHub(codec);
    hub.register({
      subscriptions: new Set(["product_update:{prodId}"]),
      write: (frame) =>
        Effect.sync(() => {
          frames.push(frame as Uint8Array);
        }),
    });
    await Effect.runPromise(hub.publish("product_update:42", { name: "Widget" }));
    expect(frames).toHaveLength(1);
    expect(CloudEventCodec.decode(frames[0] as Uint8Array).data).toEqual({
      name: "Widget",
      prodId: "42",
    });
  });
});
