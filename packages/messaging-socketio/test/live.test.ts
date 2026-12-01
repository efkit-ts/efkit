import type { MessagingEventContext } from "@effex/messaging";
import { createModuleApplication } from "@effex/app";
import { Module, UseLayer, createToken } from "@effex/core";
import { OnMessage, UseMessaging } from "@effex/messaging";
import { Effect } from "effect";
import { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { io } from "socket.io-client";
import { describe, expect, it } from "vitest";
import type { SocketIoAdapter } from "../src/index.js";
import { socketio } from "../src/index.js";

describe("live Socket.IO consumer", () => {
  it("uses common message admission for real Socket.IO events and cleans up attached listeners", async () => {
    const http = new HttpServer();
    const server = new Server(http);
    const connection = createToken<Server>("socketio");
    const seen: unknown[] = [];
    @OnMessage("greet")
    class Greet {
      async handle(context: MessagingEventContext) {
        expect(context.parent).toBeUndefined();
        expect(context.metadata.eventName).toBe("messaging:greet");
        seen.push(context.message);
      }
    }
    @Module()
    @UseLayer(connection, server)
    @UseMessaging({ adapter: socketio({ connection, events: ["greet"] }), handlers: [Greet] })
    class Root {}
    await new Promise<void>((resolve) => {
      http.listen(0, "127.0.0.1", resolve);
    });
    try {
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            yield* createModuleApplication(Root);
            const address = http.address();
            if (!address || typeof address === "string") {
              throw new Error("Expected TCP address");
            }
            const client = yield* Effect.acquireRelease(
              Effect.sync(() =>
                io(`http://127.0.0.1:${address.port}`, { transports: ["websocket"] }),
              ),
              (socket) =>
                Effect.sync(() => {
                  socket.close();
                }),
            );
            yield* Effect.promise(
              () =>
                new Promise<void>((resolve, reject) => {
                  client.once("connect", resolve);
                  client.once("connect_error", reject);
                }),
            );
            const ack = yield* Effect.promise(() =>
              client.timeout(2000).emitWithAck("greet", { name: "Ada" }),
            );
            expect(ack).toEqual({ ok: true });
            expect(seen).toEqual([{ eventName: "greet", data: { name: "Ada" } }]);
          }),
        ),
      );
      expect(server.of("/").listenerCount("connection")).toBe(0);
      expect(http.listening).toBe(true);
    } finally {
      await server.close();
    }
  });
});

describe("socketio adapter definition", () => {
  it("names the adapter with a generated token unless one is given", () => {
    const connection = createToken<Server>("socket-server");
    const named = createToken<SocketIoAdapter>("named-socketio");
    const first = socketio({ connection, events: ["a"] });
    expect(first.token).not.toBe(socketio({ connection, events: ["a"] }).token);
    expect(socketio({ connection, events: ["a"] }, named).token).toBe(named);
    expect(first.channels).toEqual(["a"]);
  });
});
