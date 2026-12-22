import type { ModuleContext } from "@efkit/core";
import type { LifecycleStore, Token } from "@efkit/core/contracts";
import type { Duration } from "effect";
import { createApplication } from "@efkit/app";
import { invoke, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Cause, Effect, Fiber } from "effect";
import { describe, expect, it } from "vitest";
import type {
  EventContext,
  EventErrorContext,
  EventLifecycle,
  EventModuleOptions,
  HandlerClass,
} from "../src/index.js";
import {
  EventBus,
  EventModule,
  EventTimeoutError,
  Middleware,
  On,
  OnError,
  OnStage,
} from "../src/index.js";
import { UseEvents } from "../src/index.js";

const elapsed = (start: number) => Date.now() - start;

const contextFactory = (store: LifecycleStore) => ({ input: "slow", store, result: undefined });

/** The `serviceKey` fact the compiler emits for a class and its tokens. */
function facts(target: object, ...tokens: readonly Token[]) {
  Object.defineProperty(target, Symbol.for("efkit:service-dependencies"), {
    value: Object.freeze({ dependencies: () => tokens }),
  });
}

/** Boots one module with these handlers and runs `body` with its bus. */
async function withBus(
  handlers: readonly HandlerClass[],
  options: Omit<EventModuleOptions, "handlers">,
  body: (bus: EventBus) => Promise<void>,
): Promise<void> {
  @Module()
  @UseEvents({ ...options, handlers })
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return body(module.get(EventBus));
    }
  }
  await Effect.runPromise(createApplication(Root));
}

/** Boots one module with these options under an application-wide `events.timeout` and runs `body` with its bus. */
async function withAppTimeout(
  options: Pick<EventModuleOptions, "handlers" | "errorHandlers">,
  timeout: Duration.Input,
  body: (bus: EventBus) => Promise<void>,
): Promise<void> {
  @Module()
  @UseEvents(options as EventModuleOptions)
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return body(module.get(EventBus));
    }
  }
  await Effect.runPromise(createApplication(Root, { events: { timeout } }));
}

describe("application-wide timeout", () => {
  it("bounds a handler that declares no budget of its own", async () => {
    @On("slow")
    class Slow {
      handle() {
        return Effect.never;
      }
    }
    await withAppTimeout({ handlers: [Slow] }, "20 millis", async (bus) => {
      const started = Date.now();
      await expect(bus.dispatch("slow")).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "slow",
        timeout: 20,
      });
      expect(elapsed(started)).toBeLessThan(1000);
    });
  });

  it.each([
    ["an application budget shorter than the handler", "1 second", "10 millis", undefined, 10],
    [
      "an application budget shorter than the handler and caller",
      "20 millis",
      "10 seconds",
      "10 seconds",
      20,
    ],
    ["a caller shortening the handler budget", undefined, "20 millis", 5, 5],
    ["a caller unable to extend the handler budget", undefined, "20 millis", "10 seconds", 20],
  ] as const)(
    "lets the shortest of the application, handler and caller budgets win (%s)",
    async (_name, appTimeout, handlerTimeout, callerTimeout, expected) => {
      @On("budgeted", { timeout: handlerTimeout })
      class Budgeted {
        handle() {
          return Effect.never;
        }
      }
      const run = (bus: EventBus) => {
        const dispatch =
          callerTimeout === undefined
            ? bus.dispatch("budgeted")
            : bus.dispatch("budgeted", { timeout: callerTimeout });
        return expect(dispatch).rejects.toMatchObject({
          _tag: "EventTimeoutError",
          event: "budgeted",
          timeout: expected,
        });
      };
      if (appTimeout === undefined) {
        await withBus([Budgeted], {}, async (bus) => {
          const started = Date.now();
          await run(bus);
          expect(elapsed(started)).toBeLessThan(1000);
        });
      } else {
        await withAppTimeout({ handlers: [Budgeted] }, appTimeout, async (bus) => {
          const started = Date.now();
          await run(bus);
          expect(elapsed(started)).toBeLessThan(1000);
        });
      }
    },
  );

  it("bounds a transport envelope prepared from the bus", async () => {
    @On("unused")
    class Unused {
      handle() {
        return "unused";
      }
    }
    await withAppTimeout({ handlers: [Unused] }, "20 millis", async (bus) => {
      const dispatch = bus.prepareEvent<EventContext<string>>(Symbol("Envelope"), {
        before: [],
        after: [],
        handler: { handle: () => Effect.never },
      });
      await expect(Effect.runPromise(dispatch(contextFactory))).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        timeout: 20,
      });
    });
  });

  it("leaves error handlers unbounded", async () => {
    const failure = new Error("boom");
    const reported: unknown[] = [];
    @On("boom")
    class Failing {
      handle(): Effect.Effect<never, Error> {
        return Effect.fail(failure);
      }
    }
    @OnError(Error)
    class Report {
      *handle(context: EventErrorContext) {
        yield* Effect.sleep("50 millis");
        reported.push(Cause.squash(context.cause));
      }
    }
    await withAppTimeout(
      { handlers: [Failing], errorHandlers: [Report] },
      "20 millis",
      async (bus) => {
        await expect(bus.dispatch("boom")).rejects.toBe(failure);
        expect(reported).toEqual([failure]);
      },
    );
  });

  it("rejects a negative duration at bootstrap", async () => {
    @Module()
    @UseEvents({ handlers: [] })
    class Root {}
    await expect(
      Effect.runPromise(createApplication(Root, { events: { timeout: "-1 millis" } })),
    ).rejects.toThrow("events.timeout must be a non-negative duration");
    // @ts-expect-error events.timeout takes a Duration input
    void (() => createApplication(Root, { events: { timeout: true } }));
  });
});

