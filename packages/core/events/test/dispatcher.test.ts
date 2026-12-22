import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, UseLayer, UseModule } from "@efkit/core";
import { Cause, Context, Effect, Exit, Fiber, Schema } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ActionContext, DispatcherContext, EventContext } from "../src/index.js";
import { DispatcherModule } from "../src/dispatcher.module.js";
import {
  Action,
  Dispatcher,
  DispatcherLifecycle,
  Middleware,
  On,
  OnStage,
  UseDispatcher,
  UseEvents,
  EventBus,
} from "../src/index.js";

const Input = Schema.Struct({ id: Schema.FiniteFromString });

describe("Dispatcher", () => {
  it("decodes schema input, returns the handler result, and rejects invalid input", async () => {
    const calls: number[] = [];

    @On("orders:find")
    class FindOrder {
      handle(context: DispatcherContext<typeof Input>) {
        expectTypeOf(context.input.id).toEqualTypeOf<string>();
        expectTypeOf(context.payload.id).toEqualTypeOf<number>();
        calls.push(context.payload.id);
        return { id: context.payload.id };
      }
    }

    @Module()
    @UseDispatcher({ handlers: [{ handler: FindOrder, schema: Input }] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const dispatcher = module.get(Dispatcher);
        const result = dispatcher.dispatch(FindOrder, { id: "42" });
        expectTypeOf(result).toEqualTypeOf<Promise<{ id: number }>>();
        expect(await result).toEqual({ id: 42 });

        const failure = await Effect.runPromiseExit(
          dispatcher.dispatchEffect(FindOrder, { id: "invalid" }),
        );
        expect(Exit.isFailure(failure)).toBe(true);
        if (Exit.isFailure(failure)) {
          expect(Schema.isSchemaError(Cause.squash(failure.cause))).toBe(true);
        }
        expect(calls).toEqual([42]);

        const verifyTypes = () => {
          // @ts-expect-error The schema's encoded ID is a string.
          void dispatcher.dispatch(FindOrder, { id: 42 });
          // @ts-expect-error The handler context must match its registered schema.
          UseDispatcher({ handlers: [{ handler: FindOrder, schema: Schema.String }] });
        };
        void verifyTypes;
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("runs a handler by the event name its @On declares, validating as the class form does", async () => {
    const calls: number[] = [];

    @On("orders:find")
    class FindOrder {
      handle(context: DispatcherContext<typeof Input>) {
        calls.push(context.payload.id);
        return { id: context.payload.id };
      }
    }

    @Module()
    @UseDispatcher({ handlers: [{ handler: FindOrder, schema: Input }] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const dispatcher = module.get(Dispatcher);
        expect(await dispatcher.dispatch("orders:find", { id: "42" })).toEqual({ id: 42 });
        const invalid = await Effect.runPromiseExit(
          dispatcher.dispatchEffect("orders:find", { id: "invalid" }),
        );
        expect(Exit.isFailure(invalid)).toBe(true);
        if (Exit.isFailure(invalid)) {
          expect(Schema.isSchemaError(Cause.squash(invalid.cause))).toBe(true);
        }
        const unknown = await Effect.runPromiseExit(dispatcher.dispatchEffect("orders:none", {}));
        expect(Exit.isFailure(unknown) && String(Cause.squash(unknown.cause))).toContain(
          "No dispatcher handler registered for orders:none",
        );
        expect(calls).toEqual([42]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("rejects one event name declared by two registered handlers at startup", async () => {
    @On("orders:find")
    class First {
      handle(_context: DispatcherContext<typeof Input>) {}
    }

    @On("orders:find")
    class Second {
      handle(_context: DispatcherContext<typeof Input>) {}
    }

    @Module()
    @UseDispatcher({
      handlers: [
        { handler: First, schema: Input },
        { handler: Second, schema: Input },
      ],
    })
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      'Dispatcher event "orders:find" is registered more than once',
    );
  });

  it("runs a registration's custom lifecycle and middleware around validation", async () => {
    const lifecycle = {
      before: ["guard", "validate"],
      after: ["result"],
    } as const;
    const stages: string[] = [];

    @Middleware()
    class Audit {
      @OnStage(lifecycle, "guard")
      guard(context: EventContext) {
        expect(context.payload).toBeUndefined();
        stages.push("guard");
      }

      @OnStage(lifecycle, "validate")
      validate(context: DispatcherContext<typeof Input>) {
        expect(context.payload.id).toBe(7);
        stages.push("validated");
      }

      @OnStage(lifecycle, "result")
      result(context: EventContext) {
        expect(context.result).toBe(7);
        stages.push("result");
      }
    }

    class FindOrder {
      handle(context: DispatcherContext<typeof Input>) {
        stages.push("handle");
        return context.payload.id;
      }
    }

    @Module()
    @UseDispatcher({
      handlers: [{ handler: FindOrder, schema: Input }],
      lifecycle,
      middleware: [Audit],
    })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        expect(await module.get(Dispatcher).dispatch(FindOrder, { id: "7" })).toBe(7);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(stages).toEqual(["guard", "validated", "handle", "result"]);
  });

  it("dispatches handlers registered by separate modules", async () => {
    const FirstLabel = Context.Service<never, string>("test/dispatcher-first-label");
    class First {
      *handle(context: DispatcherContext<typeof Input>) {
        return `${yield* FirstLabel}:${context.payload.id}`;
      }
    }
    class Second {
      handle(context: DispatcherContext<typeof Input>) {
        return context.payload.id * 2;
      }
    }

    @Module()
    @UseLayer(FirstLabel, "owner")
    @UseDispatcher({ handlers: [{ handler: First, schema: Input }] })
    class FirstModule {}
    @Module()
    @UseDispatcher({ handlers: [{ handler: Second, schema: Input }] })
    class SecondModule {}
    @Module()
    @UseModule(FirstModule)
    @UseModule(SecondModule)
    @UseDispatcher({ handlers: [] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const dispatcher = module.get(Dispatcher);
        const first = dispatcher.dispatch(First, { id: "2" });
        expectTypeOf(first).toEqualTypeOf<Promise<string>>();
        expect(await first).toBe("owner:2");
        expect(await dispatcher.dispatch(Second, { id: "3" })).toBe(6);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("isolates validation for registrations sharing one module and lifecycle", async () => {
    class First {
      handle(context: DispatcherContext<typeof Input>) {
        return context.payload.id;
      }
    }
    class Second {
      handle(context: DispatcherContext<typeof Input>) {
        return context.payload.id * 2;
      }
    }
    @On("legacy")
    class Legacy {
      handle(context: EventContext<string>) {
        return context.input;
      }
    }

    @Module()
    @UseDispatcher({ handlers: [{ handler: First, schema: Input }] })
    @UseDispatcher({ handlers: [{ handler: Second, schema: Input }] })
    @UseEvents({ handlers: [Legacy], lifecycle: DispatcherLifecycle })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const dispatcher = module.get(Dispatcher);
        expect(await dispatcher.dispatch(First, { id: "2" })).toBe(2);
        expect(await dispatcher.dispatch(Second, { id: "3" })).toBe(6);
        expect(await module.get(EventBus).dispatch("legacy")).toBe("legacy");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("does not apply the parent's schema to a nested ordinary event", async () => {
    let bus: EventBus;
    @On("nested")
    class Nested {
      handle(context: EventContext<string>) {
        return context.input;
      }
    }
    class Parent {
      *handle(_context: DispatcherContext<typeof Input>) {
        return yield* bus.dispatchEffect("nested");
      }
    }

    @Module()
    @UseDispatcher({ handlers: [{ handler: Parent, schema: Input }] })
    @UseEvents({ handlers: [Nested], lifecycle: DispatcherLifecycle })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        bus = module.get(EventBus);
        expect(await module.get(Dispatcher).dispatch(Parent, { id: "1" })).toBe("nested");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("does not expose a parent's payload before a nested dispatch validates", async () => {
    const lifecycle = { before: ["guard", "validate"], after: [] } as const;
    let dispatcher: Dispatcher;

    @Middleware()
    class Guard {
      @OnStage(lifecycle, "guard")
      guard(context: EventContext) {
        expect(context.payload).toBeUndefined();
      }
    }

    class Child {
      handle(context: DispatcherContext<typeof Input>) {
        return context.payload.id;
      }
    }
    class Parent {
      *handle(_context: DispatcherContext<typeof Input>) {
        return yield* dispatcher.dispatchEffect(Child, { id: "2" });
      }
    }

    @Module()
    @UseDispatcher({
      handlers: [
        { handler: Parent, schema: Input },
        { handler: Child, schema: Input },
      ],
      lifecycle,
      middleware: [Guard],
    })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        dispatcher = module.get(Dispatcher);
        expect(await dispatcher.dispatch(Parent, { id: "1" })).toBe(2);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("interrupts a running Effect and releases its event scope", async () => {
    const started = Promise.withResolvers<void>();
    let released = false;

    class Slow {
      handle(_context: DispatcherContext<typeof Input>) {
        return Effect.acquireRelease(
          Effect.sync(() => started.resolve()),
          () =>
            Effect.sync(() => {
              released = true;
            }),
        ).pipe(Effect.andThen(Effect.never));
      }
    }

    @Module()
    @UseDispatcher({ handlers: [{ handler: Slow, schema: Input }] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const fiber = Effect.runFork(module.get(Dispatcher).dispatchEffect(Slow, { id: "1" }));
        await started.promise;
        await Effect.runPromise(Fiber.interrupt(fiber));
        expect(released).toBe(true);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("drains an accepted fire-and-forget dispatch during shutdown", async () => {
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    let completed = false;

    class Pending {
      async handle(_context: DispatcherContext<typeof Input>) {
        started.resolve();
        await finish.promise;
        completed = true;
      }
    }

    @Module()
    @UseDispatcher({ handlers: [{ handler: Pending, schema: Input }] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        void module.get(Dispatcher).dispatch(Pending, { id: "1" });
        await started.promise;
        setTimeout(() => finish.resolve(), 5);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(completed).toBe(true);
  });

  it("registers a handler marked @Action directly and dispatches it by class and by tag", async () => {
    class FindUser extends Schema.TaggedClass<FindUser>()("FindUser", {
      id: Schema.FiniteFromString,
    }) {}
    const seen: unknown[] = [];

    @Action(FindUser)
    class FindUserAction {
      handle(context: ActionContext<typeof FindUser>) {
        expectTypeOf(context.input.id).toEqualTypeOf<string>();
        seen.push(context.payload);
        return { id: context.payload.id };
      }
    }

    @Module()
    @UseDispatcher({ handlers: [FindUserAction] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const dispatcher = module.get(Dispatcher);
        const byClass = dispatcher.dispatch(FindUserAction, { _tag: "FindUser", id: "3" });
        expectTypeOf(byClass).toEqualTypeOf<Promise<{ id: number }>>();
        expect(await byClass).toEqual({ id: 3 });
        expect(await dispatcher.dispatch("FindUser", { _tag: "FindUser", id: "4" })).toEqual({
          id: 4,
        });
        expect(seen.every((payload) => payload instanceof FindUser)).toBe(true);
        expect(seen).toHaveLength(2);
        const invalid = await Effect.runPromiseExit(
          dispatcher.dispatchEffect("FindUser", { _tag: "FindUser", id: "x" }),
        );
        expect(Exit.isFailure(invalid) && Schema.isSchemaError(Cause.squash(invalid.cause))).toBe(
          true,
        );
        expect(seen).toHaveLength(2);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("rejects a handler that is neither marked @Action nor registered with a schema", () => {
    class Unmarked {
      handle(_context: DispatcherContext<typeof Input>) {}
    }
    expect(() => UseDispatcher({ handlers: [Unmarked] })).toThrow(
      "Unmarked must be marked with @Action() or registered with a schema",
    );
    expect(() => Action(Schema.Struct({ id: Schema.String }))).toThrow("Schema.TaggedClass");
  });

  it("rejects two handlers marked @Action with one tag at startup", async () => {
    class Ping extends Schema.TaggedClass<Ping>()("Ping", {}) {}

    @Action(Ping)
    class First {
      handle(_context: ActionContext<typeof Ping>) {}
    }

    @Action(Ping)
    class Second {
      handle(_context: ActionContext<typeof Ping>) {}
    }

    @Module()
    @UseDispatcher({ handlers: [First, Second] })
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      'Dispatcher event "Ping" is registered more than once',
    );
  });

  it("rejects duplicate handlers and a lifecycle without validation", () => {
    class FindOrder {
      handle(_context: DispatcherContext<typeof Input>) {}
    }
    expect(() =>
      UseDispatcher({
        handlers: [
          { handler: FindOrder, schema: Input },
          { handler: FindOrder, schema: Input },
        ],
      }),
    ).toThrow("registered more than once");
    expect(() =>
      UseDispatcher({
        handlers: [{ handler: FindOrder, schema: Input }],
        lifecycle: { before: [], after: ["validate"] },
      }),
    ).toThrow("before validate");
  });

  it("rejects a second non-shared use of the dispatcher module", async () => {
    @Module()
    @UseModule(DispatcherModule.configure({ handlers: [] }))
    @UseModule(DispatcherModule.configure({ handlers: [] }))
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "DispatcherModule is unique: Root uses it more than once",
    );
  });
});
