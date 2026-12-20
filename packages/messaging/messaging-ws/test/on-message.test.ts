import { NodeSocketServer } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { Module, UseModule, createToken } from "@efkit/core";
import { layer } from "@efkit/http-uws";
import { OnMessage, UseMessaging } from "@efkit/messaging";
import { Context, Deferred, Effect, Layer } from "effect";
import { HttpServer } from "effect/http";
import { expect, it } from "vitest";
import type { WsEventContext } from "../src/index.js";
import { JsonCodec, UseWS, WsAdapter, ws } from "../src/index.js";
import { runUntilDone } from "./run-until-done.js";

it("keeps the messaging namespace shared while selecting WebSocket handlers by their registration", async () => {
  const seen: string[] = [];
  const done = Deferred.makeUnsafe<void>();
  let address = "";
  @OnMessage("ping")
  class First {
    handle(context: WsEventContext) {
      seen.push(context.event.subject);
      expect(context.event.source).toBe("client:test");
      return "first";
    }
  }
  @OnMessage("ping")
  class Second {
    handle(context: WsEventContext) {
      seen.push(context.event.subject);
      return "second";
    }
  }
  @Module()
  @UseMessaging({ adapter: ws({ server: { url: "/first" }, codec: JsonCodec }), handlers: [First] })
  class FirstModule {}
  @Module()
  @UseWS({ server: { url: "/second" }, codec: JsonCodec, handlers: [Second] })
  class SecondModule {}
  @Module()
  @UseModule(FirstModule)
  @UseModule(SecondModule)
  class Root {
    onApplicationExecute() {
      return Effect.gen(function* () {
        yield* Effect.promise(async () => {
          for (const [path, expected] of [
            ["/first", "first"],
            ["/second", "second"],
          ]) {
            const socket = new WebSocket(`${address}${path}`);
            let timeout: ReturnType<typeof setTimeout> | undefined;
            try {
              const response = await new Promise<string>((resolve, reject) => {
                timeout = setTimeout(() => reject(new Error("WebSocket response timed out")), 3000);
                socket.addEventListener(
                  "open",
                  () =>
                    socket.send(
                      JSON.stringify({
                        specversion: "1.0",
                        id: "frame-1",
                        source: "client:test",
                        type: "com.efkit.ws.ping",
                        time: "2026-12-09T08:42:00.000Z",
                        data: {},
                      }),
                    ),
                  { once: true },
                );
                socket.addEventListener("message", ({ data }) => resolve(String(data)), {
                  once: true,
                });
                socket.addEventListener("error", reject, { once: true });
              });
              expect(JSON.parse(response).data).toBe(expected);
            } finally {
              clearTimeout(timeout);
              socket.close();
            }
          }
        });
        yield* Deferred.succeed(done, undefined);
      });
    }
  }

  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(layer({ port: 0 }));
        const server = Context.get(services, HttpServer.HttpServer);
        address = HttpServer.formatAddress(server.address).replace("http:", "ws:");
        yield* runUntilDone(
          createApplication(Root).pipe(Effect.provideService(HttpServer.HttpServer, server)),
          done,
        );
      }),
    ),
  );
  expect(seen).toEqual(["messaging:ping", "messaging:ping"]);
});

it("names each WebSocket adapter with a generated token unless one is given", () => {
  const first = ws({ server: { url: "/a" } });
  const second = ws({ server: { url: "/b" } });
  const named = createToken<WsAdapter>("named-ws");
  expect(first.token).not.toBe(second.token);
  expect(ws({ server: { url: "/c" } }, named).token).toBe(named);
  expect(ws({ server: { url: "/c" } }, named).provider.token).toBe(named);
  expect(first.channels).toEqual(["/a"]);
});

it("keeps the upgrade-endpoint mode when no connection is given", () => {
  const definition = ws({ server: { url: "/shared" } });
  expect(definition.mount).toBeTypeOf("function");
  expect(
    ws({ server: { url: "/own" }, connection: NodeSocketServer.layerWebSocket({ port: 0 }) }).mount,
  ).toBeUndefined();
});