describe("execution budgets", () => {
  it("interrupts the handler at its budget and finishes its cleanup before the caller sees the timeout", async () => {
    let cleaned = false;
    @On("slow")
    class Slow {
      handle() {
        return Effect.never.pipe(
          Effect.onInterrupt(() =>
            Effect.sync(() => {
              cleaned = true;
            }),
          ),
        );
      }
    }
    await withBus([Slow], {}, async (bus) => {
      const started = Date.now();
      await expect(bus.dispatch("slow", { timeout: "20 millis" })).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "slow",
        timeout: 20,
      });
      expect(elapsed(started)).toBeLessThan(1000);
      expect(cleaned).toBe(true);
    });
  });

  it("runs a middleware stage's scoped finalizer before the timeout is reported", async () => {
    const Lifecycle = { before: ["scope"], after: [] } as const satisfies EventLifecycle;
    const events: string[] = [];
    @Middleware()
    class Scoped {
      @OnStage(Lifecycle, "scope")
      before() {
        return Effect.addFinalizer(() =>
          Effect.sync(() => {
            events.push("finalizer");
          }),
        );
      }
    }
    @On("slow")
    class Slow {
      handle() {
        return Effect.never;
      }
    }
    await withBus([Slow], { lifecycle: Lifecycle, middleware: [Scoped] }, async (bus) => {
      await expect(bus.dispatch("slow", { timeout: "20 millis" })).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "slow",
      });
      expect(events).toEqual(["finalizer"]);
    });
  });

  it("lets a child's shorter budget end a dispatch the parent's budget would allow", async () => {
    let bus: EventBus;
    @On("child")
    class Child {
      handle() {
        return Effect.never;
      }
    }
    @On("parent")
    class Parent {
      *handle() {
        return yield* bus.dispatchEffect("child", { timeout: "20 millis" });
      }
    }
    await withBus([Parent, Child], {}, async (running) => {
      bus = running;
      const started = Date.now();
      await expect(bus.dispatch("parent", { timeout: "1 second" })).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "child",
        timeout: 20,
      });
      expect(elapsed(started)).toBeLessThan(1000);
    });
  });

  it("never lets a child's longer budget extend the parent's", async () => {
    let bus: EventBus;
    @On("child")
    class Child {
      handle() {
        return Effect.never;
      }
    }
    @On("parent")
    class Parent {
      *handle() {
        return yield* bus.dispatchEffect("child", { timeout: "10 seconds" });
      }
    }
    await withBus([Parent, Child], {}, async (running) => {
      bus = running;
      const started = Date.now();
      await expect(bus.dispatch("parent", { timeout: "30 millis" })).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "parent",
        timeout: 30,
      });
      expect(elapsed(started)).toBeLessThan(1000);
    });
  });

  it("honors a budget given to a prepared dispatcher", async () => {
    @On("slow")
    class Slow {
      handle() {
        return Effect.never;
      }
    }
    await withBus([Slow], {}, async (bus) => {
      const prepared = bus.prepareMessageDispatch([Slow as HandlerClass], {
        timeout: "20 millis",
      });
      await expect(Effect.runPromise(prepared("slow", contextFactory))).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "slow",
        timeout: 20,
      });
    });
  });

  it("stops cancellable Promise work through the abort signal", async () => {
    let aborted = false;
    @On("pending")
    class Pending {
      handle() {
        return Effect.tryPromise(
          (signal) =>
            new Promise<never>((_, reject) => {
              signal.addEventListener("abort", () => {
                aborted = true;
                reject(new Error("aborted"));
              });
            }),
        );
      }
    }
    await withBus([Pending], {}, async (bus) => {
      await expect(bus.dispatch("pending", { timeout: "20 millis" })).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "pending",
      });
      expect(aborted).toBe(true);
    });
  });

  it("reports EventTimeoutError to a matching error handler", async () => {
    const reports: unknown[] = [];
    @On("pending")
    class Pending {
      handle() {
        return Effect.never;
      }
    }
    @OnError(EventTimeoutError)
    class TimedOut {
      handle(context: EventErrorContext) {
        reports.push(context.input);
      }
    }
    await withBus([Pending], { errorHandlers: [TimedOut] }, async (bus) => {
      await expect(bus.dispatch("pending", { timeout: "20 millis" })).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "pending",
      });
      expect(reports).toEqual([
        expect.objectContaining({ _tag: "EventTimeoutError", event: "pending", timeout: 20 }),
      ]);
    });
  });

  it("rejects a budget that is not a non-negative duration before the handler runs", async () => {
    let calls = 0;
    @On("quick")
    class Quick {
      handle() {
        calls += 1;
        return "done";
      }
    }
    await withBus([Quick], {}, async (bus) => {
      // Effect normalizes a NaN number to zero, so it must be rejected before it is parsed.
      const invalid: Duration.Input[] = ["-1 millis", Number.NaN, "not a duration" as never];
      for (const timeout of invalid) {
        await expect(bus.dispatch("quick", { timeout })).rejects.toThrow(
          new TypeError("Event dispatch timeout must be a non-negative duration"),
        );
      }
      expect(calls).toBe(0);
    });
  });

  it("installs no deadline for an infinite budget and lets a parent's deadline stand", async () => {
    let bus: EventBus;
    @On("child")
    class Child {
      handle() {
        return Effect.never;
      }
    }
    @On("parent")
    class Parent {
      *handle() {
        return yield* bus.dispatchEffect("child", { timeout: Infinity });
      }
    }
    @On("slow")
    class Slow {
      handle() {
        return Effect.never;
      }
    }
    await withBus([Parent, Child, Slow], {}, async (running) => {
      bus = running;
      let settled = false;
      const fiber = Effect.runFork(
        Effect.onExit(bus.dispatchEffect("slow", { timeout: "Infinity" }), () =>
          Effect.sync(() => {
            settled = true;
          }),
        ),
      );
      await Effect.runPromise(Effect.sleep("60 millis"));
      expect(settled).toBe(false);
      await Effect.runPromise(Fiber.interrupt(fiber));
      expect(settled).toBe(true);
      const started = Date.now();
      await expect(bus.dispatch("parent", { timeout: "30 millis" })).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "parent",
        timeout: 30,
      });
      expect(elapsed(started)).toBeLessThan(1000);
    });
  });

  it("disposes the request value of a timed-out dispatch before the caller and its error handler see it", async () => {
    class Work {
      static count = 0;
      readonly id = ++Work.count;
    }
    class Reader {
      *read() {
        return yield* serviceKey(Work, this);
      }
    }
    facts(Reader, Work);
    const readWork = (reader: Reader) => invoke(() => reader.read());
    const disposed: unknown[] = [];
    const seen: unknown[] = [];
    const reports: number[] = [];
    let bus: EventBus;
    @On("child")
    class Child {
      *handle() {
        seen.push(yield* readWork(yield* serviceKey(Reader, this)));
      }
    }
    facts(Child, Reader);
    @On("slow")
    class Slow {
      *handle(context: EventContext) {
        seen.push(yield* readWork(yield* serviceKey(Reader, this)));
        yield* bus.dispatchOwnedChild("child", [Child as HandlerClass], context, (store) => ({
          input: "child",
          store,
          result: undefined,
        }));
        return yield* Effect.never;
      }
    }
    facts(Slow, Reader);
    @OnError(Error)
    class Report {
      handle() {
        reports.push(disposed.length);
      }
    }
    @Module()
    @UseLayer({
      token: Work,
      lifetime: "request",
      dispose: (value: Work) => {
        disposed.push(value);
      },
      *use() {
        return new Work();
      },
    })
    @UseLayer(Reader)
    @UseModule(EventModule.configure({ handlers: [Slow, Child], errorHandlers: [Report] }))
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        bus = module.get(EventBus);
        await expect(bus.dispatch("slow", { timeout: "20 millis" })).rejects.toMatchObject({
          _tag: "EventTimeoutError",
          event: "slow",
        });
        expect(seen).toHaveLength(2);
        expect(seen[1]).toBe(seen[0]);
        expect(reports).toEqual([1]);
        expect(disposed).toEqual([seen[0]]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});

describe("handler budgets", () => {
  it("applies an @On budget to a dispatch that passes none", async () => {
    @On("rebuild", { timeout: "20 millis" })
    class Rebuild {
      handle() {
        return Effect.never;
      }
    }
    await withBus([Rebuild], {}, async (bus) => {
      const started = Date.now();
      await expect(bus.dispatch("rebuild")).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "rebuild",
        timeout: 20,
      });
      expect(elapsed(started)).toBeLessThan(1000);
    });
  });

  it("counts middleware toward an @On budget", async () => {
    const Lifecycle = { before: ["delay"], after: [] } as const satisfies EventLifecycle;
    let handled = false;
    @Middleware()
    class Delay {
      @OnStage(Lifecycle, "delay")
      delay() {
        return Effect.sleep("50 millis");
      }
    }
    @On("guarded", { timeout: "20 millis" })
    class Guarded {
      handle() {
        handled = true;
        return "done";
      }
    }
    await withBus([Guarded], { lifecycle: Lifecycle, middleware: [Delay] }, async (bus) => {
      await expect(bus.dispatch("guarded")).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "guarded",
        timeout: 20,
      });
      expect(handled).toBe(false);
    });
  });

  it("rejects an @On budget that is not a non-negative duration when declared", () => {
    for (const timeout of ["not a duration", "-1 millis", Number.NaN]) {
      expect(() => On("x", { timeout: timeout as never })).toThrow(
        new TypeError("@On timeout must be a non-negative duration"),
      );
    }
  });

  it("returns the result of a budgeted handler that finishes in time", async () => {
    @On("quick", { timeout: "1 second" })
    class Quick {
      handle() {
        return Effect.as(Effect.sleep("5 millis"), "done");
      }
    }
    await withBus([Quick], {}, async (bus) => {
      await expect(bus.dispatch("quick")).resolves.toBe("done");
      await expect(bus.dispatch("quick", { timeout: "2 seconds" })).resolves.toBe("done");
    });
  });

  it("applies an owned child's own budget and only the selected route's budget for same-shaped patterns", async () => {
    let bus: EventBus;
    @On("child", { timeout: "20 millis" })
    class Child {
      handle() {
        return Effect.never;
      }
    }
    @On("parent")
    class Parent {
      *handle(context: EventContext) {
        return yield* bus.dispatchOwnedChild(
          "child",
          [Child as HandlerClass],
          context,
          (store) => ({ input: "child", store, result: undefined }),
        );
      }
    }
    @On("a:item.{id}", { timeout: "20 millis" })
    class First {
      handle() {
        return Effect.never;
      }
    }
    @On("b:item.{id}", { timeout: "10 seconds" })
    class Second {
      handle() {
        return Effect.never;
      }
    }
    await withBus([Parent, Child, First, Second], {}, async (running) => {
      bus = running;
      await expect(bus.dispatch("parent")).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "child",
        timeout: 20,
      });
      await expect(bus.dispatch("a:item.1")).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "a:item.{id}",
        timeout: 20,
      });
      await expect(bus.dispatch("b:item.1", { timeout: "30 millis" })).rejects.toMatchObject({
        _tag: "EventTimeoutError",
        event: "b:item.{id}",
        timeout: 30,
      });
    });
  });
});
