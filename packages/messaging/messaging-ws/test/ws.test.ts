import type { EventErrorContext } from "@efkit/events";
import type { HttpEventHandler } from "@efkit/http";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import {
  CloudEventCodec,
  EventModule,
  MessageLifecycle,
  Middleware,
  OnError,
  OnStage,
  UseMiddleware,
} from "@efkit/events";
import { Get, HttpMiddlewareId, HttpPayloadMiddleware, UseHttp } from "@efkit/http";
import * as UwsHttpServer from "@efkit/http-uws";
import { UseMessaging } from "@efkit/messaging";
import { Context, Effect, Layer, References, Schema } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import type { WsAdapter, WsCodec, WsEventContext, WsEventHandler } from "../src/index.js";
import { JsonCodec, On, UseWS, ws } from "../src/index.js";

/** One CloudEvents frame, as a client sends it: `type` is `com.efkit.ws.<event>`. */
const frame = (event: string, data: unknown = {}, type = `com.efkit.ws.${event}`) =>
  JSON.stringify({
    specversion: "1.0",
    id: "frame-1",
    source: "client:test",
    type,
    time: "2026-12-09T08:42:00.000Z",
    data,
  });

/** The CloudEvents envelope the server replied with. */
const envelopeOf = (message: MessageEvent) =>
  CloudEventCodec.decode(
    typeof message.data === "string" ? message.data : new Uint8Array(message.data as ArrayBuffer),
  );

const pingContexts: WsEventContext[] = [];
let notices = 0;

const ObserveError = Context.Service<(context: EventErrorContext) => void>("test/ws/observe-error");

@OnError(Error)
class SocketFailure {
  handle(context: EventErrorContext) {
    return Effect.map(ObserveError, (observe) => {
      observe(context);
      return "not a reply";
    });
  }
}
@Middleware()
class PingGuard {
  @OnStage(MessageLifecycle, "validate")
  guard(context: WsEventContext) {
    pingContexts.push(context);
  }
}

@On("ping")
@UseMiddleware(PingGuard)
class Ping implements WsEventHandler {
  handle() {
    return "pong";
  }
}

@On("subscribe")
class Subscribe implements WsEventHandler {
  handle(context: WsEventContext) {
    expect(context.message).toEqual({});
    return { subscribed: true };
  }
}

@On("raw")
class RawText implements WsEventHandler {
  handle(context: WsEventContext) {
    return context.message;
  }
}

@On("notice")
class Notice implements WsEventHandler {
  handle() {
    notices++;
  }
}

@On("ping")
class First implements WsEventHandler {
  handle() {
    return "first";
  }
}

@On("ping")
class AlsoMatches implements WsEventHandler {
  handle() {
    return "second";
  }
}

class PublishAdapter extends Context.Service<PublishAdapter, WsAdapter>()("test/ws-publish") {}
const publishAdapter = ws({ server: { url: "/publish" }, codec: JsonCodec }, PublishAdapter);

@On("broadcast")
class Broadcast implements WsEventHandler {
  *handle(context: WsEventContext<{ event: string; data: unknown }>) {
    const adapter = yield* PublishAdapter;
    yield* adapter.publish(context.message.event, context.message.data);
  }
}
@Get("/health")
class Health implements HttpEventHandler {
  handle() {
    return HttpServerResponse.text("ok");
  }
}

const binaryCodec: WsCodec = {
  decode(frame) {
    if (!(frame instanceof Uint8Array)) {
      throw new TypeError("Expected binary");
    }
    return JSON.parse(new TextDecoder().decode(frame)) as unknown;
  },
  encode(message) {
    return new TextEncoder().encode(JSON.stringify(message));
  },
};

const failingCodec: WsCodec = {
  decode(frame) {
    const text = typeof frame === "string" ? frame : new TextDecoder().decode(frame);
    return JSON.parse(text) as unknown;
  },
  encode() {
    throw new Error("Cannot encode reply");
  },
};

@Module()
@UseWS({
  server: { url: "/echo" },
  handlers: [],
  errorHandlers: [SocketFailure],
})
@UseWS({
  server: { url: "/json" },
  handlers: [Ping, Subscribe, RawText, Notice],
  codec: JsonCodec,
})
@UseWS({ server: { url: "/binary" }, handlers: [Ping], codec: binaryCodec })
@UseWS({ server: { url: "/encode-error" }, handlers: [Ping], codec: failingCodec })
@UseWS({ server: { url: "/overlap" }, handlers: [First, AlsoMatches], codec: JsonCodec })
@UseMessaging({ adapter: publishAdapter, handlers: [Ping, Broadcast] })
@UseHttp({ handlers: [Health] })
class App {}

