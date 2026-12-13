import type { ModuleClass } from "@efkit/core/contracts";
import { NodeSocketServer } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { Module, UseLayer, createToken } from "@efkit/core";
import { OnMessage, UseMessaging } from "@efkit/messaging";
import { Context, Deferred, Effect, Fiber, Layer, References } from "effect";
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

function socketListener() {
  const listening = Deferred.makeUnsafe<number>();
  const connection = Layer.tap(
    NodeSocketServer.layerWebSocket({ port: 0, host: "127.0.0.1" }),
    (services) => {
      const { address } = Context.get(services, SocketServer.SocketServer);
      if (!("port" in address) || address.port <= 0) {
        return Effect.die(new Error("WebSocket server did not bind a TCP port"));
      }
      return Deferred.succeed(listening, address.port);
    },
  );
  return { connection, listening };
}

function withServer<A>(
  root: ModuleClass,
  listening: Deferred.Deferred<number>,
  use: (port: number) => Promise<A>,
): Promise<A> {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const app = yield* Effect.forkScoped(createApplication(root));
        const request = Deferred.await(listening).pipe(
          Effect.flatMap((port) => Effect.promise(() => use(port))),
        );
        const stopped = Fiber.join(app).pipe(
          Effect.andThen(
            Effect.die(new Error("WebSocket application exited before the test finished")),
          ),
        );
        return yield* Effect.raceFirst(request, stopped);
      }),
    ).pipe(Effect.provideService(References.MinimumLogLevel, "None")),
  );
}

describe("WebSocket on a platform socket server", () => {
  it("serves handlers on the connection it is given, with no HTTP module and no uWebSockets", async () => {
    const { connection, listening } = socketListener();
    @Module()
    @UseWS({
      server: { url: "/echo" },
      codec: JsonCodec,
      handlers: [Ping],
      connection,
    })
    class App {}
    const reply = await withServer(App, listening, async (port) => {
      const socket = await connect(port, "/echo");
      const response = await ask(socket, "ping");
      socket.close(1000);
      return response;
    });
    expect(reply).toEqual({ pong: true, hasRequest: false });
  });

  it("works from the concept form: a token the module provides, selected by the adapter option", async () => {
    const { connection, listening } = socketListener();
    const Adapter = createToken<WsAdapter>("provided-ws");
    @Module()
    @UseLayer(
      ws(
        {
          server: { url: "/x" },
          codec: JsonCodec,
          connection,
        },
        Adapter,
      ).provider,
    )
    @UseMessaging({ adapter: Adapter, handlers: [Ping] })
    class App {}
    const reply = await withServer(App, listening, async (port) => {
      const socket = await connect(port, "/x");
      const response = await ask(socket, "ping");
      socket.close(1000);
      return response;
    });
    expect(reply).toMatchObject({ pong: true });
  });

  it("does not start serving when the application is a cli", async () => {
    const port = 18_413;
    @Module()
    @UseWS({
      server: { url: "/echo" },
      codec: JsonCodec,
      handlers: [Ping],
      connection: NodeSocketServer.layerWebSocket({ port, host: "127.0.0.1" }),
    })
    class App {}
    await Effect.runPromise(
      createApplication(App, { app: { cli: { enable: true } } }).pipe(
        Effect.provideService(References.MinimumLogLevel, "None"),
      ),
    );
    await expect(connect(port, "/echo")).rejects.toBeDefined();
  });

  it("keeps the upgrade-endpoint mode when no connection is given", () => {
    const definition = ws({ server: { url: "/shared" } });
    expect(definition.mount).toBeTypeOf("function");
    expect(
      ws({ server: { url: "/own" }, connection: NodeSocketServer.layerWebSocket({ port: 0 }) })
        .mount,
    ).toBeUndefined();
  });
});
