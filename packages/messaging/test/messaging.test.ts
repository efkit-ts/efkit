import { createModuleApplication } from "@effex/app";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import { On } from "@effex/events";
import { Get, UseHttp } from "@effex/http";
import { Deferred, Effect, Fiber, Logger, Option } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { describe, expect, it } from "vitest";
import { JsonMessageCodec, UseMessaging } from "../src/index.js";
import type {
  MessagingAdapter,
  MessagingClient,
  MessagingCodec,
  MessagingEventContext,
  MessagingRecord,
} from "../src/index.js";

class FakeAdapter implements MessagingAdapter {
  readonly publications: unknown[] = [];
  readonly started = Deferred.makeUnsafe<void>();
  dispatch: ((record: MessagingRecord) => Effect.Effect<void, unknown>) | undefined;
  closed = false;

  publish(message: unknown) {
    return Effect.sync(() => {
      this.publications.push(message);
    });
  }

  consume(dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>) {
    return Effect.acquireRelease(
      Effect.sync(() => {
        this.dispatch = dispatch;
        Deferred.doneUnsafe(this.started, Effect.void);
        return Effect.never;
      }),
      () =>
        Effect.sync(() => {
          this.closed = true;
        }),
    );
  }
}

const record = (value: string): MessagingRecord => ({
  destination: "topic",
  value: new TextEncoder().encode(value),
});

