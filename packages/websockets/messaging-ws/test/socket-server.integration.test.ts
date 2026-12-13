import { NodeSocketServer } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { Module, UseLayer, UseModule, createToken } from "@efkit/core";
import { OnMessage, UseMessaging } from "@efkit/messaging";
import { Deferred, Effect, References } from "effect";
import * as SocketServer from "effect/socket/SocketServer";
import { describe, expect, it } from "vitest";
import type { WsEventContext } from "../src/index.js";
import { JsonCodec, UseWS, WsAdapter, ws } from "../src/index.js";

@OnMessage("ping")
class Ping {
  handle(context: WsEventContext) {
    return { pong: true, hasRequest: context.request !== undefined };
  }
}

function connect(port: number, path: string): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  return new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve(socket), { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
}

/** Sends one CloudEvents frame and resolves with the `data` of the reply envelope. */
function ask(socket: WebSocket, event: string): Promise<unknown> {
  return new Promise((resolve) => {
    socket.addEventListener(
      "message",
      (message) => resolve((JSON.parse(message.data as string) as { data: unknown }).data),
      { once: true },
    );
    socket.send(
      JSON.stringify({
        specversion: "1.0",
        id: "frame-1",
        source: "client:test",
        type: `com.efkit.ws.${event}`,
        time: "2026-12-09T08:42:00.000Z",
        data: {},
      }),
    );
  });
}

async function withServer<A>(
  root: new () => unknown,
  use: (port: number) => Promise<A>,
): Promise<A> {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const started = yield* Deferred.make<void>();
        yield* createApplication(root as never).pipe(Effect.forkScoped);
        yield* Effect.sleep("50 millis");
        yield* Deferred.succeed(started, undefined);
        return yield* Effect.promise(() => use(PORT));
      }),
    ).pipe(Effect.provideService(References.MinimumLogLevel, "None")),
  );
}

let PORT = 0;

describe("WebSocket on a platform socket server", () => {
  it("serves handlers on the connection it is given, with no HTTP module and no uWebSockets", async () => {
    PORT = 18_411;
    @Module()
    @UseWS({
      server: { url: "/echo" },
      codec: JsonCodec,
      handlers: [Ping],
      connection: NodeSocketServer.layerWebSocket({ port: PORT, host: "127.0.0.1" }),
    })
    class App {}
    const reply = await withServer(App, async (port) => {
      const socket = await connect(port, "/echo");
      const response = await ask(socket, "ping");
      socket.close(1000);
      return response;
    });
    expect(reply).toEqual({ pong: true, hasRequest: false });
  });

  it("works from the concept form: a token the module provides, selected by the adapter option", async () => {
    PORT = 18_412;
    const Adapter = createToken<WsAdapter>("provided-ws");
    @Module()
    @UseLayer(
      ws(
        {
          server: { url: "/x" },
          codec: JsonCodec,
          connection: NodeSocketServer.layerWebSocket({ port: PORT, host: "127.0.0.1" }),
        },
        Adapter,
      ).provider,
    )
    @UseMessaging({ adapter: Adapter, handlers: [Ping] })
    class App {}
    const reply = await withServer(App, async (port) => {
      const socket = await connect(port, "/x");
      const response = await ask(socket, "ping");
      socket.close(1000);
      return response;
    });
    expect(reply).toMatchObject({ pong: true });
  });

  it("does not start serving when the application is a cli", async () => {
    PORT = 18_413;
    @Module()
    @UseWS({
      server: { url: "/echo" },
      codec: JsonCodec,
      handlers: [Ping],
      connection: NodeSocketServer.layerWebSocket({ port: PORT, host: "127.0.0.1" }),
    })
    class App {}
    await Effect.runPromise(
      createApplication(App, { app: { cli: { enable: true } } }).pipe(
        Effect.provideService(References.MinimumLogLevel, "None"),
      ),
    );
    await expect(connect(PORT, "/echo")).rejects.toBeDefined();
  });

  it("keeps the upgrade-endpoint mode when no connection is given", () => {
    const definition = ws({ server: { url: "/shared" } });
    expect(definition.mount).toBeTypeOf("function");
    expect(
      ws({ server: { url: "/own" }, connection: NodeSocketServer.layerWebSocket({ port: 0 }) })
        .mount,
    ).toBeUndefined();
    void SocketServer;
    void UseModule;
  });
});
