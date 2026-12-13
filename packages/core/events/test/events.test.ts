import type { InjectionToken, ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, UseLayer, createToken, serviceKey } from "@efkit/core";
import { UseModule } from "@efkit/core";
import { methodDependency } from "@efkit/core/extension";
import { Cause, Clock, Context, Deferred, Effect, Exit, Fiber, Logger, Tracer } from "effect";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import type {
  EventContext,
  EventErrorContext,
  EventHandler,
  EventLifecycle,
  EventModuleOptions,
} from "../src/index.js";
import { Middleware } from "../src/index.js";
import {
  EventBus,
  EventModule,
  eventName,
  On,
  OnError,
  OnStage,
  UseEvents,
  UseMiddleware,
} from "../src/index.js";

describe("event execution", () => {
  it("UseEvents takes plain options or a generator and registers both lazily", async () => {
    const Names = createToken<readonly string[]>("event-names");
    @On("plain")
    class Plain {
      handle() {
        return "plain";
      }
    }
    @On("injected")
    class Injected {
      handle() {
        return "injected";
      }
    }
    @Module()
    @UseEvents({ handlers: [Plain] })
    class PlainFeature {
      onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        expect(bus.ownerOf(Plain)).toBe(PlainFeature);
        expect(bus.ownerOf(Injected)).toBe(InjectedFeature);
      }
    }
    @Module()
    @UseLayer({
      token: Names,
      *use() {
        return ["injected"];
      },
    })
    @UseEvents(function* () {
      const names: readonly string[] = yield* serviceKey(Names);
      return { handlers: names.includes("injected") ? [Injected] : [] };
    })
    class InjectedFeature {}
    @Module()
    @UseModule(PlainFeature)
    @UseModule(InjectedFeature)
    class Root {}
    await Effect.runPromise(createApplication(Root));
  });

  it("keeps same-shaped patterns apart by namespace and rejects them within one", async () => {
    const calls: string[] = [];
    @On("GET:*")
    class Get {
      handle() {
        calls.push("get");
      }
    }
    @On("POST:*")
    class Post {
      handle() {
        calls.push("post");
      }
    }
    @Module()
    @UseEvents({ handlers: [Get, Post] })
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        yield* bus.dispatchEffect("GET:/anything");
        yield* bus.dispatchEffect("POST:/anything");
        expect(calls).toEqual(["get", "post"]);
      }
    }
    await Effect.runPromise(createApplication(Root));
    @On("GET:{id}")
    class First {
      handle() {}
    }
    @On("GET:{key}")
    class Second {
      handle() {}
    }
    @Module()
    @UseEvents({ handlers: [First, Second] })
    class Ambiguous {}
    await expect(Effect.runPromise(createApplication(Ambiguous))).rejects.toThrow(
      "Ambiguous event patterns",
    );
  });

  it("reports the module that registered a handler, and none for an unregistered one", async () => {
    @On("owned")
    class Owned {
      handle() {}
    }
    class Unregistered {
      handle() {}
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Owned] }))
    class Feature {
      onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        expect(bus.ownerOf(Owned)).toBe(Feature);
        expect(bus.ownerOf(Unregistered)).toBeUndefined();
      }
    }
    @Module()
    @UseModule(Feature)
    class Root {}
    await Effect.runPromise(createApplication(Root));
  });

  it("builds each registered handler in its owner's scope and never in another importer's", async () => {
    const OrderRepo = createToken<string>("event-order-repo");
    @On("order.create")
    class CreateOrder {
      handle() {
        return readRepo(this);
      }
    }
    const readRepo = methodDependency(
      Object.getOwnPropertyDescriptor(CreateOrder.prototype, "handle")!.value,
      OrderRepo,
    );
    @Module()
    @UseLayer(OrderRepo, "orders")
    @UseModule(EventModule.configure({ handlers: [CreateOrder] }))
    class Orders {
      async onApplicationExecute(module: ModuleContext) {
        await expect(module.get(EventBus).dispatch("order.create")).resolves.toBe("orders");
      }
    }
    @Module()
    @UseModule(Orders)
    class Root {}
    await Effect.runPromise(createApplication(Root));

    @On("customer.create")
    class CreateCustomer {
      handle() {}
    }
    methodDependency(
      Object.getOwnPropertyDescriptor(CreateCustomer.prototype, "handle")!.value,
      OrderRepo,
    );
    @Module()
    @UseModule(EventModule.configure({ handlers: [CreateCustomer] }))
    class Customers {}
    @Module()
    @UseModule(Orders)
    @UseModule(Customers)
    class Shared {}
    await expect(Effect.runPromise(createApplication(Shared))).rejects.toThrow(
      "Customers cannot access provider",
    );
  });

  it("reads typed class, symbol and Effect-key values inside event configuration", async () => {
    class Prefix {
      readonly value = "event";
    }
    const Name = createToken<string>("event-config-name");
    const Count = Context.Service<never, number>("event-config-count");
    let evaluations = 0;
    @On("configured")
    class Handler {
      handle() {
        return "handled";
      }
    }
    @Module()
    @UseLayer(Prefix)
    @UseLayer(Name, "name")
    @UseLayer(Count, 3)
    @UseModule(
      EventModule.configure(function* () {
        const prefix: Prefix = yield* serviceKey(Prefix);
        const name: string = yield* serviceKey(Name);
        const count: number = yield* serviceKey(Count);
        expectTypeOf(prefix).toEqualTypeOf<Prefix>();
        expectTypeOf(name).toEqualTypeOf<string>();
        expectTypeOf(count).toEqualTypeOf<number>();
        expect([prefix.value, name, count]).toEqual(["event", "name", 3]);
        evaluations++;
        return { handlers: [Handler] };
      }),
    )
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        expect(await module.get(EventBus).dispatch("configured")).toBe("handled");
        expect(evaluations).toBe(1);
      }
    }
    // @ts-expect-error A plain function is a value here, not an options generator.
    EventModule.configure((_name: string) => ({ handlers: [] }));
    await Effect.runPromise(createApplication(Root));
  });

  it("reports escaped failures to the selected event's handler without changing its outcome", async () => {
    class OrderFailure extends Error {}
    const failure = new OrderFailure("failed work");
    const reportFailure = new Error("failed report");
    const reports: EventErrorContext[] = [];
    let mode: "controlled" | "fail" | "interrupt" = "controlled";
    let breakReporter = false;
    @On("order")
    class Order {
      handle() {
        if (mode === "fail") {
          return Effect.fail(failure);
        }
        if (mode === "interrupt") {
          return Effect.interrupt;
        }
        return { status: 403 };
      }
    }
    @On("another-event")
    class Other {
      handle() {
        throw "another failure";
      }
    }
    @OnError(OrderFailure)
    class Report {
      async handle(context: EventErrorContext) {
        expect(context.input).toBe(failure);
        expect(Cause.squash(context.cause)).toBe(failure);
        reports.push(context);
        if (breakReporter) {
          throw reportFailure;
        }
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Order, Other], errorHandlers: [Report] }))
    class Orders {
      *onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        yield* Effect.promise(async () => {
          await expect(bus.dispatch("order")).resolves.toEqual({ status: 403 });
          await expect(bus.dispatch("another-event")).rejects.toBe("another failure");
          await expect(bus.dispatch("unmatched")).rejects.toThrow("No handler registered");
        });
        mode = "interrupt";
        const interrupted = yield* Effect.exit(bus.dispatchEffect("order"));
        expect(Exit.isFailure(interrupted) && Cause.hasInterruptsOnly(interrupted.cause)).toBe(
          true,
        );
        expect(reports).toEqual([]);
        mode = "fail";
        yield* Effect.promise(async () => {
          await expect(bus.dispatch("order", { correlationId: "test-order" })).rejects.toBe(
            failure,
          );
        });
        expect(reports).toHaveLength(1);
        expect(reports[0]?.event.correlationid).toBe("test-order");
        breakReporter = true;
        const failed = yield* Effect.exit(bus.dispatchEffect("order"));
        expect(
          Exit.isFailure(failed) &&
            failed.cause.reasons.filter(Cause.isFailReason).map((r) => r.error),
        ).toEqual([failure, reportFailure]);
        expect(reports).toHaveLength(2);
      }
    }
    await Effect.runPromise(createApplication(Orders));
  });

  it("routes error reports through the error: namespace and per-module owners", async () => {
    const seen: string[] = [];
    class Specific extends Error {}
    @On("order")
    class Order {
      handle() {
        throw new Specific();
      }
    }
    @OnError(Error)
    class ErrorOnly {
      handle() {
        seen.push("error");
      }
    }
    @OnError(Specific)
    class SpecificOnly {
      handle() {
        seen.push("specific");
      }
    }
    class Default {
      handle() {
        seen.push("default");
      }
    }
    @OnError(Error)
    class Sibling {
      handle() {
        seen.push("sibling");
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        // First match wins, left to right: SpecificOnly precedes the catch-alls.
        handlers: [Order],
        errorHandlers: [SpecificOnly, ErrorOnly, Default],
      }),
    )
    class Owner {}
    @Module()
    @UseModule(Owner)
    @UseModule(EventModule.configure({ errorHandlers: [Sibling] }))
    class Other {
      *onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        yield* Effect.promise(async () => {
          await expect(bus.dispatch("order")).rejects.toBeInstanceOf(Specific);
        });
        const options = { module: Owner, source: "test", step: "decode" };
        yield* bus.dispatchError(Cause.fail(new Error("other")), options);
        yield* bus.dispatchError(Cause.fail("text failure"), options);
        yield* bus.dispatchError(Cause.fail("text failure"), { ...options, module: Other });
        // Class-based routing: `OnError(Specific)` beats `OnError(Error)`;
        // non-Error failures match no class handler and fall to the module's
        // default (nothing on the sibling, which has none).
        expect(seen).toEqual(["specific", "error", "default"]);
        yield* Effect.promise(async () => {
          await expect(bus.dispatch("Specific")).rejects.toThrow("No handler registered");
        });
      }
    }
    await Effect.runPromise(createApplication(Other));
  });

  it("falls back to the root module's error handlers when the failing module has no match", async () => {
    const seen: string[] = [];
    const failures = { type: new TypeError("type"), range: new RangeError("range") };
    @On("a.type")
    class AType {
      handle(): never {
        throw failures.type;
      }
    }
    @On("a.range")
    class ARange {
      handle(): never {
        throw failures.range;
      }
    }
    @On("b.fail")
    class BFail {
      handle(): never {
        throw new Error("b");
      }
    }
    @On("root.fail")
    class RootFail {
      handle(): never {
        throw new Error("root");
      }
    }
    @OnError(TypeError)
    class Local {
      handle(context: EventErrorContext) {
        seen.push(`local:${context.module?.name}`);
      }
    }
    class AppHandler {
      handle(context: EventErrorContext) {
        seen.push(`app:${context.module?.name}:${String(context.input)}`);
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [AType, ARange], errorHandlers: [Local] }))
    class A {}
    @Module()
    @UseModule(EventModule.configure({ handlers: [BFail] }))
    class B {}
    @Module()
    @UseModule(A)
    @UseModule(B)
    @UseModule(EventModule.configure({ handlers: [RootFail], errorHandlers: [AppHandler] }))
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        await expect(bus.dispatch("a.type")).rejects.toBe(failures.type);
        await expect(bus.dispatch("a.range")).rejects.toBe(failures.range);
        const b = await bus.dispatch("b.fail").catch((error: unknown) => error);
        const root = await bus.dispatch("root.fail").catch((error: unknown) => error);
        expect(b).toBeInstanceOf(Error);
        expect(root).toBeInstanceOf(Error);
        expect(seen).toEqual([
          "local:A",
          `app:A:${failures.range}`,
          `app:B:${String(b)}`,
          `app:Root:${String(root)}`,
        ]);
      }
    }
    await Effect.runPromise(createApplication(Root));
    // Without root handlers, a failure the owning module does not match reaches nobody.
    @Module()
    @UseModule(EventModule.configure({ handlers: [ARange], errorHandlers: [Local] }))
    class LoneA {
      async onApplicationExecute(module: ModuleContext) {
        await expect(module.get(EventBus).dispatch("a.range")).rejects.toBe(failures.range);
        expect(seen).toHaveLength(4);
      }
    }
    @Module()
    @UseModule(LoneA)
    class LoneRoot {}
    await Effect.runPromise(createApplication(LoneRoot));
  });

  it("uses registered candidate groups without walking handler declarations after startup", async () => {
    let enumerations = 0;
    @On("ping")
    class Ping {
      handle() {
        return "pong";
      }
    }
    @On("other")
    class Other {
      handle() {
        return "other";
      }
    }
    const handlers = new Proxy(Object.freeze([Ping, Other, Ping]), {
      get(target, key, receiver) {
        if (key === Symbol.iterator) {
          enumerations++;
        }
        return Reflect.get(target, key, receiver);
      },
    });
    @Module()
    @UseModule(EventModule.configure({ handlers }))
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        enumerations = 0;
        const send = (input: string) =>
          bus.dispatchMessageContextEffect(input, handlers, (store) => ({
            input,
            store,
            result: undefined,
          }));
        expect(yield* send("ping")).toBe("pong");
        expect(yield* send("other")).toBe("other");
        expect(enumerations).toBe(0);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("binds handler methods to their instances during bootstrap rather than dispatch", async () => {
    @On("bound")
    class Handler {
      calls = 0;

      handle() {
        return ++this.calls;
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        const handler = module.get(Handler);
        handler.handle = () => {
          throw new Error("Handler was resolved again after bootstrap");
        };
        const bus = module.get(EventBus);
        expect(yield* Effect.promise(() => bus.dispatch("bound"))).toBe(1);
        expect(yield* bus.dispatchEffect("bound")).toBe(2);
        expect(handler.calls).toBe(2);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("logs the number of unique registered handlers", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    @On("first")
    class First {
      handle() {}
    }
    @On("second")
    class Second {
      handle() {}
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [First, Second] }))
    @UseModule(EventModule.configure({ handlers: [First] }))
    class Root {}
    await Effect.runPromise(
      createApplication(Root, { app: { logger: { level: "Debug" } } }).pipe(Effect.provide(logger)),
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        level: "DEBUG",
        message: "Event handlers initialized: 2",
        annotations: expect.objectContaining({ module: "EventModule" }),
      }),
    );
  });

  it("matches exact event names and patterns with captured params", async () => {
    @On("Query")
    class QueryHandler {
      handle() {
        return "class";
      }
    }
    @On("ping")
    class TextHandler {
      handle(context: EventContext<string>) {
        return context.input;
      }
    }
    @On("subscribe")
    class NamedHandler {
      handle() {
        return "named";
      }
    }
    @On("number")
    class NumberHandler {
      handle() {
        return "number";
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [QueryHandler, TextHandler, NamedHandler, NumberHandler],
      }),
    )
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        expect(await bus.dispatch("Query")).toBe("class");
        expect(await bus.dispatch("ping")).toBe("ping");
        expect(await bus.dispatch("subscribe")).toBe("named");
        expect(await bus.dispatch("number")).toBe("number");
        await expect(bus.dispatch("missing")).rejects.toThrow("No handler registered");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("matches trie patterns with specificity precedence and rejects pattern namespaces", async () => {
    const seen: string[] = [];
    @On("orders.{region}.created")
    class Regional {
      handle(context: EventContext) {
        seen.push(`regional:${JSON.stringify(context.params)}`);
      }
    }
    @On("orders.*.created")
    class AnyRegion {
      handle() {
        seen.push("any");
      }
    }
    @On("orders.eu.*")
    class EuEvent {
      handle() {
        seen.push("eu");
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Regional, AnyRegion, EuEvent] }))
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        await bus.dispatch("orders.eu.created");
        await bus.dispatch("orders.us.created");
        await bus.dispatch("orders.eu.deleted");
        // Router precedence at the first differing position: the static `eu`
        // edge beats `{region}` even though both patterns carry two statics.
        expect(seen).toEqual(["eu", 'regional:{"region":"us"}', "eu"]);
        expect(() => On("chat.*:room" as never)).toThrow("Invalid event namespace");
        expect(() => On("{ns}:event" as never)).toThrow("Invalid event namespace");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("captures namespaced pattern params against the full key", async () => {
    const seen: string[] = [];
    @On("chat:room.{roomId}.join")
    class Join {
      handle(context: EventContext) {
        seen.push(JSON.stringify(context.params));
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Join] }))
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        await bus.dispatch("chat:room.5.join");
        expect(seen).toEqual(['{"roomId":"5"}']);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("routes error reports to the first registered class match", async () => {
    const seen: string[] = [];
    class Coded extends Error {
      constructor(readonly code: string) {
        super("coded failure");
      }
    }
    class AuthExpired extends Coded {
      constructor() {
        super("AUTH_EXPIRED");
      }
    }
    @OnError(AuthExpired)
    class BySubclass {
      handle() {
        seen.push("subclass");
      }
    }
    @OnError(Coded)
    class ByBase {
      handle() {
        seen.push("base");
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [], errorHandlers: [BySubclass, ByBase] }))
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        const report = (error: unknown) =>
          bus.dispatchError(Cause.fail(error), { module: Root, source: "test", step: "handle" });
        yield* report(new AuthExpired());
        yield* report(new Coded("other"));
        // First registered match wins; the subclass match never preempts the
        // earlier registration when only the base class matches.
        expect(seen).toEqual(["subclass", "base"]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("rejects overlapping literal declarations while unmatched inputs stay failures", async () => {
    @On("ping")
    class First {
      handle() {}
    }
    @On("ping")
    class Second {
      handle() {}
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [First, Second] }))
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        await expect(bus.dispatch("ping")).rejects.toThrow("Multiple handlers match");
        await expect(bus.dispatch(42)).rejects.toThrow("No handler registered");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("reports literal collisions only in groups containing both handlers", async () => {
    @On("ping")
    class First {
      handle() {
        return "first";
      }
    }
    @On("ping")
    class Second {
      handle() {
        return "second";
      }
    }
    const both = Object.freeze([First, Second]);
    @Module()
    @UseModule(EventModule.configure({ handlers: both }))
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        const send = (handlers: readonly (typeof First)[], input = "ping") =>
          Effect.runPromise(
            bus.dispatchMessageContextEffect(input, handlers, (store) => ({
              input,
              store,
              result: undefined,
            })),
          );
        await expect(send(both)).rejects.toThrow("Multiple handlers match");
        await expect(send(both, "miss")).rejects.toThrow("No handler registered");
        const dynamic = [First];
        const prepared = bus.prepareMessageDispatch(dynamic);
        const program = prepared("ping", (store) => ({ input: "ping", store, result: undefined }));
        expect(await send(dynamic)).toBe("first");
        dynamic[0] = Second;
        expect(await send(dynamic)).toBe("second");
        expect(await Effect.runPromise(program)).toBe("first");
        bus.stop();
        await expect(Effect.runPromise(program)).rejects.toThrow("EventBus is shut down");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("types handler results for ordinary and extended event contexts", () => {
    class Query {}
    interface CustomContext extends EventContext<Query> {
      readonly label: string;
    }
    expectTypeOf<Parameters<EventHandler<Query, string>["handle"]>[0]>().toEqualTypeOf<
      EventContext<Query>
    >();
    expectTypeOf<EventContext<Query, { readonly value: string }>["payload"]>().toEqualTypeOf<
      { readonly value: string } | undefined
    >();
    expectTypeOf<
      Parameters<EventHandler<CustomContext, string>["handle"]>[0]
    >().toEqualTypeOf<CustomContext>();
    expectTypeOf<{ handle(context: EventContext<Query>): string }>().toExtend<
      EventHandler<Query, string>
    >();
    expectTypeOf<{ handle(context: EventContext<Query>): Promise<string> }>().toExtend<
      EventHandler<Query, string>
    >();
    expectTypeOf<{ handle(context: EventContext<Query>): Effect.Effect<string, Error> }>().toExtend<
      EventHandler<Query, string>
    >();
    expectTypeOf<{
      handle(context: EventContext<Query>): Generator<unknown, string, unknown>;
    }>().toExtend<EventHandler<Query, string>>();
    expectTypeOf<{ handle(context: EventContext<Query>): number }>().not.toExtend<
      EventHandler<Query, string>
    >();
  });

  it("creates immutable metadata once per event invocation using the current Effect clock", async () => {
    const Lifecycle = { before: ["before"], after: ["after"] } as const satisfies EventLifecycle;
    class Query {}
    const observed: EventContext<Query>[] = [];
    @Middleware()
    class Observe {
      @OnStage(Lifecycle, "before")
      before(context: EventContext<Query>) {
        observed.push(context);
      }

      @OnStage(Lifecycle, "after")
      after(context: EventContext<Query>) {
        expect(context).toBe(observed.at(-1));
      }
    }
    @On("Query")
    class Handler implements EventHandler<Query, string> {
      handle(context: EventContext<Query>) {
        expect(context).toBe(observed.at(-1));
        return context.event.id;
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: Lifecycle,
        middleware: [Observe],
      }),
    )
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        const clock: Clock.Clock = {
          currentTimeMillisUnsafe: () => 123456,
          currentTimeMillis: Effect.succeed(123456),
          currentTimeNanosUnsafe: () => 123456000000n,
          currentTimeNanos: Effect.succeed(123456000000n),
          monotonicTimeNanosUnsafe: () => 0n,
          monotonicTimeNanos: Effect.succeed(0n),
          sleep: () => Effect.void,
        };
        const bus = module.get(EventBus);
        const input = "Query";
        const dispatch = bus
          .dispatchEffect(input, {
            source: "test",
            correlationId: "workflow-1",
            causationId: "parent-1",
          })
          .pipe(Effect.provideService(Clock.Clock, clock));
        expect(observed).toHaveLength(0);
        const first = yield* dispatch;
        const second = yield* dispatch;
        const third = yield* Effect.promise(() => bus.dispatch("Query"));
        if (typeof first !== "string") {
          throw new Error("Missing parent invocation ID");
        }
        const fourth = yield* Effect.promise(() =>
          bus.dispatch("Query", {
            correlationId: observed[0]?.event.correlationid,
            causationId: first,
            module: Root,
          }),
        );

        expect(new Set([first, second, third, fourth]).size).toBe(4);
        for (const id of [first, second, third, fourth]) {
          expect(id).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          );
        }
        expect(observed.map((context) => context.event.id)).toEqual([first, second, third, fourth]);
        expect(observed[0]?.event).toMatchObject({
          specversion: "1.0",
          time: new Date(123456).toISOString(),
          // A built event's source is its module; the `test` source option is the type's namespace.
          source: "EventModule",
          type: "com.efkit.test.query",
          subject: "Query",
          correlationid: "workflow-1",
          causationid: "parent-1",
        });
        expect(observed[0]?.module).toBe(EventModule);
        // The event's data is the context's input.
        expect(observed[0]?.event.data).toBe(input);
        expect(observed[0]?.input).toBe(input);
        expect(observed[0]?.payload).toBeUndefined();
        expect(observed[1]?.event).toMatchObject({
          time: new Date(123456).toISOString(),
          source: "EventModule",
          correlationid: "workflow-1",
          causationid: "parent-1",
        });
        expect(observed[2]?.event.source).toBe("EventModule");
        expect(observed[2]?.event.correlationid).toBe(observed[2]?.event.id);
        expect(observed[2]?.event.causationid).toBeUndefined();
        expect(observed[3]?.event).toMatchObject({
          correlationid: "workflow-1",
          causationid: first,
        });
        expect(observed[3]?.module).toBe(Root);
        expect(Object.getOwnPropertyDescriptor(observed[0], "event")?.writable).toBe(false);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("retains secure invocation IDs when native randomUUID is unavailable", async () => {
    @On("fallback")
    class Handler {
      handle(context: EventContext<string>) {
        return context.event.id;
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const crypto = globalThis.crypto;
        vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
        try {
          const bus = module.get(EventBus);
          const first = await bus.dispatch("fallback");
          const second = await bus.dispatch("fallback");
          expect(first).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
          );
          expect(first).not.toBe(second);
        } finally {
          vi.unstubAllGlobals();
        }
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("shares extended contexts across middleware and isolates concurrent context dispatches", async () => {
    const Lifecycle = { before: ["before"], after: ["after"] } as const satisfies EventLifecycle;
    const Identity = Symbol("request-identity");
    interface CustomContext extends EventContext {
      readonly label: string;
    }
    const contexts = new Map<string, CustomContext>();
    @Middleware()
    class Observe {
      @OnStage(Lifecycle, "before")
      before(context: CustomContext) {
        contexts.set(context.label, context);
        context.store.set(Identity, context.label);
      }
      @OnStage(Lifecycle, "after")
      after(context: CustomContext) {
        expect(context).toBe(contexts.get(context.label));
        context.result = `${String(context.result)}!`;
      }
    }
    // Transport plumbing: no public declaration — the handler class is the key.
    @UseMiddleware(Observe)
    class Handler implements EventHandler<CustomContext> {
      handle(context: CustomContext) {
        return Effect.gen(function* () {
          expect(context).toBe(contexts.get(context.label));
          yield* Effect.yieldNow;
          return context.store.get(Identity);
        });
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: Lifecycle,
      }),
    )
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        const results = yield* Effect.all(
          ["first", "second"].map((label) =>
            bus.dispatchContextEffect<CustomContext>(
              Handler,
              (store) => ({
                input: {},
                store,
                result: undefined,
                label,
              }),
              {
                correlationId: "shared-workflow",
                causationId: label,
                module: label === "first" ? Root : undefined,
              },
            ),
          ),
          { concurrency: "unbounded" },
        );
        expect(results).toEqual(["first!", "second!"]);
        expect(contexts.get("first")?.store).not.toBe(contexts.get("second")?.store);
        expect(contexts.get("first")?.event.id).not.toBe(contexts.get("second")?.event.id);
        expect(contexts.get("first")?.event.subject).toBe("Handler");
        expect(contexts.get("first")?.event.source).toBe("Root");
        expect(contexts.get("first")?.event.correlationid).toBe("shared-workflow");
        expect(contexts.get("second")?.event.correlationid).toBe("shared-workflow");
        expect(contexts.get("first")?.event.causationid).toBe("first");
        expect(contexts.get("second")?.event.causationid).toBe("second");
        expect(contexts.get("first")?.module).toBe(Root);
        expect(contexts.get("second")?.module).toBeUndefined();
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("rejects middleware attached to a module class with a pointer to EventModule options", () => {
    const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
    @Middleware()
    class Audit {
      @OnStage(Lifecycle, "guard") check() {}
    }
    @Module()
    class Root {}
    // @ts-expect-error Module classes are not middleware attachment targets.
    expect(() => UseMiddleware(Audit)(Root)).toThrow(TypeError);
    // @ts-expect-error Module classes are not middleware attachment targets.
    expect(() => UseMiddleware(Audit)(Root)).toThrow("EventModule options.middleware");
  });

  it("applies app-wide middleware from settings and keeps a module's entries local", async () => {
    const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
    const calls: string[] = [];
    @Middleware()
    class GlobalAudit {
      @OnStage(Lifecycle, "guard") check(context: EventContext) {
        calls.push(`global:${JSON.stringify(context.input)}`);
      }
    }
    @Middleware()
    class LocalAudit {
      @OnStage(Lifecycle, "guard") check(context: EventContext) {
        calls.push(`local:${JSON.stringify(context.input)}`);
      }
    }
    @On("AQuery")
    class AHandler {
      handle() {}
    }
    @On("BQuery")
    class BHandler {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [AHandler],
        lifecycle: Lifecycle,
        middleware: [LocalAudit],
      }),
    )
    class ModuleA {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        await bus.dispatch("AQuery");
        expect(calls).toEqual(['global:"AQuery"', 'local:"AQuery"']);
        calls.length = 0;
        await bus.dispatch("BQuery");
        expect(calls).toEqual(['global:"BQuery"']);
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [BHandler], lifecycle: Lifecycle }))
    class ModuleB {}
    @Module()
    @UseModule(ModuleA)
    @UseModule(ModuleB)
    class Root {}
    await Effect.runPromise(createApplication(Root, { events: { middleware: [GlobalAudit] } }));
  });

  it("runs the app-wide list around each feature's own middleware while the root registers no events", async () => {
    const Lifecycle = { before: ["guard"], after: ["response"] } as const satisfies EventLifecycle;
    const calls: string[] = [];
    @Middleware()
    class Audit {
      @OnStage(Lifecycle, "guard")
      before() {
        calls.push("app:before");
      }
      @OnStage(Lifecycle, "response")
      after() {
        calls.push("app:after");
      }
    }
    @Middleware()
    class Log {
      @OnStage(Lifecycle, "guard")
      before(_context: EventContext, options: { prefix: string }) {
        calls.push(`${options.prefix}:before`);
      }
      @OnStage(Lifecycle, "response")
      after(_context: EventContext, options: { prefix: string }) {
        calls.push(`${options.prefix}:after`);
      }
    }
    @Middleware()
    class FeatureAudit {
      @OnStage(Lifecycle, "guard")
      before() {
        calls.push("feature-a:before");
      }
      @OnStage(Lifecycle, "response")
      after() {
        calls.push("feature-a:after");
      }
    }
    @On("a.query")
    class AHandler {
      handle() {
        calls.push("a:handle");
      }
    }
    @On("b.query")
    class BHandler {
      handle() {
        calls.push("b:handle");
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [AHandler],
        lifecycle: Lifecycle,
        middleware: [FeatureAudit],
      }),
    )
    class FeatureA {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        await bus.dispatch("a.query");
        expect(calls).toEqual([
          "app:before",
          "orders:before",
          "feature-a:before",
          "a:handle",
          "feature-a:after",
          "app:after",
          "orders:after",
        ]);
        calls.length = 0;
        await bus.dispatch("b.query");
        // Groups reverse for the after stages; entries keep their list order inside a group.
        expect(calls).toEqual([
          "app:before",
          "orders:before",
          "b:handle",
          "app:after",
          "orders:after",
        ]);
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [BHandler], lifecycle: Lifecycle }))
    class FeatureB {}
    @Module()
    @UseModule(FeatureA)
    @UseModule(FeatureB)
    class Root {}
    await Effect.runPromise(
      createApplication(Root, {
        events: { middleware: [Audit, { middleware: Log, parameters: { prefix: "orders" } }] },
      }),
    );
  });

  it("builds app-wide middleware in EventModule's scope with the dependencies it can see", async () => {
    const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
    const Sink = createToken<string>("app-audit-sink");
    const calls: string[] = [];
    @Middleware()
    class Reporting {
      *before() {
        calls.push(yield* serviceKey(Sink, this));
      }
      @OnStage(Lifecycle, "guard")
      guard() {
        return this.before();
      }
    }
    // The class fact exactly as the compiler emits it (Vitest does not run the injection plugin).
    Object.defineProperty(Reporting, Symbol.for("efkit:service-dependencies"), {
      value: Object.freeze({ dependencies: () => [Sink] }),
    });
    @On("query")
    class Handler {
      handle() {}
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler], lifecycle: Lifecycle }))
    class Feature {
      async onApplicationExecute(module: ModuleContext) {
        await module.get(EventBus).dispatch("query");
        expect(calls).toEqual(["shared"]);
      }
    }
    @Module()
    @UseLayer({ token: Sink, use: "shared" })
    class AuditServices {}
    const middleware = [Reporting];
    @Module()
    @UseModule(Feature)
    @UseModule(AuditServices, { shared: true })
    class Shared {}
    await Effect.runPromise(createApplication(Shared, { events: { middleware } }));
    @Module()
    @UseLayer({ token: Sink, use: "private" })
    @UseModule(Feature)
    class Private {}
    await expect(
      Effect.runPromise(createApplication(Private, { events: { middleware } })),
    ).rejects.toThrow("EventModule cannot access provider");
  });

  it("rejects attached middleware that is not explicitly marked", async () => {
    const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
    class Unmarked {
      @OnStage(Lifecycle, "guard") check() {}
    }
    @On("Query")
    class Handler {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: Lifecycle,
        middleware: [Unmarked],
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("@Middleware()");
  });

  it("does not interpret stage annotations declared on an unmarked base class", async () => {
    const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
    const UnmarkedLifecycle = {
      before: ["not-in-lifecycle"],
      after: [],
    } as const satisfies EventLifecycle;
    const calls: string[] = [];
    class Base {
      @OnStage(UnmarkedLifecycle, "not-in-lifecycle") ignored() {
        calls.push("ignored");
      }
    }
    @Middleware()
    class Audit extends Base {
      constructor() {
        super();
      }
      @OnStage(Lifecycle, "guard") check() {
        calls.push("guard");
      }
    }
    @On("Query")
    class Handler {
      handle() {
        calls.push("handler");
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: Lifecycle,
        middleware: [Audit],
      }),
    )
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        await module.get(EventBus).dispatch("Query");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["guard", "handler"]);
  });
  it("reports non-callable middleware implementations as TypeError at bootstrap", async () => {
    const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
    @Middleware()
    class Audit {
      @OnStage(Lifecycle, "guard")
      check() {}
    }
    const instance = new Audit();
    Object.defineProperty(instance, "check", { value: 1 });
    @On("Query")
    class Handler {
      handle() {}
    }
    @Module()
    @UseLayer({ token: Audit, use: instance })
    @UseModule(
      EventModule.configure({
        lifecycle: Lifecycle,
        handlers: [Handler],
        middleware: [Audit],
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBeInstanceOf(TypeError);
  });

  it("keeps inherited middleware methods bound to each instance across all attachment scopes", async () => {
    const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
    const calls: string[] = [];
    @Middleware()
    class Base {
      readonly prefix: string = "base";
      @OnStage(Lifecycle, "guard")
      check(context: EventContext) {
        calls.push(
          `${this.prefix}:${typeof context.input === "string" ? context.input : JSON.stringify(context.input)}`,
        );
      }
    }
    @Module()
    @Middleware()
    class Global extends Base {
      override readonly prefix = "global";
    }
    @Middleware()
    class Local extends Base {
      override readonly prefix = "module";
    }
    @Middleware()
    class Attached extends Base {
      override readonly prefix = "handler";
    }
    @On("FirstQuery")
    @UseMiddleware(Attached)
    class FirstHandler {
      handle() {}
    }
    @On("SecondQuery")
    class SecondHandler {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure({
        lifecycle: Lifecycle,
        handlers: [FirstHandler, SecondHandler],
        middleware: [Local],
      }),
    )
    class Feature {
      async onApplicationExecute(module: ModuleContext) {
        await module.get(EventBus).dispatch("FirstQuery");
        await module.get(EventBus).dispatch("SecondQuery");
        expect(calls).toEqual([
          "global:FirstQuery",
          "module:FirstQuery",
          "handler:FirstQuery",
          "global:SecondQuery",
          "module:SecondQuery",
        ]);
      }
    }
    @Module()
    @UseModule(Feature)
    class Root {}
    await Effect.runPromise(createApplication(Root, { events: { middleware: [Global] } }));
  });

  it("shares in-flight completion across concurrent drains without retaining completed failures", async () => {
    const failure = new Error("dispatch failed");
    let enter!: () => void;
    let finish!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    @On("Query")
    class Handler {
      async handle() {
        enter();
        await gate;
        throw failure;
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        const dispatch = bus.dispatch("Query").catch((error: unknown) => error);
        await entered;
        bus.stop();
        const first = bus.drain().catch((error: unknown) => error);
        const second = bus.drain().catch((error: unknown) => error);
        finish();
        expect(await dispatch).toBe(failure);
        for (const error of await Promise.all([first, second])) {
          expect(error).toBeInstanceOf(AggregateError);
          expect((error as AggregateError).errors).toEqual([failure]);
        }
        await bus.drain();
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("applies app-wide, owning-module and handler middleware in phase order without inheritance", async () => {
    const Lifecycle = { before: ["guard"], after: ["response"] } as const satisfies EventLifecycle;
    const calls: string[] = [];
    const constructed: string[] = [];
    @Module()
    @Middleware()
    class Global {
      constructor() {
        constructed.push("global");
      }
      @OnStage(Lifecycle, "guard") before() {
        calls.push("global:before");
      }
      @OnStage(Lifecycle, "response") after() {
        calls.push("global:after");
      }
    }
    @Middleware()
    class ModuleFirst {
      constructor() {
        constructed.push("module-first");
      }
      @OnStage(Lifecycle, "guard") before() {
        calls.push("module-first:before");
      }
      @OnStage(Lifecycle, "response") after() {
        calls.push("module-first:after");
      }
    }
    @Middleware()
    class ModuleSecond {
      @OnStage(Lifecycle, "guard") before() {
        calls.push("module-second:before");
      }
      @OnStage(Lifecycle, "response") after() {
        calls.push("module-second:after");
      }
    }
    @Middleware()
    class HandlerLocal {
      @OnStage(Lifecycle, "guard") before() {
        calls.push("handler:before");
      }
      @OnStage(Lifecycle, "response") after() {
        calls.push("handler:after");
      }
    }
    @On("ParentQuery")
    @UseMiddleware(HandlerLocal)
    class ParentHandler {
      handle() {
        calls.push("parent:handle");
      }
    }
    @On("AnotherParentQuery")
    class AnotherParentHandler {
      handle() {
        calls.push("another-parent:handle");
      }
    }
    @On("ChildQuery")
    class ChildHandler {
      handle() {
        calls.push("child:handle");
      }
    }
    @On("OtherQuery")
    class OtherHandler {
      handle() {
        calls.push("other:handle");
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [ChildHandler] }))
    class Child {}
    @Module()
    @UseModule(Child)
    @UseModule(
      EventModule.configure({
        handlers: [ParentHandler, AnotherParentHandler],
        middleware: [ModuleFirst, ModuleSecond],
      }),
    )
    class Parent {}
    @Module()
    @UseModule(EventModule.configure({ handlers: [OtherHandler] }))
    class Other {}
    @Module()
    @UseModule(EventModule.configure({ lifecycle: Lifecycle }))
    @UseModule(Parent)
    @UseModule(Other)
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        expect(constructed).toEqual(["global", "module-first"]);
        const bus = module.get(EventBus);
        await bus.dispatch("ParentQuery");
        expect(calls).toEqual([
          "global:before",
          "module-first:before",
          "module-second:before",
          "handler:before",
          "parent:handle",
          "handler:after",
          "module-first:after",
          "module-second:after",
          "global:after",
        ]);
        calls.length = 0;
        await bus.dispatch("AnotherParentQuery");
        expect(calls).toEqual([
          "global:before",
          "module-first:before",
          "module-second:before",
          "another-parent:handle",
          "module-first:after",
          "module-second:after",
          "global:after",
        ]);
        calls.length = 0;
        await bus.dispatch("ChildQuery");
        expect(calls).toEqual(["global:before", "child:handle", "global:after"]);
        calls.length = 0;
        await bus.dispatch("OtherQuery");
        expect(calls).toEqual(["global:before", "other:handle", "global:after"]);
        expect(constructed).toEqual(["global", "module-first"]);
      }
    }
    await Effect.runPromise(createApplication(Root, { events: { middleware: [Global] } }));
  });

  it("rejects ambiguous ownership and middleware scopes before serving events", async () => {
    const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
    @Middleware()
    class Audit {
      @OnStage(Lifecycle, "guard") check() {}
    }
    @On("Query")
    class Handler {
      handle() {}
    }
    @Module()
    @Middleware()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class First {}
    @Module()
    @Middleware()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Ambiguous {}
    await expect(Effect.runPromise(createApplication(Ambiguous))).rejects.toThrow(
      "registered by multiple modules",
    );

    @Module()
    @UseModule(
      EventModule.configure({
        lifecycle: Lifecycle,
        handlers: [Handler],
        middleware: [Audit],
      }),
    )
    class WithLocal {}
    @Module()
    @UseModule(WithLocal)
    class Conflicting {}
    await expect(
      Effect.runPromise(createApplication(Conflicting, { events: { middleware: [Audit] } })),
    ).rejects.toThrow("is declared in events.middleware and also on WithLocal");

    @On("OtherQuery")
    class InvalidHandler {
      handle() {}
    }
    // @ts-expect-error App-wide middleware is declared in events.middleware.
    expect(() => UseMiddleware(Audit, { scope: "global" })(InvalidHandler)).toThrow(
      "App-wide middleware is declared in events.middleware",
    );
    const legacy = { middleware: [{ middleware: Audit, scope: "global" }] };
    @Module()
    @UseModule(EventModule.configure(legacy as EventModuleOptions))
    class InvalidModule {}
    await expect(Effect.runPromise(createApplication(InvalidModule))).rejects.toThrow(
      'App-wide middleware is declared in events.middleware; "global" is not a middleware option here',
    );
    await expect(
      Effect.runPromise(
        createApplication(InvalidModule, {
          events: { middleware: [{ middleware: Audit, scope: "global" } as never] },
        }),
      ),
    ).rejects.toThrow(
      'events.middleware entries take middleware, parameters and id only; "scope" is a module or handler option',
    );
    await expect(
      Effect.runPromise(
        createApplication(InvalidModule, { events: { middleware: "Audit" as never } }),
      ),
    ).rejects.toThrow("events.middleware must be an array");
    await expect(
      Effect.runPromise(
        createApplication(InvalidModule, {
          events: { middleware: [{ middleware: Lifecycle } as never] },
        }),
      ),
    ).rejects.toThrow("events.middleware entries must be classes or { middleware } objects");

    @Module()
    @UseModule(EventModule.configure({ middleware: [Audit] }))
    class InvalidPhase {}
    await expect(Effect.runPromise(createApplication(InvalidPhase))).rejects.toThrow(
      "Unknown middleware stage",
    );
  });

  it("allows repeat handler registration by one owner and boots through a composition root", async () => {
    const rootReady = Effect.runSync(Deferred.make<void>());
    const directReady = Effect.runSync(Deferred.make<void>());
    @On("Query")
    class Handler {
      handle() {
        return "handled";
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        yield* Deferred.succeed(rootReady, undefined);
        yield* Deferred.await(directReady);
        yield* Effect.promise(async () => {
          await expect(module.get(EventBus).dispatch("Query")).resolves.toBe("handled");
        });
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class DirectRoot {
      *onApplicationExecute(module: ModuleContext) {
        yield* Deferred.succeed(directReady, undefined);
        yield* Deferred.await(rootReady);
        yield* Effect.promise(async () => {
          await expect(module.get(EventBus).dispatch("Query")).resolves.toBe("handled");
        });
      }
    }
    await Effect.runPromise(
      Effect.all(
        [
          createApplication<typeof Root, never>(Root),
          createApplication<typeof DirectRoot, never>(DirectRoot),
        ],
        { concurrency: "unbounded" },
      ),
    );
  });

  it("completes setup during bootstrap and reuses it across Promise and Effect dispatches", async () => {
    const Lifecycle = { before: ["before"], after: ["after"] } as const satisfies EventLifecycle;
    const setup: string[] = [];
    const execution: string[] = [];
    let readyEntered!: () => void;
    let finishReady!: () => void;
    const entered = new Promise<void>((resolve) => {
      readyEntered = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      finishReady = resolve;
    });
    let executed = false;
    const Resource = Symbol("resource");
    @Middleware()
    class Observe {
      constructor() {
        setup.push("middleware");
      }
      @OnStage(Lifecycle, "before")
      before() {
        execution.push("before");
      }
      @OnStage(Lifecycle, "after")
      after() {
        execution.push("after");
      }
    }
    @On("Query")
    @UseMiddleware(Observe)
    class Handler {
      constructor() {
        setup.push("handler");
      }
      handle() {
        execution.push("handle");
        return "result";
      }
    }
    @Module()
    @UseLayer({
      token: Resource,
      *use() {
        setup.push("provider");
        return 1;
      },
    })
    @UseModule(
      EventModule.configure({
        lifecycle: Lifecycle,
        handlers: [Handler],
      }),
    )
    class Root {
      constructor() {
        setup.push("module");
      }
      onStartupInit() {
        setup.push("init");
      }
      onStartupStart() {
        setup.push("start");
      }
      async onStartupReady() {
        setup.push("ready");
        readyEntered();
        await ready;
      }
      *onApplicationExecute(module: ModuleContext) {
        executed = true;
        const beforeDispatch = [...setup];
        const bus = module.get(EventBus);
        yield* Effect.promise(async () => {
          await expect(bus.dispatch("Query")).resolves.toBe("result");
        });
        expect(yield* bus.dispatchEffect("Query")).toBe("result");
        expect(setup).toEqual(beforeDispatch);
        expect(execution).toEqual(["before", "handle", "after", "before", "handle", "after"]);
      }
    }
    const starting = Effect.runPromise(createApplication(Root));
    await entered;
    expect(executed).toBe(false);
    expect(setup).toEqual(
      expect.arrayContaining([
        "provider",
        "middleware",
        "handler",
        "module",
        "init",
        "start",
        "ready",
      ]),
    );
    expect(setup).toHaveLength(7);
    finishReady();
    await starting;
  });

  it.each([
    "direct",
    "promise",
    "effect",
    "promise-effect",
    "generator",
    "async-generator",
    "promise-generator",
  ] as const)("resolves a %s handler result before after-stage middleware", async (kind) => {
    const Lifecycle = { before: ["before"], after: ["after"] } as const satisfies EventLifecycle;
    @Middleware()
    class Observe {
      @OnStage(Lifecycle, "before")
      prepare(context: EventContext) {
        context.result = "before";
        return "ignored before result";
      }

      @OnStage(Lifecycle, "after")
      observe(context: EventContext) {
        expect(context.result).toBe("value");
        return "ignored after result";
      }
    }
    @On("Query")
    @UseMiddleware(Observe)
    class Handler {
      handle() {
        if (kind === "direct") {
          return "value";
        }
        if (kind === "promise") {
          return Promise.resolve("value");
        }
        if (kind === "effect") {
          return Effect.succeed("value");
        }
        if (kind === "generator") {
          return (function* () {
            return yield* Effect.succeed("value");
          })();
        }
        if (kind === "async-generator") {
          return (async function* () {
            return yield* Effect.succeed("value");
          })();
        }
        if (kind === "promise-generator") {
          return Promise.resolve(
            (function* () {
              return yield* Effect.succeed("value");
            })(),
          );
        }
        return Promise.resolve(Effect.succeed("value"));
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        lifecycle: Lifecycle,
        handlers: [Handler],
      }),
    )
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        await expect(module.get(EventBus).dispatch("Query")).resolves.toBe("value");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("runs bound generator middleware around generator handlers in one event scope", async () => {
    const Lifecycle = { before: ["before"], after: ["after"] } as const satisfies EventLifecycle;
    const calls: string[] = [];
    let active = false;
    @Middleware()
    class Audit {
      readonly name = "audit";
      @OnStage(Lifecycle, "before")
      *before() {
        yield* Effect.sync(() => {
          calls.push(`${this.name}:before`);
        });
      }
      @OnStage(Lifecycle, "after")
      async *after(context: EventContext) {
        expect(active).toBe(true);
        expect(context.result).toBe("result");
        yield* Effect.sync(() => {
          calls.push(`${this.name}:after`);
        });
        context.result = "transformed";
      }
    }
    @On("Query")
    @UseMiddleware(Audit)
    class Handler {
      readonly result = "result";
      *handle() {
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            active = true;
            calls.push("acquire");
          }),
          () =>
            Effect.sync(() => {
              active = false;
              calls.push("release");
            }),
        );
        return this.result;
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        lifecycle: Lifecycle,
        handlers: [Handler],
      }),
    )
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        expect(yield* Effect.promise(() => bus.dispatch("Query"))).toBe("transformed");
        expect(yield* bus.dispatchEffect("Query")).toBe("transformed");
        expect(calls).toEqual([
          "audit:before",
          "acquire",
          "audit:after",
          "release",
          "audit:before",
          "acquire",
          "audit:after",
          "release",
        ]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it.each([false, true])(
    "keeps Effect resources in the event scope and releases them on failure=%s",
    async (fail) => {
      const Lifecycle = { before: [], after: ["after"] } as const satisfies EventLifecycle;
      const calls: string[] = [];
      const Resource: InjectionToken<string> = Symbol("resource");
      const failure = new Error("effect handler failed");
      let active = false;
      @Middleware()
      class After {
        @OnStage(Lifecycle, "after")
        observe(context: EventContext) {
          expect(active).toBe(true);
          expect(context.store.get(Resource)).toBe("resource");
          expect(context.result).toBe("effect result");
          calls.push("after");
        }
      }
      @On("Query")
      @UseMiddleware(After)
      class Handler {
        handle(context: EventContext) {
          return Effect.gen(function* () {
            const resource = yield* Effect.acquireRelease(
              Effect.sync(() => {
                active = true;
                calls.push("acquire");
                return "resource";
              }),
              () =>
                Effect.sync(() => {
                  active = false;
                  calls.push("release");
                }),
            );
            context.store.set(Resource, resource);
            yield* Effect.promise(() => Promise.resolve());
            if (fail) {
              return yield* Effect.fail(failure);
            }
            return "effect result";
          });
        }
      }
      @Module()
      @UseModule(
        EventModule.configure({
          lifecycle: Lifecycle,
          handlers: [Handler],
        }),
      )
      class Root {
        async onApplicationExecute(module: ModuleContext) {
          const dispatch = module.get(EventBus).dispatch("Query");
          if (fail) {
            await expect(dispatch).rejects.toBe(failure);
            expect(calls).toEqual(["acquire", "release"]);
          } else {
            await expect(dispatch).resolves.toBe("effect result");
            expect(calls).toEqual(["acquire", "after", "release"]);
          }
          expect(active).toBe(false);
        }
      }
      await Effect.runPromise(createApplication(Root));
    },
  );

  it("runs multiple named methods from one middleware with its instance binding intact", async () => {
    const Lifecycle = { before: ["guard"], after: ["filter"] } as const satisfies EventLifecycle;
    const Identity: InjectionToken<string> = Symbol("identity");
    @Middleware()
    class Authorization {
      readonly prefix = "authorized";

      @OnStage(Lifecycle, "guard")
      authorize(context: EventContext) {
        context.store.set(Identity, this.prefix);
      }

      @OnStage(Lifecycle, "filter")
      filter(context: EventContext) {
        context.result = `${String(context.result)}:${this.prefix}:filtered`;
      }
    }
    @On("Query")
    @UseMiddleware(Authorization)
    class Handler {
      handle(context: EventContext) {
        return context.store.get(Identity);
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        lifecycle: Lifecycle,
        handlers: [Handler],
      }),
    )
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        expect(await module.get(EventBus).dispatch("Query")).toBe("authorized:authorized:filtered");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("rejects static stage methods instead of treating them as instance middleware", () => {
    const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
    expect(() => {
      @Middleware()
      class Invalid {
        @OnStage(Lifecycle, "guard")
        static authorize() {}
      }
      return Invalid;
    }).toThrow("public instance method");
  });

  it("runs declared stages in order, preserves decorator order and shares one context", async () => {
    const Lifecycle = {
      before: ["request", "guard"],
      after: ["afterHandle", "response"],
    } as const satisfies EventLifecycle;
    const calls: string[] = [];
    const contexts: EventContext[] = [];
    class Query {
      constructor(readonly value: string) {}
    }
    @Module()
    @Middleware()
    class First {
      @OnStage(Lifecycle, "request")
      handle(context: EventContext) {
        calls.push("first");
        contexts.push(context);
      }
    }
    @Module()
    @Middleware()
    class Second {
      @OnStage(Lifecycle, "request")
      handle() {
        calls.push("second");
      }
    }
    @Middleware()
    class Guard {
      @OnStage(Lifecycle, "guard")
      handle() {
        calls.push("guard");
      }
    }
    @Middleware()
    class After {
      @OnStage(Lifecycle, "afterHandle")
      handle(context: EventContext) {
        calls.push("after");
        expect(context.result).toBe("Query");
        context.result = "transformed";
      }
    }
    @Middleware()
    class Response {
      @OnStage(Lifecycle, "response")
      handle(context: EventContext) {
        calls.push("response");
        contexts.push(context);
      }
    }
    @On("Query")
    @UseMiddleware(Guard)
    @UseMiddleware(First)
    @UseMiddleware(Second)
    @UseMiddleware(Response)
    @UseMiddleware(After)
    class Handler {
      handle(context: EventContext<Query>) {
        calls.push("handler");
        contexts.push(context);
        return context.input;
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        lifecycle: Lifecycle,
        handlers: [Handler],
      }),
    )
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        expect(await module.get(EventBus).dispatch("Query")).toBe("transformed");
        expect(calls).toEqual(["first", "second", "guard", "handler", "after", "response"]);
        expect(new Set(contexts).size).toBe(1);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("rejects dispatch and skips later stages when middleware or a handler fails", async () => {
    const Lifecycle = { before: ["guard"], after: ["after"] } as const satisfies EventLifecycle;
    const failure = new Error("denied");
    const calls: string[] = [];
    let deny = true;
    @Middleware()
    class Guard {
      @OnStage(Lifecycle, "guard")
      handle() {
        if (deny) {
          throw failure;
        }
      }
    }
    @Middleware()
    class After {
      @OnStage(Lifecycle, "after")
      handle() {
        calls.push("after");
      }
    }
    @On("Query")
    @UseMiddleware(Guard, After)
    class Handler {
      handle() {
        calls.push("handler");
        throw failure;
      }
    }
    let bus!: EventBus;
    @Module()
    @UseModule(
      EventModule.configure({
        lifecycle: Lifecycle,
        handlers: [Handler],
      }),
    )
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        bus = module.get(EventBus);
        await expect(bus.dispatch("Query")).rejects.toBe(failure);
        expect(calls).toEqual([]);
        deny = false;
        await expect(bus.dispatch("Query")).rejects.toBe(failure);
        expect(calls).toEqual(["handler"]);
      }
    }
    await Effect.runPromise(createApplication(Root));
    await expect(bus.dispatch("Query")).rejects.toThrow("shut down");
  });

  it("rejects invalid handler and lifecycle compositions at bootstrap", async () => {
    const UnknownLifecycle = { before: ["unknown"], after: [] } as const satisfies EventLifecycle;
    @Middleware()
    class Unknown {
      @OnStage(UnknownLifecycle, "unknown")
      handle() {}
    }
    @Middleware()
    class NoStage {}
    @On("Query")
    @UseMiddleware(Unknown)
    class WithUnknown {
      handle() {}
    }
    @On("OtherQuery")
    @UseMiddleware(NoStage)
    class WithNoStage {
      handle() {}
    }
    const cases: [EventModuleOptions, string][] = [
      [{ handlers: [WithUnknown] }, "Unknown middleware stage"],
      [{ handlers: [WithNoStage] }, "has no @OnStage methods"],
      [{ lifecycle: { before: ["stage"], after: ["stage"] } }, "unique"],
    ];
    for (const [options, message] of cases) {
      @Module()
      @UseModule(EventModule.configure(options))
      class Root {}
      await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(message);
    }
    @Module()
    @UseModule(EventModule.configure({ lifecycle: { before: ["one"], after: [] } }))
    @UseModule(EventModule.configure({ lifecycle: { before: ["two"], after: [] } }))
    class Conflicting {}
    await expect(Effect.runPromise(createApplication(Conflicting))).rejects.toThrow("Conflicting");
  });

  it("rejects incompatible lifecycle registrations for the same handler", async () => {
    @On("Query")
    class Handler {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: { before: ["scoped"], after: [] },
      }),
    )
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: { before: ["global"], after: [] },
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Conflicting event lifecycles for Handler",
    );
  });

  it("propagates startup failure while waiting for the application to become ready", async () => {
    const failure = new Error("startup failed");
    const ready = Effect.runSync(Deferred.make<void>());
    @Module()
    class Root {
      onStartupInit() {
        throw failure;
      }
      *onApplicationExecute() {
        yield* Deferred.succeed(ready, undefined);
        yield* Effect.never;
      }
    }
    await expect(
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const application = yield* Effect.forkScoped(
              createApplication<typeof Root, never>(Root),
            );
            const ended = Fiber.await(application).pipe(
              Effect.flatMap((exit) =>
                Exit.isFailure(exit)
                  ? Effect.failCause(exit.cause)
                  : Effect.die(new Error("Application exited before shutdown")),
              ),
            );
            yield* Effect.raceFirst(Deferred.await(ready), ended);
          }),
        ),
      ),
    ).rejects.toBe(failure);
  });

  it("drains in-flight events before releasing handler dependencies", async () => {
    const ready = Effect.runSync(Deferred.make<EventBus>());
    let draining!: () => void;
    const drainStarted = new Promise<void>((resolve) => {
      draining = resolve;
    });
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const calls: string[] = [];
    @On("Query")
    class Handler {
      async handle() {
        await pending;
        calls.push("handled");
      }
    }
    @Module()
    @UseLayer({
      token: Handler,
      *use() {
        return new Handler();
      },
      dispose: () => {
        calls.push("released");
      },
    })
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        yield* Deferred.succeed(ready, module.get(EventBus));
        yield* Effect.never;
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const application = yield* Effect.forkScoped(createApplication<typeof Root, never>(Root));
          const ended = Fiber.await(application).pipe(
            Effect.flatMap((exit) =>
              Exit.isFailure(exit)
                ? Effect.failCause(exit.cause)
                : Effect.die(new Error("Application exited before shutdown")),
            ),
          );
          const bus = yield* Effect.raceFirst(Deferred.await(ready), ended);
          const drain = bus.drain.bind(bus);
          const spy = vi.spyOn(bus, "drain").mockImplementation(() => {
            const result = drain();
            draining();
            return result;
          });
          yield* Effect.gen(function* () {
            const dispatch = bus.dispatch("Query");
            yield* Effect.forkScoped(Fiber.interrupt(application));
            yield* Effect.raceFirst(
              Effect.promise(() => drainStarted),
              ended,
            );
            yield* Effect.promise(async () => {
              await expect(bus.dispatch("Query")).rejects.toThrow("shut down");
              expect(calls).toEqual([]);
            });
            finish();
            yield* Effect.promise(() => dispatch);
            const exit = yield* Fiber.await(application);
            expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
          }).pipe(Effect.ensuring(Effect.sync(() => spy.mockRestore())));
        }).pipe(Effect.ensuring(Effect.sync(() => finish()))),
      ),
    );
    expect(calls).toEqual(["handled", "released"]);
  });

  it("runs native dispatch in the caller's context and drains it before shutdown", async () => {
    const ready = Effect.runSync(Deferred.make<EventBus>());
    let draining!: () => void;
    const drainStarted = new Promise<void>((resolve) => {
      draining = resolve;
    });
    const Current = Context.Service<string>("test/event-current");
    const spans: Tracer.NativeSpan[] = [];
    const tracer = Tracer.make({
      span(options) {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);
        return span;
      },
    });
    let entered!: () => void;
    let finish!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const calls: string[] = [];
    class Query {
      readonly secret = "sensitive-payload";
    }
    @On("Query")
    class Handler {
      handle(context: EventContext<Query>) {
        return Effect.gen(function* () {
          const current = yield* Current;
          const span = yield* Effect.currentSpan;
          expect(span.name).toBe("efkit.lifecycle.stage");
          entered();
          yield* Effect.promise(() => gate);
          calls.push("handled");
          return `${current}:${typeof context.input === "string" ? context.input : JSON.stringify(context.input)}`;
        });
      }
    }
    @Module()
    @UseLayer({
      token: Handler,
      *use() {
        return new Handler();
      },
      dispose: () => {
        calls.push("released");
      },
    })
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        yield* Deferred.succeed(ready, module.get(EventBus));
        yield* Effect.never;
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const application = yield* Effect.forkScoped(createApplication<typeof Root, never>(Root));
          const ended = Fiber.await(application).pipe(
            Effect.flatMap((exit) =>
              Exit.isFailure(exit)
                ? Effect.failCause(exit.cause)
                : Effect.die(new Error("Application exited before shutdown")),
            ),
          );
          const bus = yield* Effect.raceFirst(Deferred.await(ready), ended);
          const drain = bus.drain.bind(bus);
          const spy = vi.spyOn(bus, "drain").mockImplementation(() => {
            const result = drain();
            draining();
            return result;
          });
          yield* Effect.gen(function* () {
            const dispatch = Effect.runPromise(
              bus
                .dispatchEffect("Query")
                .pipe(Effect.provideService(Current, "caller"), Effect.withTracer(tracer)),
            );
            yield* Effect.raceFirst(
              Effect.promise(() => started),
              ended,
            );
            yield* Effect.forkScoped(Fiber.interrupt(application));
            yield* Effect.raceFirst(
              Effect.promise(() => drainStarted),
              ended,
            );
            yield* Effect.promise(async () => {
              await expect(Effect.runPromise(bus.dispatchEffect("Query"))).rejects.toThrow(
                "shut down",
              );
              expect(calls).toEqual([]);
            });
            finish();
            yield* Effect.promise(async () => {
              await expect(dispatch).resolves.toBe("caller:Query");
            });
            const exit = yield* Fiber.await(application);
            expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
          }).pipe(Effect.ensuring(Effect.sync(() => spy.mockRestore())));
        }).pipe(Effect.ensuring(Effect.sync(() => finish()))),
      ),
    );
    expect(calls).toEqual(["handled", "released"]);
    expect(spans.map((span) => span.name)).toEqual([
      "efkit.event.dispatch",
      "efkit.lifecycle",
      "efkit.lifecycle.stage",
    ]);
    for (const span of spans) {
      expect([...span.attributes]).toEqual([]);
      expect(span.status._tag).toBe("Ended");
      if (span.status._tag === "Ended") {
        expect(Exit.isSuccess(span.status.exit)).toBe(true);
        if (Exit.isSuccess(span.status.exit)) {
          expect(span.status.exit.value).toBeUndefined();
        }
      }
    }
  });

  it("reports generic trace failures while preserving the original dispatch error", async () => {
    const failure = new Error("sensitive-payload");
    const spans: Tracer.NativeSpan[] = [];
    const tracer = Tracer.make({
      span(options) {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);
        return span;
      },
    });
    @On("Query")
    class Handler {
      handle() {
        return Effect.fail(failure);
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        const exit = yield* Effect.exit(
          module.get(EventBus).dispatchEffect("Query").pipe(Effect.withTracer(tracer)),
        );
        expect(Exit.isFailure(exit)).toBe(true);
        if (Exit.isFailure(exit)) {
          expect(Cause.squash(exit.cause)).toBe(failure);
        }
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(spans).toHaveLength(3);
    for (const span of spans) {
      expect(span.status._tag).toBe("Ended");
      if (span.status._tag === "Ended" && Exit.isFailure(span.status.exit)) {
        expect(Cause.squash(span.status.exit.cause)).toBe("Efkit operation failed");
      } else {
        throw new Error("Expected failed span");
      }
    }
  });

  it("interrupts a native dispatch, releases its scope and reports it to a pending drain", async () => {
    const ready = Effect.runSync(Deferred.make<EventBus>());
    let draining!: () => void;
    const drainStarted = new Promise<void>((resolve) => {
      draining = resolve;
    });
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const calls: string[] = [];
    @On("Query")
    class Handler {
      handle() {
        return Effect.gen(function* () {
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              calls.push("acquire");
              entered();
            }),
            () =>
              Effect.sync(() => {
                calls.push("release");
              }),
          );
          return yield* Effect.never;
        });
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        yield* Deferred.succeed(ready, module.get(EventBus));
        yield* Effect.never;
      }
    }
    const controller = new AbortController();
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const application = yield* Effect.forkScoped(createApplication<typeof Root, never>(Root));
          const ended = Fiber.await(application).pipe(
            Effect.flatMap((exit) =>
              Exit.isFailure(exit)
                ? Effect.failCause(exit.cause)
                : Effect.die(new Error("Application exited before shutdown")),
            ),
          );
          const bus = yield* Effect.raceFirst(Deferred.await(ready), ended);
          const drain = bus.drain.bind(bus);
          const spy = vi.spyOn(bus, "drain").mockImplementation(() => {
            const result = drain();
            draining();
            return result;
          });
          yield* Effect.gen(function* () {
            const dispatch = Effect.runPromise(bus.dispatchEffect("Query"), {
              signal: controller.signal,
            });
            yield* Effect.raceFirst(
              Effect.promise(() => started),
              ended,
            );
            yield* Effect.forkScoped(Fiber.interrupt(application));
            yield* Effect.raceFirst(
              Effect.promise(() => drainStarted),
              ended,
            );
            controller.abort();
            yield* Effect.promise(async () => {
              await expect(dispatch).rejects.toThrow();
            });
            const exit = yield* Fiber.await(application);
            expect(Exit.isFailure(exit)).toBe(true);
            if (Exit.isFailure(exit)) {
              expect(exit.cause.reasons.some(Cause.isInterruptReason)).toBe(true);
              const failures = exit.cause.reasons.filter(
                (reason) => !Cause.isInterruptReason(reason),
              );
              expect(failures).toHaveLength(1);
              expect(Cause.isDieReason(failures[0]!)).toBe(true);
              if (Cause.isDieReason(failures[0]!)) {
                expect(failures[0].defect).toBeInstanceOf(AggregateError);
                expect((failures[0].defect as AggregateError).message).toContain(
                  "Event dispatch failed during shutdown",
                );
              }
            }
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                controller.abort();
                spy.mockRestore();
              }),
            ),
          );
        }),
      ),
    );
    expect(calls).toEqual(["acquire", "release"]);
  });

  it("aggregates failures from concurrent Promise and Effect dispatches during shutdown", async () => {
    const ready = Effect.runSync(Deferred.make<EventBus>());
    let draining!: () => void;
    const drainStarted = new Promise<void>((resolve) => {
      draining = resolve;
    });
    let release!: () => void;
    let entered!: () => void;
    let count = 0;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const failures = [new Error("first"), new Error("second")];
    @On("failure.{index}")
    class Handler {
      handle(context: EventContext<string>) {
        return Effect.gen(function* () {
          if (++count === 2) {
            entered();
          }
          yield* Effect.promise(() => gate);
          return yield* Effect.fail(failures[Number(context.params?.index)]);
        });
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        yield* Deferred.succeed(ready, module.get(EventBus));
        yield* Effect.never;
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const application = yield* Effect.forkScoped(createApplication<typeof Root, never>(Root));
          const ended = Fiber.await(application).pipe(
            Effect.flatMap((exit) =>
              Exit.isFailure(exit)
                ? Effect.failCause(exit.cause)
                : Effect.die(new Error("Application exited before shutdown")),
            ),
          );
          const bus = yield* Effect.raceFirst(Deferred.await(ready), ended);
          const drain = bus.drain.bind(bus);
          const spy = vi.spyOn(bus, "drain").mockImplementation(() => {
            const result = drain();
            draining();
            return result;
          });
          yield* Effect.gen(function* () {
            const first = bus.dispatch("failure.0").catch((error: unknown) => error);
            const second = Effect.runPromise(bus.dispatchEffect("failure.1")).catch(
              (error: unknown) => error,
            );
            yield* Effect.raceFirst(
              Effect.promise(() => started),
              ended,
            );
            yield* Effect.forkScoped(Fiber.interrupt(application));
            yield* Effect.raceFirst(
              Effect.promise(() => drainStarted),
              ended,
            );
            release();
            const dispatched = yield* Effect.promise(() => Promise.all([first, second]));
            expect(dispatched).toEqual(failures);
            expect(dispatched[0]).toBe(failures[0]);
            expect(dispatched[1]).toBe(failures[1]);
            const exit = yield* Fiber.await(application);
            expect(Exit.isFailure(exit)).toBe(true);
            if (Exit.isFailure(exit)) {
              expect(exit.cause.reasons.some(Cause.isInterruptReason)).toBe(true);
              const reasons = exit.cause.reasons.filter(
                (reason) => !Cause.isInterruptReason(reason),
              );
              expect(reasons).toHaveLength(1);
              expect(Cause.isDieReason(reasons[0]!)).toBe(true);
              if (Cause.isDieReason(reasons[0]!)) {
                const error = reasons[0].defect;
                expect(error).toBeInstanceOf(AggregateError);
                expect((error as AggregateError).errors).toEqual(failures);
                expect((error as AggregateError).errors[0]).toBe(failures[0]);
                expect((error as AggregateError).errors[1]).toBe(failures[1]);
              }
            }
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                release();
                spy.mockRestore();
              }),
            ),
          );
        }),
      ),
    );
  });

  it("keeps contexts and registrations isolated across dispatches and applications", async () => {
    const contexts: EventContext[] = [];
    const emptyReady = Effect.runSync(Deferred.make<void>());
    const rootDone = Effect.runSync(Deferred.make<void>());
    const emptyDone = Effect.runSync(Deferred.make<void>());
    @On("Query")
    class Handler {
      async handle(context: EventContext) {
        contexts.push(context);
        await Promise.resolve();
        return contexts.indexOf(context);
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        yield* Deferred.await(emptyReady);
        const bus = module.get(EventBus);
        yield* Effect.promise(async () => {
          expect(await Promise.all([bus.dispatch("Query"), bus.dispatch("Query")])).toEqual([0, 1]);
          expect(new Set(contexts).size).toBe(2);
        });
        yield* Deferred.succeed(rootDone, undefined);
        yield* Deferred.await(emptyDone);
      }
    }
    @Module()
    @UseModule(EventModule.configure({}))
    class Empty {
      *onApplicationExecute(module: ModuleContext) {
        yield* Deferred.succeed(emptyReady, undefined);
        yield* Deferred.await(rootDone);
        yield* Effect.promise(async () => {
          await expect(module.get(EventBus).dispatch("Query")).rejects.toThrow("No handler");
        });
        yield* Deferred.succeed(emptyDone, undefined);
      }
    }
    await Effect.runPromise(
      Effect.all(
        [
          createApplication<typeof Root, never>(Root),
          createApplication<typeof Empty, never>(Empty),
        ],
        { concurrency: "unbounded" },
      ),
    );
  });

  it("isolates stores across overlapping events while sharing them through all stages", async () => {
    const Lifecycle = { before: ["before"], after: ["after"] } as const satisfies EventLifecycle;
    const Identity: InjectionToken<string> = Symbol("Identity");
    const contexts: EventContext<string>[] = [];
    const initiallyPresent: boolean[] = [];
    let entered = 0;
    let release!: () => void;
    const bothEntered = new Promise<void>((resolve) => {
      release = resolve;
    });
    @Middleware()
    class Before {
      @OnStage(Lifecycle, "before")
      async handle(context: EventContext<string>) {
        contexts.push(context);
        initiallyPresent.push(context.store.has(Identity));
        context.store.set(Identity, context.params!.id!);
        if (++entered === 2) {
          release();
        }
        await bothEntered;
      }
    }
    @Middleware()
    class After {
      @OnStage(Lifecycle, "after")
      async handle(context: EventContext) {
        await Promise.resolve();
        context.result = { stored: context.store.get(Identity), handled: context.result };
      }
    }
    @On("{id}")
    @UseMiddleware(Before, After)
    class Handler {
      async handle(context: EventContext) {
        await Promise.resolve();
        return context.store.get(Identity);
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        lifecycle: Lifecycle,
        handlers: [Handler],
      }),
    )
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        expect(await Promise.all([bus.dispatch("first"), bus.dispatch("second")])).toEqual([
          { stored: "first", handled: "first" },
          { stored: "second", handled: "second" },
        ]);
        expect(initiallyPresent).toEqual([false, false]);
        expect(new Set(contexts.map((context) => context.store)).size).toBe(2);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("gives nested dispatches fresh stores and preserves the parent store after awaiting them", async () => {
    const Identity: InjectionToken<string> = Symbol("Identity");
    const contexts: EventContext[] = [];
    let bus!: EventBus;
    @On("{id}")
    class Handler {
      async handle(context: EventContext): Promise<string[]> {
        contexts.push(context);
        expect(context.store.has(Identity)).toBe(false);
        context.store.set(Identity, context.params!.id!);
        await Promise.resolve();
        if (context.params!.id === "parent") {
          const child = await bus.dispatch("child");
          return [context.store.get(Identity), String(child)];
        }
        return [context.store.get(Identity)];
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        bus = module.get(EventBus);
        expect(await bus.dispatch("parent")).toEqual(["parent", "child"]);
        expect(new Set(contexts.map((context) => context.store)).size).toBe(2);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("does not reuse a failed event's store, even when dispatching the same event object again", async () => {
    const Failed: InjectionToken<boolean> = Symbol("Failed");
    const Empty: InjectionToken<undefined> = Symbol("Empty");
    const contexts: EventContext[] = [];
    const failure = new Error("handler failed");
    let fail = true;
    @On("Query")
    class Handler {
      async handle(context: EventContext) {
        contexts.push(context);
        if (fail) {
          context.store.set(Failed, true);
          await Promise.resolve();
          throw failure;
        }
        expect(context.store.has(Failed)).toBe(false);
        expect(() => context.store.get(Failed)).toThrow(
          "Missing lifecycle-store value: Symbol(Failed)",
        );
        context.store.set(Empty, undefined);
        expect(context.store.has(Empty)).toBe(true);
        return context.store.get(Empty);
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }))
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        await expect(bus.dispatch("Query")).rejects.toBe(failure);
        fail = false;
        expect(await bus.dispatch("Query")).toBeUndefined();
        expect(new Set(contexts.map((context) => context.store)).size).toBe(2);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});

describe("@On declarations", () => {
  it("rejects a second @On on one handler", () => {
    expect(() => {
      @On("chat:room.join")
      @On("chat:room.leave")
      class Twice {
        handle() {}
      }
      return Twice;
    }).toThrow("Twice already has an @On declaration");
  });

  it("reads a handler's event and matcher back, for a name and for a pattern", () => {
    @On("chat:room.join")
    class Joined {
      handle() {}
    }
    @On("chat:room.{id}")
    class Room {
      handle() {}
    }
    expect(eventName(EventModule.getEvent(Joined)!)).toBe("chat:room.join");
    expect(EventModule.getMatcher(Joined)).toEqual({ kind: "text", text: "chat:room.join" });
    expect(eventName(EventModule.getEvent(Room)!)).toBe("chat:room.{id}");
    expect(EventModule.getMatcher(Room)?.kind).toBe("pattern");
  });
});
