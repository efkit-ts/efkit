import { createApplication } from "@effex/app";
import { bootstrap } from "@effex/app/host";
import { Module, UseModule } from "@effex/core";
import {
  EventModule,
  MessageLifecycle,
  Middleware,
  OnError,
  OnStage,
  UseMiddleware,
} from "@effex/events";
import { Get, Payload, UseHttp } from "@effex/http";
import * as UwsHttpServer from "@effex/http-uws";
import { Context, Effect, Layer, References, Schema, SchemaGetter } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { JsonCodec, On, PlaintextCodec, UseWS, WsMiddlewareId } from "../src/index.js";
import type { HttpEventHandler } from "@effex/http";
import type { EventErrorContext } from "@effex/events";
import type { UseWSOptions, WsCodec, WsEventContext, WsEventHandler } from "../src/index.js";

const pingContexts: WsEventContext[] = [];
let notices = 0;
let validatedMessages = 0;
let envelopeMatcherCalls = 0;

const NormalizeEvent = Context.Service<(value: string) => string>("test/ws/normalize-event");
const ObserveError = Context.Service<(context: EventErrorContext) => void>("test/ws/observe-error");

@OnError()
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

@On({ eventName: "subscribe" })
class Subscribe implements WsEventHandler {
  handle(context: WsEventContext) {
    expect(context.message).toEqual({ eventName: "subscribe" });
    return { subscribed: true };
  }
}

@On(
  (message) =>
    typeof message === "object" &&
    message !== null &&
    "eventName" in message &&
    typeof message.eventName === "string" &&
    message.eventName.trim().toLowerCase() === "subscribe",
)
class ValidatedSubscribe implements WsEventHandler<typeof Envelope.Type> {
  handle(context: WsEventContext<typeof Envelope.Type>) {
    validatedMessages++;
    expect(context.input).toEqual({ eventName: "subscribe", payload: 42 });
    expect(context.message).toBe(context.input);
    expect(context.rawMessage).toBe('{"eventName":" SUBSCRIBE ","payload":"42"}');
    return { payload: context.message.payload };
  }
}

@On(() => {
  envelopeMatcherCalls++;
  return false;
})
class EnvelopeMatcherProbe implements WsEventHandler {
  handle() {
    throw new Error("Unmatched handler must not run");
  }
}

@On((message) => message instanceof Uint8Array)
class Binary implements WsEventHandler {
  handle(context: WsEventContext) {
    if (!(context.message instanceof Uint8Array)) {
      throw new TypeError("Expected bytes");
    }
    return context.message;
  }
}

@On((message) => typeof message === "number" && message > 0)
class NumberMessage implements WsEventHandler {
  handle() {
    return 124;
  }
}

@On('"ping"')
class QuotedText implements WsEventHandler {
  handle() {
    return "quoted";
  }
}

@On("123")
class NumberText implements WsEventHandler {
  handle() {
    return "plain number";
  }
}

@On('{"eventName":"subscribe"}')
class JsonText implements WsEventHandler {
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

@On((message) => typeof message === "string")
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
    return new TextDecoder().decode(frame);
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
    return PlaintextCodec.decode(frame);
  },
  encode() {
    throw new Error("Cannot encode reply");
  },
};

@Module()
@UseWS({
  server: { url: "/echo" },
  handlers: [Ping, Binary, QuotedText, NumberText, JsonText, Notice, SocketFailure],
})
@UseWS({ server: { url: "/json" }, handlers: [Ping, Subscribe, NumberMessage], codec: JsonCodec })
@UseWS({
  server: { url: "/envelope" },
  handlers: [ValidatedSubscribe, EnvelopeMatcherProbe],
  codec: JsonCodec,
  envelope: Envelope,
})
@UseWS({ server: { url: "/binary" }, handlers: [Ping], codec: binaryCodec })
@UseWS({ server: { url: "/encode-error" }, handlers: [Ping], codec: failingCodec })
@UseWS({ server: { url: "/overlap" }, handlers: [First, AlsoMatches] })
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

