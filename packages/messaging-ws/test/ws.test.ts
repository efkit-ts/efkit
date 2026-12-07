import type { EventErrorContext } from "@efkit/events";
import type { HttpEventHandler } from "@efkit/http";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import {
  EventModule,
  MessageLifecycle,
  Middleware,
  OnError,
  OnStage,
  UseMiddleware,
} from "@efkit/events";
import { Get, HttpMiddlewareId, HttpPayloadMiddleware, UseHttp } from "@efkit/http";
import * as UwsHttpServer from "@efkit/http-uws";
import { Context, Effect, Layer, References, Schema, SchemaGetter } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import type { UseWSOptions, WsCodec, WsEventContext, WsEventHandler } from "../src/index.js";
import { JsonCodec, On, PlaintextCodec, UseWS, WsMiddlewareId } from "../src/index.js";

const pingContexts: WsEventContext[] = [];
let notices = 0;
let validatedMessages = 0;

const NormalizeEvent = Context.Service<(value: string) => string>("test/ws/normalize-event");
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
const NormalizedEvent = Schema.String.pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transformEffect((value) =>
      Effect.map(NormalizeEvent, (normalize) => normalize(value)),
    ),
    encode: SchemaGetter.transform((value) => value),
  }),
);
const Envelope = Schema.Struct({
  eventName: NormalizedEvent,
  payload: Schema.FiniteFromString,
});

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
    expect(context.message).toEqual({ eventName: "subscribe" });
    return { subscribed: true };
  }
}

@On("subscribe")
class ValidatedSubscribe implements WsEventHandler<typeof Envelope.Type> {
  handle(context: WsEventContext<typeof Envelope.Type>) {
    validatedMessages++;
    expect(context.input).toEqual({ eventName: "subscribe", payload: 42 });
    expect(context.message).toBe(context.input);
    expect(context.rawMessage).toBe('{"eventName":" SUBSCRIBE ","payload":"42"}');
    return { payload: context.message.payload };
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
    return JSON.parse(new TextDecoder().decode(frame)) as { eventName: string };
  },
  encode(message) {
    if (typeof message !== "string") {
      throw new TypeError("Expected text");
    }
    return new TextEncoder().encode(message);
  },
};