describe("messaging modules", () => {
  it("binds codec and publication methods at startup while retaining live instance state", async () => {
    const adapter = new FakeAdapter();
    const Adapter = createToken<MessagingAdapter>("bound-adapter");
    const Client = createToken<MessagingClient>("bound-client");
    const seen: string[] = [];
    let handled = 0;
    class Codec implements MessagingCodec {
      label = "initial";

      encode(value: unknown) {
        seen.push(this.label);
        return JsonMessageCodec.encode(value);
      }

      decode(value: MessagingRecord["value"]) {
        seen.push(this.label);
        return JsonMessageCodec.decode(value);
      }
    }
    const codec = new Codec();
    @On("ready")
    class Handler {
      handle() {
        handled++;
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({ adapter: Adapter, client: Client, handlers: [Handler], codec })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root);
          codec.label = "live";
          codec.encode = codec.decode = () => {
            throw new Error("Codec method was resolved again");
          };
          adapter.publish = () => {
            throw new Error("Adapter method was resolved again");
          };
          const publication = app.get(Client).publish({ destination: "orders", payload: "ready" });
          expect(seen).toEqual([]);
          yield* publication;
          if (!adapter.dispatch) {
            throw new Error("Missing consumer");
          }
          yield* adapter.dispatch(record('"ready"'));
          expect(seen).toEqual(["live", "live"]);
          expect(adapter.publications).toEqual([{ destination: "orders", value: '"ready"' }]);
          expect(handled).toBe(1);
        }),
      ),
    );
    expect(adapter.closed).toBe(true);
  });

  it("reports consumers only after acquisition succeeds", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    const adapter = new FakeAdapter();
    const Adapter = createToken<MessagingAdapter>("adapter");
    const Client = createToken<MessagingClient>("client");
    @On("message")
    class Handler {
      handle() {}
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      client: Client,
      handlers: [Handler],
      codec: JsonMessageCodec,
    })
    class Ready {}
    await Effect.runPromise(
      Effect.scoped(createModuleApplication(Ready)).pipe(Effect.provide(logger)),
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        message: "Messaging consumers started",
        annotations: expect.objectContaining({ consumers: 1 }),
      }),
    );

    records.length = 0;
    const failure = new Error("consumer failed");
    const broken: MessagingAdapter = {
      publish: () => Effect.void,
      consume: () => Effect.fail(failure),
    };
    @Module()
    @UseLayer(Adapter, broken)
    @UseMessaging({
      adapter: Adapter,
      client: Client,
      handlers: [Handler],
      codec: JsonMessageCodec,
    })
    class Broken {}
    await expect(
      Effect.runPromise(
        Effect.scoped(createModuleApplication(Broken)).pipe(Effect.provide(logger)),
      ),
    ).rejects.toThrow();
    expect(records.some(({ message }) => message === "Messaging consumers started")).toBe(false);
    expect(records).toContainEqual(
      expect.objectContaining({
        message: "Application startup failed",
        annotations: expect.objectContaining({ module: "MessagingModule", stage: "moduleStart" }),
      }),
    );
  });

  it("isolates injected clients and dispatches each adapter to its own handlers", async () => {
    interface Order {
      readonly eventName: "order";
      readonly id: number;
    }
    const orders = new FakeAdapter();
    const audit = new FakeAdapter();
    const OrdersAdapter = createToken<MessagingAdapter>("orders-adapter");
    const AuditAdapter = createToken<MessagingAdapter>("audit-adapter");
    const OrdersClient = createToken<MessagingClient<Order>>("orders-client");
    const AuditClient = createToken<MessagingClient>("audit-client");
    const received: string[] = [];
    const orderCodec: MessagingCodec<Order> = {
      encode: (value) => JSON.stringify(value),
      decode: (value) => {
        const decoded: unknown = JsonMessageCodec.decode(value);
        if (
          typeof decoded !== "object" ||
          decoded === null ||
          !("eventName" in decoded) ||
          decoded.eventName !== "order" ||
          !("id" in decoded) ||
          typeof decoded.id !== "number"
        ) {
          throw new TypeError("Invalid order");
        }
        return { eventName: "order", id: decoded.id };
      },
    };
    @On({ eventName: "order" })
    class OrderHandler {
      handle(context: MessagingEventContext) {
        received.push(`order:${context.record.destination}:${context.metadata.source}`);
      }
    }
    @On({ eventName: "audit" })
    class AuditHandler {
      handle() {
        received.push("audit");
      }
    }
    @Module()
    @UseLayer(OrdersAdapter, orders)
    @UseLayer(AuditAdapter, audit)
    @UseMessaging({
      adapter: OrdersAdapter,
      client: OrdersClient,
      handlers: [OrderHandler],
      codec: orderCodec,
    })
    @UseMessaging({
      adapter: AuditAdapter,
      client: AuditClient,
      handlers: [AuditHandler],
      codec: JsonMessageCodec,
    })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root);
          yield* app.get(OrdersClient).publish({
            destination: "orders",
            payload: { eventName: "order", id: 1 },
          });
          yield* app.get(AuditClient).publish({ destination: "audit", payload: { id: 2 } });
          expect(orders.publications).toEqual([
            { destination: "orders", value: '{"eventName":"order","id":1}' },
          ]);
          expect(audit.publications).toEqual([{ destination: "audit", value: '{"id":2}' }]);
          if (!orders.dispatch || !audit.dispatch) {
            throw new Error("Missing consumer");
          }
          yield* orders.dispatch(record('{"eventName":"order","id":1}'));
          yield* audit.dispatch(record('{"eventName":"audit"}'));
          expect(received).toEqual(["order:topic:messaging", "audit"]);
          yield* Effect.flip(audit.dispatch(record('{"eventName":"order","id":2}')));
        }),
      ),
    );
    expect(orders.closed).toBe(true);
    expect(audit.closed).toBe(true);
  });

  it("does not grant access to an adapter owned by an unrelated module", async () => {
    const Adapter = createToken<MessagingAdapter>("private-adapter");
    const Client = createToken<MessagingClient>("client");
    @On("message")
    class Handler {
      handle() {}
    }
    @Module()
    @UseLayer(Adapter, new FakeAdapter())
    class PrivateModule {}
    @Module()
    @UseMessaging({
      adapter: Adapter,
      client: Client,
      handlers: [Handler],
      codec: JsonMessageCodec,
    })
    class Feature {}
    @Module()
    @UseModule(PrivateModule)
    @UseModule(Feature)
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow(
      "cannot access provider",
    );
  });

  it("supports messaging registrations from separate feature modules", async () => {
    const first = new FakeAdapter();
    const second = new FakeAdapter();
    const FirstAdapter = createToken<MessagingAdapter>("first-adapter");
    const SecondAdapter = createToken<MessagingAdapter>("second-adapter");
    const FirstClient = createToken<MessagingClient>("first-client");
    const SecondClient = createToken<MessagingClient>("second-client");
    @On({ eventName: "first" })
    class FirstHandler {
      handle() {}
    }
    @On({ eventName: "second" })
    class SecondHandler {
      handle() {}
    }
    @Module()
    @UseLayer(FirstAdapter, first)
    @UseMessaging({
      adapter: FirstAdapter,
      client: FirstClient,
      handlers: [FirstHandler],
      codec: JsonMessageCodec,
    })
    class FirstFeature {}
    @Module()
    @UseLayer(SecondAdapter, second)
    @UseMessaging({
      adapter: SecondAdapter,
      client: SecondClient,
      handlers: [SecondHandler],
      codec: JsonMessageCodec,
    })
    class SecondFeature {}
    @Module()
    @UseModule(FirstFeature)
    @UseModule(SecondFeature)
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root);
          yield* app.get(FirstClient).publish({ destination: "first", payload: "first" });
          yield* app.get(SecondClient).publish({ destination: "second", payload: "second" });
          expect(first.publications).toEqual([{ destination: "first", value: '"first"' }]);
          expect(second.publications).toEqual([{ destination: "second", value: '"second"' }]);
        }),
      ),
    );
  });

  it("starts and stops HTTP and messaging together before readiness", async () => {
    const adapter = new FakeAdapter();
    const Adapter = createToken<MessagingAdapter>("adapter");
    const Client = createToken<MessagingClient>("client");
    const calls: string[] = [];
    @On("message")
    class MessageHandler {
      handle() {}
    }
    @Get("/health")
    class HttpHandler {
      handle() {
        return HttpServerResponse.text("ok");
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      client: Client,
      handlers: [MessageHandler],
      codec: JsonMessageCodec,
    })
    @UseHttp({ handlers: [HttpHandler] })
    class Root {
      onStartupReady() {
        expect(adapter.dispatch).toBeDefined();
        expect(calls).toEqual(["http:start"]);
      }
    }
    const server = HttpServer.make({
      address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
      serve: () =>
        Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("http:start");
          }),
          () =>
            Effect.sync(() => {
              calls.push("http:stop");
            }),
        ),
    });
    await Effect.runPromise(
      Effect.scoped(
        createModuleApplication(Root).pipe(Effect.provideService(HttpServer.HttpServer, server)),
      ),
    );
    expect(adapter.closed).toBe(true);
    expect(calls).toEqual(["http:start", "http:stop"]);
  });

  it("holds incoming messages until every module is ready", async () => {
    const adapter = new FakeAdapter();
    const Adapter = createToken<MessagingAdapter>("adapter");
    const Client = createToken<MessagingClient>("client");
    const release = Deferred.makeUnsafe<void>();
    let handled = false;
    @On("ready")
    class Handler {
      handle() {
        handled = true;
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      client: Client,
      handlers: [Handler],
      codec: {
        encode: (value) => String(value),
        decode: (value) => new TextDecoder().decode(value ?? undefined),
      },
    })
    class Root {
      onStartupReady() {
        return Deferred.await(release);
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root).pipe(Effect.forkScoped);
          yield* Deferred.await(adapter.started);
          if (!adapter.dispatch) {
            throw new Error("Missing consumer");
          }
          const dispatched = yield* Deferred.make<void, unknown>();
          yield* adapter.dispatch(record("ready")).pipe(
            Effect.tap(() => Deferred.succeed(dispatched, undefined)),
            Effect.forkScoped,
          );
          expect(
            Option.isNone(
              yield* Deferred.await(dispatched).pipe(Effect.timeoutOption("20 millis")),
            ),
          ).toBe(true);
          expect(handled).toBe(false);
          yield* Deferred.succeed(release, undefined);
          yield* Deferred.await(dispatched);
          expect(handled).toBe(true);
          yield* Fiber.join(app);
        }),
      ),
    );
  });

  it("retries handler failures at most three times but does not retry decoding", async () => {
    const adapter = new FakeAdapter();
    const Adapter = createToken<MessagingAdapter>("adapter");
    const Client = createToken<MessagingClient>("client");
    let attempts = 0;
    let decodes = 0;
    const failure = new Error("handler failed");
    const decodeFailure = new Error("decode failed");
    @On("ok")
    class Handler {
      handle() {
        attempts++;
        if (attempts <= 3) {
          throw failure;
        }
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      client: Client,
      handlers: [Handler],
      codec: {
        encode: (value) => String(value),
        decode: (value) => {
          decodes++;
          const text = new TextDecoder().decode(value ?? undefined);
          if (text === "bad") {
            throw decodeFailure;
          }
          return text;
        },
      },
    })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* createModuleApplication(Root);
          if (!adapter.dispatch) {
            throw new Error("Missing consumer");
          }
          yield* adapter.dispatch(record("ok"));
          expect(attempts).toBe(4);
          expect(decodes).toBe(1);
          expect(yield* Effect.flip(adapter.dispatch(record("bad")))).toBe(decodeFailure);
          expect(decodes).toBe(2);
          expect(attempts).toBe(4);
        }),
      ),
    );
  });
});