describe("@effex/ws", () => {
  it("identifies the automatically attached envelope middleware", () => {
    expect(EventModule.getMiddleware(App)).toContainEqual(
      expect.objectContaining({ id: WsMiddlewareId.envelope }),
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

  it("rejects HTTP payload middleware on a WebSocket handler at bootstrap", async () => {
    @On("invalid")
    @Payload({ query: Schema.Struct({ name: Schema.String }) })
    class Invalid implements WsEventHandler {
      handle() {}
    }

    @Module()
    @UseWS({ server: { url: "/invalid" }, handlers: [Invalid] })
    class InvalidApp {}

    await expect(bootstrap(InvalidApp)).rejects.toThrow("Unknown middleware stage: validate");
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

    await expect(bootstrap(Collision)).rejects.toThrow("Multiple HTTP handlers for GET /collision");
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
    @UseModule(EventModule, { defaultErrorHandler: RootFailure }, { shared: true })
    class Root {}
    pingContexts.length = 0;
    notices = 0;
    validatedMessages = 0;
    envelopeMatcherCalls = 0;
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
            const socket = await connect(`${wsUrl}/echo`);
            let response = receive(socket);
            socket.send("ping");
            expect((await response).data).toBe("pong");
            response = receive(socket);
            socket.send('"ping"');
            expect((await response).data).toBe("quoted");
            expect(pingContexts).toHaveLength(1);
            expect(pingContexts[0]?.message).toBe("ping");
            expect(pingContexts[0]?.input).toBe("ping");
            expect(pingContexts[0]?.metadata.source).toBe("ws");
            expect(pingContexts[0]?.metadata.module).toBe(App);
            socket.send("notice");
            response = receive(socket);
            socket.send("ping");
            expect((await response).data).toBe("pong");
            expect(notices).toBe(1);
            expect(pingContexts).toHaveLength(2);
            expect(pingContexts[0]?.store).not.toBe(pingContexts[1]?.store);
            response = receive(socket);
            socket.send('{"eventName":"subscribe"}');
            expect((await response).data).toBe('{"eventName":"subscribe"}');
            response = receive(socket);
            socket.send("123");
            expect((await response).data).toBe("plain number");
            response = receive(socket);
            socket.send(new Uint8Array([0, 1, 255]));
            expect(new Uint8Array((await response).data as ArrayBuffer)).toEqual(
              new Uint8Array([0, 1, 255]),
            );
            const unmatched = closed(socket);
            socket.send("unknown");
            expect((await unmatched).code).toBe(1011);

            const json = await connect(`${wsUrl}/json`);
            response = receive(json);
            json.send('{"eventName":"subscribe"}');
            expect(JSON.parse((await response).data as string)).toEqual({ subscribed: true });
            response = receive(json);
            json.send("123");
            expect(JSON.parse((await response).data as string)).toBe(124);
            response = receive(json);
            json.send('"ping"');
            expect(JSON.parse((await response).data as string)).toBe("pong");
            const malformed = closed(json);
            json.send("{invalid");
            expect((await malformed).code).toBe(1011);

            const validated = await connect(`${wsUrl}/envelope`);
            response = receive(validated);
            validated.send('{"eventName":" SUBSCRIBE ","payload":"42"}');
            expect(JSON.parse((await response).data as string)).toEqual({ payload: 42 });
            expect(validatedMessages).toBe(1);
            expect(envelopeMatcherCalls).toBe(1);
            const invalidEnvelope = closed(validated);
            validated.send('{"eventName":"subscribe","payload":"invalid"}');
            expect((await invalidEnvelope).code).toBe(1011);
            expect(validatedMessages).toBe(1);
            expect(envelopeMatcherCalls).toBe(2);

            const custom = await connect(`${wsUrl}/binary`);
            response = receive(custom);
            custom.send(new TextEncoder().encode("ping"));
            expect(new TextDecoder().decode((await response).data as ArrayBuffer)).toBe("pong");
            const invalidFrame = closed(custom);
            custom.send("ping");
            expect((await invalidFrame).code).toBe(1011);

            const encodingError = await connect(`${wsUrl}/encode-error`);
            const encodingClose = closed(encodingError);
            encodingError.send("ping");
            expect((await encodingClose).code).toBe(1011);

            const overlapping = await connect(`${wsUrl}/overlap`);
            const overlapClose = closed(overlapping);
            overlapping.send("ping");
            expect((await overlapClose).code).toBe(1011);

            const normal = await connect(`${wsUrl}/echo`);
            const done = closed(normal);
            normal.close(1000);
            expect((await done).code).toBe(1000);
            expect(errors.map(({ step }) => step)).toEqual([
              "ws.upgrade",
              "ws.dispatch",
              "ws.decode",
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
