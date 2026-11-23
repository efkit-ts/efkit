import type { EventErrorContext } from "@effex/events";
import { createModuleApplication } from "@effex/app";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import {
  EventModule,
  MessageLifecycle,
  Middleware,
  On,
  OnError,
  OnStage,
  UseMiddleware,
} from "@effex/events";
import { Get, UseHttp } from "@effex/http";
import { Retry, UseRetry } from "@effex/retry";
import { Cause, Deferred, Effect, Exit, Fiber, Logger, Option, References, Schema } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { describe, expect, it, vi } from "vitest";
import type {
  MessagingAdapter,
  MessagingClient,
  MessagingCodec,
  MessagingEventContext,
  MessagingRecord,
} from "../src/index.js";
import { JsonMessageCodec, MessagingMiddlewareId, UseMessaging } from "../src/index.js";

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
  it("replaces the built-in envelope validator", async () => {
    const adapter = new FakeAdapter();
    const Adapter = createToken<MessagingAdapter>("replacement-adapter");
    const Client = createToken<MessagingClient>("replacement-client");
    const seen: unknown[] = [];
    @Middleware()
    class CustomEnvelope {
      @OnStage(MessageLifecycle, "validate")
      validate(context: MessagingEventContext) {
        Object.assign(context, { input: 99, message: 99 });
      }
    }
    @On("text")
    class Handler {
      handle(context: MessagingEventContext) {
        seen.push(context.message);
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMiddleware(CustomEnvelope, undefined, {
      id: MessagingMiddlewareId.envelope,
      replace: true,
      scope: "global",
    })
    @UseMessaging({
      adapter: Adapter,
      client: Client,
      handlers: [Handler],
      codec: JsonMessageCodec,
      envelope: Schema.FiniteFromString,
    })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* createModuleApplication(Root);
          yield* adapter.dispatch!(record('{"eventName":"text"}'));
        }),
      ),
    );
    expect(seen).toEqual([99]);
  });

  it("validates after matching and leaves validation failures to the consumer, not the result stage", async () => {
    const adapter = new FakeAdapter();
    const Adapter = createToken<MessagingAdapter>("schema-adapter");
    const Client = createToken<MessagingClient>("schema-client");
    const seen: unknown[] = [];
    const logs: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => logs.push(Logger.formatStructured.log(options))),
    ]);
    @Middleware()
    class ObserveResult {
      @OnStage(MessageLifecycle, "result")
      finish() {
        seen.push("result");
      }
    }
    @On("text")
    @UseMiddleware(ObserveResult)
    class Converted {
      handle(ctx: MessagingEventContext<number>) {
        seen.push(ctx.message);
        expect(ctx.input).toBe(ctx.message);
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      client: Client,
      handlers: [Converted],
      codec: JsonMessageCodec,
      envelope: Schema.Struct({
        eventName: Schema.Literal("text"),
        payload: Schema.FiniteFromString,
      }),
    })
    class Root {}
    expect(EventModule.getMiddleware(Root)).toContainEqual(
      expect.objectContaining({ id: MessagingMiddlewareId.envelope }),
    );
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* createModuleApplication(Root, { config: { logger: { level: "Debug" } } });
          const [, invalid] = yield* Effect.all(
            [
              adapter.dispatch!(record('{"eventName":"text","payload":"42"}')),
              Effect.result(
                adapter.dispatch!(record('{"eventName":"text","payload":"not-a-number"}')),
              ),
            ],
            { concurrency: "unbounded" },
          );
          expect(invalid._tag).toBe("Failure");
        }),
      ).pipe(Effect.provide(logger), Effect.provideService(References.MinimumLogLevel, "Debug")),
    );
    expect(seen).toEqual([{ eventName: "text", payload: 42 }, "result"]);
    expect(
      logs.filter((l) => l.message === "Lifecycle completed" && l.annotations.stage === "result"),
    ).toHaveLength(1);
    expect(
      logs.filter((l) => l.message === "Lifecycle failed" && l.annotations.stage === "validate"),
    ).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain("not-a-number");
  });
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
          const publication = app
            .get(Client)
            .publish({ destination: "orders", payload: { eventName: "ready" } });
          expect(seen).toEqual([]);
          yield* publication;
          if (!adapter.dispatch) {
            throw new Error("Missing consumer");
          }
          yield* adapter.dispatch(record('{"eventName":"ready"}'));
          expect(seen).toEqual(["live", "live"]);
          expect(adapter.publications).toEqual([
            { destination: "orders", value: '{"eventName":"ready"}' },
          ]);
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
    @On("order")
    class OrderHandler {
      handle(context: MessagingEventContext) {
        received.push(`order:${context.record.destination}:${context.metadata.source}`);
      }
    }
    @On("audit")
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
    @On("first")
    class FirstHandler {
      handle() {}
    }
    @On("second")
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
        encode: (value) => JSON.stringify(value),
        decode: (value) =>
          JSON.parse(new TextDecoder().decode(value ?? undefined)) as { eventName: string },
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
          yield* adapter.dispatch(record('{"eventName":"ready"}')).pipe(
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

  it("retries selected handler work only when a named policy is explicitly registered", async () => {
    const adapter = new FakeAdapter();
    const Adapter = createToken<MessagingAdapter>("explicit-retry/adapter");
    const Client = createToken<MessagingClient>("explicit-retry/client");
    const Policy = Symbol("transient-work");
    const failure = new Error("transient");
    let attempts = 0;
    let validations = 0;
    let results = 0;
    let reports = 0;
    let acknowledgements = 0;
    let alwaysFail = false;
    @Middleware()
    class Observe {
      @OnStage(MessageLifecycle, "validate")
      validate() {
        validations++;
      }
      @OnStage(MessageLifecycle, "result")
      result() {
        results++;
      }
    }
    @On("work")
    @UseMiddleware(Observe)
    class Handler {
      @Retry(Policy)
      handle() {
        return Effect.suspend(() => {
          attempts++;
          return alwaysFail || attempts < 3 ? Effect.fail(failure) : Effect.succeed("done");
        });
      }
    }
    class Report {
      handle() {
        reports++;
        return "not an acknowledgement";
      }
    }
    const decode = vi.fn((value: Uint8Array | null) => JsonMessageCodec.decode(value));
    @Module()
    @UseLayer(Adapter, adapter)
    @UseRetry({
      name: Policy,
      useFactory: () => ({ attempts: 3, failPolicy: (error) => error === failure }),
    })
    @UseMessaging({
      adapter: Adapter,
      client: Client,
      handlers: [Handler],
      defaultErrorHandler: Report,
      codec: { encode: (value) => JsonMessageCodec.encode(value), decode },
    })
    class Owner {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* createModuleApplication(Owner);
          if (!adapter.dispatch) {
            throw new Error("Missing consumer");
          }
          const deliver = () =>
            adapter.dispatch!(record('{"eventName":"work"}')).pipe(
              Effect.tap(() =>
                Effect.sync(() => {
                  acknowledgements++;
                }),
              ),
            );
          yield* deliver();
          expect([attempts, validations, results, reports, acknowledgements]).toEqual([
            3, 1, 1, 0, 1,
          ]);
          alwaysFail = true;
          attempts = 0;
          expect(yield* Effect.flip(deliver())).toBe(failure);
          expect([attempts, validations, results, reports, acknowledgements]).toEqual([
            3, 2, 1, 1, 1,
          ]);
          expect(decode).toHaveBeenCalledTimes(2);
        }),
      ),
    );
  });

  it("reports escaped decode and dispatch errors once, never on success or pure interrupt", async () => {
    const adapter = new FakeAdapter();
    const Adapter = createToken<MessagingAdapter>("adapter");
    const Client = createToken<MessagingClient>("client");
    let attempts = 0;
    let decodes = 0;
    const reports: EventErrorContext[] = [];
    const failure = new Error("handler failed");
    class DecodeFailure extends Error {}
    const decodeFailure = new DecodeFailure("decode failed");
    const secondary = new Error("report failed");
    @OnError(DecodeFailure)
    class ReportDecode {
      handle(context: EventErrorContext) {
        reports.push(context);
        throw secondary;
      }
    }
    @OnError(Error)
    class ReportDispatch {
      handle(context: EventErrorContext) {
        reports.push(context);
        return "not an acknowledgement";
      }
    }
    @On("{value}")
    class Handler {
      handle(context: MessagingEventContext<{ eventName: string }>) {
        attempts++;
        if (context.input.eventName === "stop") {
          return Effect.interrupt;
        }
        if (context.input.eventName === "fail") {
          throw failure;
        }
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      client: Client,
      // First registered match wins: the specific decode class precedes the
      // broad Error handler.
      handlers: [Handler, ReportDecode, ReportDispatch],
      codec: {
        encode: (value) => String(value),
        decode: (value) => {
          decodes++;
          const text = new TextDecoder().decode(value ?? undefined);
          const decoded: unknown = JSON.parse(text);
          if (typeof decoded !== "object" || decoded === null) {
            throw decodeFailure;
          }
          const name = (decoded as { eventName?: unknown }).eventName;
          if (name !== "ok" && name !== "fail" && name !== "stop") {
            throw decodeFailure;
          }
          return decoded;
        },
      },
    })
    class Consumer {}
    @Module()
    @UseModule(Consumer)
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* createModuleApplication(Root);
          if (!adapter.dispatch) {
            throw new Error("Missing consumer");
          }
          yield* adapter.dispatch(record('{"eventName":"ok"}'));
          expect(attempts).toBe(1);
          expect(decodes).toBe(1);
          expect(reports).toEqual([]);
          const invalid = yield* Effect.exit(adapter.dispatch(record('{"eventName":"bad"}')));
          if (!Exit.isFailure(invalid)) {
            throw new Error("Expected failed delivery");
          }
          expect(
            invalid.cause.reasons.filter(Cause.isFailReason).map((reason) => reason.error),
          ).toEqual([decodeFailure, secondary]);
          expect(decodes).toBe(2);
          expect(attempts).toBe(1);
          expect(yield* Effect.flip(adapter.dispatch(record('{"eventName":"fail"}')))).toBe(
            failure,
          );
          expect(attempts).toBe(2);
          expect(decodes).toBe(3);
          const interrupted = yield* Effect.exit(adapter.dispatch(record('{"eventName":"stop"}')));
          expect(Exit.isFailure(interrupted) && Cause.hasInterruptsOnly(interrupted.cause)).toBe(
            true,
          );
          expect(
            reports.map((report) => [
              report.input,
              report.step,
              report.metadata.module,
              report.metadata.source,
            ]),
          ).toEqual([
            [decodeFailure, "message.decode", Consumer, "messaging"],
            [failure, "message.dispatch", Consumer, "messaging"],
          ]);
        }),
      ),
    );
  });
});