async function connect(url: string): Promise<WebSocket> {
  const socket = new WebSocket(url);
  socket.binaryType = "arraybuffer";
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  return socket;
}

function receive(socket: WebSocket): Promise<MessageEvent> {
  return new Promise((resolve) => socket.addEventListener("message", resolve, { once: true }));
}

function closed(socket: WebSocket): Promise<CloseEvent> {
  return new Promise((resolve) => socket.addEventListener("close", resolve, { once: true }));
}

describe("@efkit/messaging-ws", () => {
  it("rejects values that a codec cannot represent", () => {
    expect(() => JsonCodec.decode(new Uint8Array([123, 125]))).toThrow(
      "JSON WebSocket messages must be text",
    );
    expect(() => JsonCodec.encode(1n)).toThrow();
  });

  it("rejects HTTP payload middleware on a WebSocket handler at startup", async () => {
    @On("invalid")
    @UseMiddleware(
      HttpPayloadMiddleware,
      { query: Schema.Struct({ name: Schema.String }) },
      { id: HttpMiddlewareId.payload },
    )
    class Invalid implements WsEventHandler {
      handle() {}
    }

    @Module()
    @UseWS({ server: { url: "/invalid" }, handlers: [Invalid] })
    class InvalidApp {}

    await expect(Effect.runPromise(createApplication(InvalidApp))).rejects.toThrow(
      "Unknown middleware stage: validate",
    );
  });

  it("rejects an endpoint that conflicts with an HTTP route", async () => {
    @Get("/collision")
    class HttpHandler implements HttpEventHandler {
      handle() {
        return HttpServerResponse.empty();
      }
    }

    @Module()
    @UseWS({ server: { url: "/collision" }, handlers: [Ping] })
    @UseHttp({ handlers: [HttpHandler] })
    class Collision {}

    await expect(Effect.runPromise(createApplication(Collision))).rejects.toThrow(
      "Multiple HTTP handlers for GET /collision",
    );
  });

  it("routes messages on the shared HTTP server and rejects missing or overlapping matches", async () => {
    const errors: EventErrorContext[] = [];
    class RootFailure {
      handle(context: EventErrorContext) {
        errors.push(context);
      }
    }
    @Module()
    @UseModule(App)
    @UseModule(EventModule.configure({ errorHandlers: [RootFailure] }), {
      shared: true,
    })
    class Root {}
    pingContexts.length = 0;
    notices = 0;
    let shutdownClose: Promise<CloseEvent> | undefined;
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(UwsHttpServer.layer({ port: 0 }));
          const server = Context.get(services, HttpServer.HttpServer);
          const url = HttpServer.formatAddress(server.address);
          const wsUrl = url.replace("http:", "ws:");
          yield* createApplication(Root).pipe(
            Effect.provideService(HttpServer.HttpServer, server),
            Effect.provideService(ObserveError, (error) => {
              errors.push(error);
            }),
            Effect.forkScoped,
          );
          yield* Effect.tryPromise(async () => {
            let ready = false;
            for (let attempt = 0; attempt < 100; attempt++) {
              const response = await fetch(`${url}/health`);
              if (response.status === 200) {
                expect(await response.text()).toBe("ok");
                ready = true;
                break;
              }
              await new Promise((resolve) => setTimeout(resolve, 10));
            }
            if (!ready) {
              throw new Error("HTTP server did not start");
            }
            expect((await fetch(`${url}/echo`)).status).toBe(400);

            // /json is the primary routed server: frames are envelope objects.
            const socket = await connect(`${wsUrl}/json`);
            let response = receive(socket);
            socket.send(frame("ping"));
            // A reply is a CloudEvents envelope that continues the request's chain and names it the cause.
            expect(envelopeOf(await response)).toMatchObject({
              type: "com.efkit.ws.ping.reply",
              source: "ws",
              correlationid: "frame-1",
              causationid: "frame-1",
              data: "pong",
            });
            expect(pingContexts).toHaveLength(1);
            // The handler receives the CloudEvents `data`; the envelope's source is the metadata source.
            expect(pingContexts[0]?.message).toEqual({});
            expect(pingContexts[0]?.input).toBe(pingContexts[0]?.message);
            expect(pingContexts[0]?.event.source).toBe("client:test");
            expect(pingContexts[0]?.module).toBe(App);
            socket.send(frame("notice"));
            response = receive(socket);
            socket.send(frame("ping"));
            expect(envelopeOf(await response).data).toBe("pong");
            expect(notices).toBe(1);
            expect(pingContexts).toHaveLength(2);
            expect(pingContexts[0]?.store).not.toBe(pingContexts[1]?.store);
            response = receive(socket);
            socket.send(frame("raw"));
            expect(envelopeOf(await response).data).toEqual({});
            response = receive(socket);
            socket.send(frame("subscribe"));
            expect(envelopeOf(await response).data).toEqual({ subscribed: true });
            const unmatched = closed(socket);
            socket.send(frame("unknown"));
            expect((await unmatched).code).toBe(1011);

            // Bare strings are application data, never events: they close as
            // selection failures like any unmatched frame.
            const stringSocket = await connect(`${wsUrl}/json`);
            const unmatchedString = closed(stringSocket);
            stringSocket.send('"ping"');
            expect((await unmatchedString).code).toBe(1011);

            const reopened = await connect(`${wsUrl}/json`);
            const malformed = closed(reopened);
            reopened.send("{invalid");
            expect((await malformed).code).toBe(1011);

            // An event of another application is not ours.
            const foreign = await connect(`${wsUrl}/json`);
            const foreignClose = closed(foreign);
            foreign.send(frame("ping", {}, "com.other.ws.ping"));
            expect((await foreignClose).code).toBe(1011);
            // The namespace is not checked: an event of another namespace is routed by its event.
            const otherNamespace = await connect(`${wsUrl}/json`);
            const otherReply = receive(otherNamespace);
            otherNamespace.send(frame("ping", {}, "com.efkit.messaging.ping"));
            expect(envelopeOf(await otherReply).data).toBe("pong");
            otherNamespace.close(1000);

            const echo = await connect(`${wsUrl}/echo`);
            // Name-routed transports cannot match unnamed binary frames;
            // they close as selection failures like any unmatched message.
            const unnamed = closed(echo);
            echo.send(new Uint8Array([0, 1, 255]));
            expect((await unnamed).code).toBe(1011);

            const custom = await connect(`${wsUrl}/binary`);
            response = receive(custom);
            custom.send(new TextEncoder().encode(frame("ping")));
            expect(envelopeOf(await response).data).toBe("pong");
            const invalidFrame = closed(custom);
            custom.send("ping");
            expect((await invalidFrame).code).toBe(1011);

            const encodingError = await connect(`${wsUrl}/encode-error`);
            const encodingClose = closed(encodingError);
            encodingError.send(frame("ping"));
            expect((await encodingClose).code).toBe(1011);

            const overlapping = await connect(`${wsUrl}/overlap`);
            const overlapClose = closed(overlapping);
            overlapping.send(frame("ping"));
            expect((await overlapClose).code).toBe(1011);

            const publisher = await connect(`${wsUrl}/publish`);
            publisher.send(
              JSON.stringify({
                efkit: "ws",
                action: "subscribe",
                pattern: "product_update:{prodId}",
              }),
            );
            const update = receive(publisher);
            publisher.send(
              frame("broadcast", { event: "product_update:42", data: { name: "Widget" } }),
            );
            expect(envelopeOf(await update)).toMatchObject({
              type: "com.efkit.product_update.42",
              data: { name: "Widget", prodId: "42" },
            });
            publisher.close(1000);

            const normal = await connect(`${wsUrl}/echo`);
            const done = closed(normal);
            normal.close(1000);
            expect((await done).code).toBe(1000);
            expect(errors.map(({ step }) => step)).toEqual([
              "ws.upgrade",
              "ws.dispatch", // unknown event
              "ws.decode", // a bare string is not an envelope
              "ws.decode", // malformed JSON
              "ws.decode", // another application's prefix
              "ws.decode", // an unnamed binary frame
              "ws.decode", // a binary codec given text
              "ws.encode",
              "ws.dispatch", // overlapping handlers
            ]);
            expect(errors.every((error) => error.module === App)).toBe(true);
            const active = await connect(`${wsUrl}/echo`);
            shutdownClose = closed(active);
          });
        }),
      ).pipe(Effect.provideService(References.MinimumLogLevel, "None")),
    );
    expect(shutdownClose).toBeDefined();
    await shutdownClose;
  });
});
