import type { EventErrorContext } from "@efkit/events";
import type { HttpEventHandler } from "@efkit/http";
import { createApplication } from "@efkit/app";
import { Module } from "@efkit/core";
import { Get, UseHttp } from "@efkit/http";
import { Cause, Context, Deferred, Effect, Layer, References } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import * as Socket from "effect/socket/Socket";
import { describe, expect, it, vi } from "vitest";
import { httpHost } from "#test-platform";
import type { WsEventHandler } from "../src/index.js";
import { JsonCodec, On, UseWS } from "../src/index.js";
import { runUntilDone } from "./run-until-done.js";
import { wsClient } from "./ws-client.test-helper.js";

const { binaryCodec, closed, connect, envelopeOf, frame, receive } = wsClient;

@On("ping")
class Ping implements WsEventHandler {
  handle() {
    return "pong";
  }
}

@On("fail")
class Fail implements WsEventHandler {
  handle() {
    throw new Error("Handler failed");
  }
}

@Get("/health")
class Health implements HttpEventHandler {
  handle() {
    return HttpServerResponse.text("ok");
  }
}

/** Serves an application of `/text` and `/binary` on the test host until `body` settles. */
function serve(body: (http: string, ws: string, errors: EventErrorContext[]) => Promise<void>) {
  const errors: EventErrorContext[] = [];
  class Observe {
    handle(context: EventErrorContext) {
      errors.push(context);
    }
  }
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(httpHost());
        const server = Context.get(services, HttpServer.HttpServer);
        const http = HttpServer.formatAddress(server.address);
        const done = Deferred.makeUnsafe<void>();
        @Module()
        @UseWS({
          server: { url: "/text" },
          codec: JsonCodec,
          handlers: [Ping, Fail],
          errorHandlers: [Observe],
        })
        @UseWS({ server: { url: "/binary" }, codec: binaryCodec, handlers: [Ping] })
        @UseHttp({ handlers: [Health] })
        class Root {
          onApplicationExecute() {
            return Effect.promise(() => body(http, http.replace("http:", "ws:"), errors)).pipe(
              Deferred.into(done),
            );
          }
        }
        yield* runUntilDone(
          createApplication(Root).pipe(Effect.provideService(HttpServer.HttpServer, server)),
          done,
        );
      }),
    ).pipe(Effect.provideService(References.MinimumLogLevel, "None")),
  );
}

describe("WebSocket on the test host", () => {
  it("upgrades on the shared HTTP server and exchanges text and binary frames", async () => {
    await serve(async (http, ws, errors) => {
      const health = await fetch(`${http}/health`);
      expect(await health.text()).toBe("ok");
      // A plain request to the endpoint is not an upgrade.
      expect((await fetch(`${http}/text`)).status).toBe(400);
      expect(errors.map(({ step }) => step)).toEqual(["ws.upgrade"]);

      const text = await connect(`${ws}/text`);
      const textReply = receive(text);
      text.send(frame("ping"));
      const textMessage = await textReply;
      expect(textMessage.data).toBeTypeOf("string");
      expect(envelopeOf(textMessage).data).toBe("pong");
      text.close(1000);

      const binary = await connect(`${ws}/binary`);
      const binaryReply = receive(binary);
      binary.send(new TextEncoder().encode(frame("ping")));
      const binaryMessage = await binaryReply;
      expect(binaryMessage.data).toBeInstanceOf(ArrayBuffer);
      expect(envelopeOf(binaryMessage).data).toBe("pong");
      binary.close(1000);
    });
  });

  it("carries close codes from the client to the server and back", async () => {
    await serve(async (_http, ws, errors) => {
      // A failing handler closes the connection as an internal error.
      const failing = await connect(`${ws}/text`);
      const failure = closed(failing);
      failing.send(frame("fail"));
      expect((await failure).code).toBe(1011);
      expect(errors.map(({ step }) => step)).toEqual(["ws.dispatch"]);

      // A normal close is echoed and ends the connection without an error.
      const normal = await connect(`${ws}/text`);
      const normalClose = closed(normal);
      normal.close(1000);
      expect((await normalClose).code).toBe(1000);

      // Any other close code reaches the server, which reports it.
      const abnormal = await connect(`${ws}/text`);
      const abnormalClose = closed(abnormal);
      abnormal.close(4000);
      expect((await abnormalClose).code).toBe(4000);
      await vi.waitFor(() => expect(errors).toHaveLength(2));
      const [, reported] = errors;
      expect(reported?.step).toBe("ws.read");
      const error = reported && Cause.squash(reported.cause);
      expect(Socket.isSocketError(error) && error.reason).toMatchObject({
        _tag: "SocketCloseError",
        code: 4000,
      });
    });
  });

  it("closes open sockets when the application shuts down", async () => {
    let shutdown: Promise<CloseEvent> | undefined;
    await serve(async (_http, ws) => {
      const socket = await connect(`${ws}/text`);
      const reply = receive(socket);
      socket.send(frame("ping"));
      await reply;
      shutdown = closed(socket);
    });
    expect((await shutdown)?.code).toBe(1001);
  });
});