const failingCodec: WsCodec = {
  decode(frame) {
    const text = typeof frame === "string" ? frame : new TextDecoder().decode(frame);
    return JSON.parse(text) as { eventName: string };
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
@UseWS({
  server: { url: "/envelope" },
  handlers: [ValidatedSubscribe],
  codec: JsonCodec,
  envelope: Envelope,
})
@UseWS({ server: { url: "/binary" }, handlers: [Ping], codec: binaryCodec })
@UseWS({ server: { url: "/encode-error" }, handlers: [Ping], codec: failingCodec })
@UseWS({ server: { url: "/overlap" }, handlers: [First, AlsoMatches], codec: JsonCodec })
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
  it("lets handler middleware replace the automatically attached envelope middleware", async () => {
    @Middleware()
    class ReplacementEnvelope {
      @OnStage(MessageLifecycle, "validate")
      validate(context: WsEventContext) {
        Object.assign(context, { input: "replaced", message: "replaced" });
      }
    }
    @On("raw")
    @UseMiddleware(ReplacementEnvelope, undefined, { id: WsMiddlewareId.envelope, replace: true })
    class ReplacedRaw implements WsEventHandler {
      handle(context: WsEventContext) {
        return context.message;
      }
    }
    @Module()
    @UseWS({
      server: { url: "/replaced" },
      handlers: [ReplacedRaw],
      codec: JsonCodec,
      envelope: Schema.Struct({ eventName: Schema.String }),
    })
    @UseHttp({ handlers: [Health] })
    class Replaced {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(UwsHttpServer.layer({ port: 0 }));
          const server = Context.get(services, HttpServer.HttpServer);
          const url = HttpServer.formatAddress(server.address);
          yield* createApplication(Replaced).pipe(
            Effect.provideService(HttpServer.HttpServer, server),
            Effect.forkScoped,
          );
          yield* Effect.tryPromise(async () => {
            let ready = false;
            for (let attempt = 0; attempt < 100 && !ready; attempt++) {
              ready = (await fetch(`${url}/health`)).status === 200;
              if (!ready) {
                await new Promise((resolve) => setTimeout(resolve, 10));
              }
            }
            expect(ready).toBe(true);
            const socket = await connect(`${url.replace("http:", "ws:")}/replaced`);
            const response = receive(socket);
            socket.send('{"eventName":"raw"}');
            expect(JSON.parse((await response).data as string)).toBe("replaced");
            const done = closed(socket);
            socket.close(1000);
            await done;
          });
        }),
      ).pipe(Effect.provideService(References.MinimumLogLevel, "None")),
    );
  });

  it("rejects an invalid envelope schema", () => {
    const options: UseWSOptions = { server: { url: "/invalid" }, handlers: [] };
    Reflect.set(options, "envelope", {});
    expect(() => UseWS(options)).toThrow("WebSocket envelope must be an Effect schema");
  });

  it("rejects values that a codec cannot represent", () => {
    expect(() => PlaintextCodec.encode({ eventName: "subscribe" })).toThrow(
      "Plaintext WebSocket replies must be text or bytes",
    );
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
    validatedMessages = 0;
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
            Effect.provideService(NormalizeEvent, (value) => value.trim().toLowerCase()),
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
            socket.send('{"eventName":"ping"}');
            expect(JSON.parse((await response).data as string)).toBe("pong");
            expect(pingContexts).toHaveLength(1);
            expect(pingContexts[0]?.message).toEqual({ eventName: "ping" });
            expect(pingContexts[0]?.input).toBe(pingContexts[0]?.message);
            expect(pingContexts[0]?.metadata.source).toBe("ws");
            expect(pingContexts[0]?.metadata.module).toBe(App);
            socket.send('{"eventName":"notice"}');
            response = receive(socket);
            socket.send('{"eventName":"ping"}');
            expect(JSON.parse((await response).data as string)).toBe("pong");
            expect(notices).toBe(1);
            expect(pingContexts).toHaveLength(2);
            expect(pingContexts[0]?.store).not.toBe(pingContexts[1]?.store);
            response = receive(socket);
            socket.send('{"eventName":"raw"}');
            expect(JSON.parse((await response).data as string)).toEqual({ eventName: "raw" });
            response = receive(socket);
            socket.send('{"eventName":"subscribe"}');
            expect(JSON.parse((await response).data as string)).toEqual({ subscribed: true });
            const unmatched = closed(socket);
            socket.send('{"eventName":"unknown"}');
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

            const echo = await connect(`${wsUrl}/echo`);
            // Name-routed transports cannot match unnamed binary frames;
            // they close as selection failures like any unmatched message.
            const unnamed = closed(echo);
            echo.send(new Uint8Array([0, 1, 255]));
            expect((await unnamed).code).toBe(1011);

            const validated = await connect(`${wsUrl}/envelope`);
            response = receive(validated);
            validated.send('{"eventName":" SUBSCRIBE ","payload":"42"}');
            expect(JSON.parse((await response).data as string)).toEqual({ payload: 42 });
            expect(validatedMessages).toBe(1);
            const invalidEnvelope = closed(validated);
            validated.send('{"eventName":"subscribe","payload":"invalid"}');
            expect((await invalidEnvelope).code).toBe(1011);
            expect(validatedMessages).toBe(1);

            const custom = await connect(`${wsUrl}/binary`);
            response = receive(custom);
            custom.send(new TextEncoder().encode('{"eventName":"ping"}'));
            expect(new TextDecoder().decode((await response).data as ArrayBuffer)).toBe("pong");
            const invalidFrame = closed(custom);
            custom.send("ping");
            expect((await invalidFrame).code).toBe(1011);

            const encodingError = await connect(`${wsUrl}/encode-error`);
            const encodingClose = closed(encodingError);
            encodingError.send('{"eventName":"ping"}');
            expect((await encodingClose).code).toBe(1011);

            const overlapping = await connect(`${wsUrl}/overlap`);
            const overlapClose = closed(overlapping);
            overlapping.send('{"eventName":"ping"}');
            expect((await overlapClose).code).toBe(1011);

            const normal = await connect(`${wsUrl}/echo`);
            const done = closed(normal);
            normal.close(1000);
            expect((await done).code).toBe(1000);
            expect(errors.map(({ step }) => step)).toEqual([
              "ws.upgrade",
              "ws.dispatch",
              "ws.dispatch",
              "ws.decode",
              "ws.dispatch",
              "ws.dispatch",
              "ws.decode",
              "ws.encode",
              "ws.dispatch",
            ]);
            expect(
              errors.every(({ metadata }) => metadata.module === App && metadata.source === "ws"),
            ).toBe(true);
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
