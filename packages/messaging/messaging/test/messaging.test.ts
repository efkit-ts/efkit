import type { MessagingCodec } from "@efkit/client";
import type { EventErrorContext } from "@efkit/events";
import { createApplication } from "@efkit/app";
import { JsonMessageCodec, messagingClient } from "@efkit/client";
import {
  ApplicationConfig,
  Module,
  serviceKey,
  UseLayer,
  UseModule,
  createToken,
} from "@efkit/core";
import { CloudEventCodec } from "@efkit/events";
import {
  EventModule,
  MessageLifecycle,
  Middleware,
  On,
  OnError,
  OnStage,
  UseMiddleware,
} from "@efkit/events";
import { Get, UseHttp } from "@efkit/http";
import { Retry, UseRetry } from "@efkit/retry";
import { Cause, Deferred, Effect, Exit, Fiber, Logger, Option, References, Schema } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { describe, expect, it, vi } from "vitest";
import type { MessagingAdapter, MessagingEventContext, MessagingRecord } from "../src/index.js";
import { MessagingModule, UseMessaging } from "../src/index.js";
import { eventRecord } from "./cloud-event.js";
import { runApplication } from "./run-application.js";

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

describe("messaging modules", () => {
  it.each(["startup", "body", "shutdown"] as const)(
    "propagates %s failures from the running application",
    async (stage) => {
      const failure = new Error(`${stage} failed`);
      const done = Deferred.makeUnsafe<void>();
      const adapter = new FakeAdapter();
      const Adapter = createToken<MessagingAdapter>("failure-adapter");
      @On("message")
      class Handler {
        handle() {}
      }
      @Module()
      @UseLayer(Adapter, adapter)
      @UseMessaging({ adapter: Adapter, handlers: [Handler], codec: JsonMessageCodec })
      class Root {
        onStartupInit() {
          if (stage === "startup") {
            throw failure;
          }
        }
        onApplicationExecute() {
          if (stage === "body") {
            throw failure;
          }
          return Deferred.succeed(done, undefined);
        }
        onShutdownStop() {
          if (stage === "shutdown") {
            throw failure;
          }
        }
      }
      await expect(Effect.runPromise(runApplication(createApplication(Root), done))).rejects.toBe(
        failure,
      );
    },
  );

  it("resolves MessagingModule options from a generator that reads a provider", async () => {
    const adapter = new FakeAdapter();
    const done = Deferred.makeUnsafe<void>();
    const Adapter = createToken<MessagingAdapter>("lazy-options-adapter");
    const Codec = createToken<MessagingCodec>("lazy-options-codec");
    const seen: unknown[] = [];
    let resolutions = 0;
    @On("lazy")
    class Handler {
      handle(context: MessagingEventContext) {
        seen.push(context.message);
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseLayer(Codec, JsonMessageCodec)
    @UseModule(EventModule.configure({ handlers: [Handler], lifecycle: MessageLifecycle }), {
      shared: true,
    })
    @UseModule(
      MessagingModule.configure(function* () {
        resolutions++;
        return { adapter: Adapter, handlers: [Handler], codec: yield* serviceKey(Codec) };
      }),
    )
    class Root {
      onApplicationExecute() {
        return Effect.gen(function* () {
          yield* adapter.dispatch!(eventRecord("lazy"));
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(runApplication(createApplication(Root), done));
    // The handler receives the CloudEvents `data`, not the envelope around it.
    expect(seen).toEqual([{}]);
    expect(resolutions).toBe(1);
  });

  it("runs module middleware on the message lifecycle next to the handlers it serves", async () => {
    const adapter = new FakeAdapter();
    const done = Deferred.makeUnsafe<void>();
    const Adapter = createToken<MessagingAdapter>("middleware-adapter");
    const seen: string[] = [];
    @Middleware()
    class Stamp {
      @OnStage(MessageLifecycle, "validate")
      validate() {
        seen.push("middleware");
      }
    }
    @On("stamped")
    class Handler {
      handle() {
        seen.push("handler");
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      handlers: [Handler],
      codec: JsonMessageCodec,
      middleware: [Stamp],
    })
    class Root {
      onApplicationExecute() {
        return Effect.gen(function* () {
          yield* adapter.dispatch!(eventRecord("stamped"));
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(runApplication(createApplication(Root), done));
    expect(seen).toEqual(["middleware", "handler"]);
  });

  it("validates after matching and leaves validation failures to the consumer, not the result stage", async () => {
    const adapter = new FakeAdapter();
    const done = Deferred.makeUnsafe<void>();
    const Adapter = createToken<MessagingAdapter>("schema-adapter");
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
    // A payload model validates the CloudEvents `data` at the `validate` stage.
    const Amount = Schema.Struct({ amount: Schema.FiniteFromString });
    @Middleware()
    class ParseAmount {
      @OnStage(MessageLifecycle, "validate")
      validate(context: MessagingEventContext) {
        return Effect.map(Schema.decodeUnknownEffect(Amount)(context.input), (parsed) => {
          Object.assign(context, { input: parsed, message: parsed });
        });
      }
    }
    @On("text")
    @UseMiddleware(ParseAmount)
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
      handlers: [Converted],
      codec: JsonMessageCodec,
    })
    class Root {
      onApplicationExecute() {
        return Effect.gen(function* () {
          const [, invalid] = yield* Effect.all(
            [
              adapter.dispatch!(eventRecord("text", { amount: "42" })),
              Effect.result(adapter.dispatch!(eventRecord("text", { amount: "not-a-number" }))),
            ],
            { concurrency: "unbounded" },
          );
          expect(invalid._tag).toBe("Failure");
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(
      runApplication(createApplication(Root, { app: { logger: { level: "Debug" } } }), done).pipe(
        Effect.provide(logger),
        Effect.provideService(References.MinimumLogLevel, "Debug"),
      ),
    );
    expect(seen).toEqual([{ amount: 42 }, "result"]);
    expect(
      logs.filter((l) => l.message === "Lifecycle completed" && l.annotations.stage === "result"),
    ).toHaveLength(1);
    expect(
      logs.filter((l) => l.message === "Lifecycle failed" && l.annotations.stage === "validate"),
    ).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain("not-a-number");
  });
  it("encodes with the bound codec and forwards the raw record to the transport", async () => {
    const adapter = new FakeAdapter();
    const seen: string[] = [];
    class Codec implements MessagingCodec {
      label = "initial";

      encode(value: unknown) {
        seen.push(this.label);
        return JsonMessageCodec.encode(value);
      }

      decode(value: MessagingRecord["value"]) {
        return JsonMessageCodec.decode(value);
      }
    }
    const codec = new Codec();
    const client = messagingClient((message) => adapter.publish(message), codec);
    codec.label = "live";
    codec.encode = () => {
      throw new Error("Codec method was resolved again");
    };
    // A publisher names only the event; the envelope adds the application prefix.
    await Effect.runPromise(
      client.publish({ destination: "orders", type: "ready", data: { id: 7 }, key: "k" }),
    );
    expect(seen).toEqual(["live"]);
    const [publication] = adapter.publications as [
      { destination: string; value: string; key: string },
    ];
    expect(publication.destination).toBe("orders");
    expect(publication.key).toBe("k");
    expect(CloudEventCodec.decode(publication.value)).toMatchObject({
      specversion: "1.0",
      type: "com.efkit.messaging.ready",
      datacontenttype: "application/json",
      data: { id: 7 },
    });
    const invalid = await Effect.runPromise(
      Effect.flip(client.publish({ destination: " ", type: "ready", data: {} })),
    );
    expect(invalid).toBeInstanceOf(TypeError);
  });

  it("types events with the application's prefix and rejects another application's", async () => {
    const adapter = new FakeAdapter();
    const done = Deferred.makeUnsafe<void>();
    const Adapter = createToken<MessagingAdapter>("prefix-adapter");
    const seen: string[] = [];
    const reports: EventErrorContext[] = [];
    @On("created")
    class Handler {
      handle(context: MessagingEventContext) {
        seen.push(context.event.subject);
      }
    }
    @OnError(TypeError)
    class Report {
      handle(context: EventErrorContext) {
        reports.push(context);
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      handlers: [Handler],
      errorHandlers: [Report],
      codec: JsonMessageCodec,
    })
    class Root {
      onApplicationExecute() {
        return Effect.gen(function* () {
          // `app.name` is `acme`, so the prefix is `com.acme`.
          yield* adapter.dispatch!(
            eventRecord("created", {}, { type: "com.acme.messaging.created" }),
          );
          // Another application's prefix is not ours.
          const foreign = yield* Effect.exit(
            adapter.dispatch!(eventRecord("created", {}, { type: "com.efkit.messaging.created" })),
          );
          expect(Exit.isFailure(foreign)).toBe(true);
          // The namespace is not checked: an event of another namespace is routed by its event.
          yield* adapter.dispatch!(eventRecord("created", {}, { type: "com.acme.ws.created" }));
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(
      runApplication(createApplication(Root, { app: { name: "acme" } }), done),
    );
    expect(seen).toEqual(["created", "created"]);
    expect(reports.map(({ step }) => step)).toEqual(["message.decode"]);
  });

  it("publishes under the application's prefix", async () => {
    const adapter = new FakeAdapter();
    const client = messagingClient((message) => adapter.publish(message), JsonMessageCodec);
    const publish = (app: { name?: string } | undefined) =>
      client
        .publish({ destination: "orders", type: "ready", data: {} })
        .pipe(Effect.provideService(ApplicationConfig, app === undefined ? {} : { app }));
    await Effect.runPromise(publish({ name: "Acme Orders" }));
    await Effect.runPromise(publish(undefined));
    const types = (adapter.publications as { value: string }[]).map(
      ({ value }) => CloudEventCodec.decode(value).type,
    );
    // A name is normalized to a type segment; an application that names itself nothing is `efkit`.
    expect(types).toEqual(["com.acme_orders.messaging.ready", "com.efkit.messaging.ready"]);
  });

  it("reports consumers only after acquisition succeeds", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    const adapter = new FakeAdapter();
    const done = Deferred.makeUnsafe<void>();
    const Adapter = createToken<MessagingAdapter>("adapter");
    @On("message")
    class Handler {
      handle() {}
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      handlers: [Handler],
      codec: JsonMessageCodec,
    })
    class Ready {
      onApplicationExecute() {
        return Deferred.succeed(done, undefined);
      }
    }
    await Effect.runPromise(
      runApplication(createApplication(Ready), done).pipe(Effect.provide(logger)),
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
      consume: () => Effect.fail(failure),
    };
    @Module()
    @UseLayer(Adapter, broken)
    @UseMessaging({
      adapter: Adapter,
      handlers: [Handler],
      codec: JsonMessageCodec,
    })
    class Broken {}
    await expect(
      Effect.runPromise(createApplication(Broken).pipe(Effect.provide(logger))),
    ).rejects.toThrow();
    expect(records.some(({ message }) => message === "Messaging consumers started")).toBe(false);
    expect(records).toContainEqual(
      expect.objectContaining({
        message: "Application startup failed",
        annotations: expect.objectContaining({ module: "MessagingModule", stage: "moduleStart" }),
      }),
    );
  });

  it("dispatches each adapter to its own handlers", async () => {
    const done = Deferred.makeUnsafe<void>();
    const orders = new FakeAdapter();
    const audit = new FakeAdapter();
    const OrdersAdapter = createToken<MessagingAdapter>("orders-adapter");
    const AuditAdapter = createToken<MessagingAdapter>("audit-adapter");
    const received: string[] = [];
    // A codec may validate the envelope it decodes and reject it with its own error.
    const orderCodec: MessagingCodec = {
      encode: (value) => JSON.stringify(value),
      decode: (value) => {
        const decoded: unknown = JsonMessageCodec.decode(value);
        if (
          typeof decoded !== "object" ||
          decoded === null ||
          !("type" in decoded) ||
          decoded.type !== "com.efkit.messaging.order"
        ) {
          throw new TypeError("Invalid order");
        }
        return decoded;
      },
    };
    @On("order")
    class OrderHandler {
      handle(context: MessagingEventContext) {
        received.push(`order:${context.record.destination}:${context.event.source}`);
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
      handlers: [OrderHandler],
      codec: orderCodec,
    })
    @UseMessaging({
      adapter: AuditAdapter,
      handlers: [AuditHandler],
      codec: JsonMessageCodec,
    })
    class Root {
      onApplicationExecute() {
        return Effect.gen(function* () {
          if (!orders.dispatch || !audit.dispatch) {
            throw new Error("Missing consumer");
          }
          yield* orders.dispatch(eventRecord("order", { id: 1 }));
          yield* audit.dispatch(eventRecord("audit"));
          // `metadata.source` is the CloudEvents `source`, carried from the envelope.
          expect(received).toEqual(["order:topic:com.efkit.orders", "audit"]);
          yield* Effect.flip(audit.dispatch(eventRecord("order", { id: 2 })));
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(runApplication(createApplication(Root), done));
    expect(orders.closed).toBe(true);
    expect(audit.closed).toBe(true);
  });

  it("does not grant access to an adapter owned by an unrelated module", async () => {
    const Adapter = createToken<MessagingAdapter>("private-adapter");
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
      handlers: [Handler],
      codec: JsonMessageCodec,
    })
    class Feature {}
    @Module()
    @UseModule(PrivateModule)
    @UseModule(Feature)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "cannot access provider",
    );
  });

  it("supports messaging registrations from separate feature modules", async () => {
    const first = new FakeAdapter();
    const second = new FakeAdapter();
    const done = Deferred.makeUnsafe<void>();
    const FirstAdapter = createToken<MessagingAdapter>("first-adapter");
    const SecondAdapter = createToken<MessagingAdapter>("second-adapter");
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
      handlers: [FirstHandler],
      codec: JsonMessageCodec,
    })
    class FirstFeature {}
    @Module()
    @UseLayer(SecondAdapter, second)
    @UseMessaging({
      adapter: SecondAdapter,
      handlers: [SecondHandler],
      codec: JsonMessageCodec,
    })
    class SecondFeature {}
    @Module()
    @UseModule(FirstFeature)
    @UseModule(SecondFeature)
    class Root {
      onApplicationExecute() {
        return Effect.gen(function* () {
          yield* Deferred.await(first.started);
          yield* Deferred.await(second.started);
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(runApplication(createApplication(Root), done));
    expect(first.closed).toBe(true);
    expect(second.closed).toBe(true);
  });

  it("starts and stops HTTP and messaging together before readiness", async () => {
    const adapter = new FakeAdapter();
    const done = Deferred.makeUnsafe<void>();
    const Adapter = createToken<MessagingAdapter>("adapter");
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
      handlers: [MessageHandler],
      codec: JsonMessageCodec,
    })
    @UseHttp({ handlers: [HttpHandler] })
    class Root {
      onStartupReady() {
        expect(adapter.dispatch).toBeDefined();
        expect(calls).toEqual(["http:start"]);
      }
      onApplicationExecute() {
        return Deferred.succeed(done, undefined);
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
      runApplication(
        createApplication(Root).pipe(Effect.provideService(HttpServer.HttpServer, server)),
        done,
      ),
    );
    expect(adapter.closed).toBe(true);
    expect(calls).toEqual(["http:start", "http:stop"]);
  });

  it("holds incoming messages until every module is ready", async () => {
    const adapter = new FakeAdapter();
    const Adapter = createToken<MessagingAdapter>("adapter");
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
          const app = yield* createApplication(Root).pipe(Effect.forkScoped);
          const startup = yield* Effect.raceFirst(
            Deferred.await(adapter.started),
            Fiber.await(app),
          );
          if (startup !== undefined) {
            if (Exit.isFailure(startup)) {
              return yield* Effect.failCause(startup.cause);
            }
            return yield* Effect.die(new Error("Application completed before consumer startup"));
          }
          if (!adapter.dispatch) {
            throw new Error("Missing consumer");
          }
          const dispatched = yield* Effect.forkScoped(adapter.dispatch(eventRecord("ready")));
          expect(
            Option.isNone(yield* Fiber.await(dispatched).pipe(Effect.timeoutOption("20 millis"))),
          ).toBe(true);
          expect(handled).toBe(false);
          yield* Deferred.succeed(release, undefined);
          yield* Fiber.join(dispatched);
          expect(handled).toBe(true);
          yield* Fiber.interrupt(app);
          const exit = yield* Fiber.await(app);
          if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
            return yield* Effect.failCause(exit.cause);
          }
        }),
      ),
    );
  });

  it("retries selected handler work only when a named policy is explicitly registered", async () => {
    const adapter = new FakeAdapter();
    const done = Deferred.makeUnsafe<void>();
    const Adapter = createToken<MessagingAdapter>("explicit-retry/adapter");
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
    @UseRetry({ name: Policy }, { attempts: 3, failPolicy: (error) => error === failure })
    @UseMessaging({
      adapter: Adapter,
      handlers: [Handler],
      errorHandlers: [Report],
      codec: { encode: (value) => JsonMessageCodec.encode(value), decode },
    })
    class Owner {
      onApplicationExecute() {
        return Effect.gen(function* () {
          if (!adapter.dispatch) {
            throw new Error("Missing consumer");
          }
          const deliver = () =>
            adapter.dispatch!(eventRecord("work")).pipe(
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
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(runApplication(createApplication(Owner), done));
  });

  it("reports escaped decode and dispatch errors once, never on success or pure interrupt", async () => {
    const adapter = new FakeAdapter();
    const done = Deferred.makeUnsafe<void>();
    const Adapter = createToken<MessagingAdapter>("adapter");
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
      handle(context: MessagingEventContext<{ action: string }>) {
        attempts++;
        if (context.input.action === "stop") {
          return Effect.interrupt;
        }
        if (context.input.action === "fail") {
          throw failure;
        }
      }
    }
    @Module()
    @UseLayer(Adapter, adapter)
    @UseMessaging({
      adapter: Adapter,
      // First registered match wins: the specific decode class precedes the
      // broad Error handler.
      handlers: [Handler],
      errorHandlers: [ReportDecode, ReportDispatch],
      codec: {
        encode: (value) => String(value),
        decode: (value) => {
          decodes++;
          const text = new TextDecoder().decode(value ?? undefined);
          const decoded: unknown = JSON.parse(text);
          if (typeof decoded !== "object" || decoded === null) {
            throw decodeFailure;
          }
          const name = String((decoded as { type?: unknown }).type)
            .split(".")
            .pop();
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
    class Root {
      onApplicationExecute() {
        return Effect.gen(function* () {
          if (!adapter.dispatch) {
            throw new Error("Missing consumer");
          }
          yield* adapter.dispatch(eventRecord("ok", { action: "ok" }));
          expect(attempts).toBe(1);
          expect(decodes).toBe(1);
          expect(reports).toEqual([]);
          const invalid = yield* Effect.exit(
            adapter.dispatch(eventRecord("bad", { action: "bad" })),
          );
          if (!Exit.isFailure(invalid)) {
            throw new Error("Expected failed delivery");
          }
          expect(
            invalid.cause.reasons.filter(Cause.isFailReason).map((reason) => reason.error),
          ).toEqual([decodeFailure, secondary]);
          expect(decodes).toBe(2);
          expect(attempts).toBe(1);
          expect(
            yield* Effect.flip(adapter.dispatch(eventRecord("fail", { action: "fail" }))),
          ).toBe(failure);
          expect(attempts).toBe(2);
          expect(decodes).toBe(3);
          const interrupted = yield* Effect.exit(
            adapter.dispatch(eventRecord("stop", { action: "stop" })),
          );
          expect(Exit.isFailure(interrupted) && Cause.hasInterruptsOnly(interrupted.cause)).toBe(
            true,
          );
          expect(
            reports.map((report) => [
              report.input,
              report.step,
              report.module,
              report.event.source,
            ]),
          ).toEqual([
            [decodeFailure, "message.decode", Consumer, "Consumer"],
            [failure, "message.dispatch", Consumer, "com.efkit.orders"],
          ]);
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(runApplication(createApplication(Root), done));
  });
});
