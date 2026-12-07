import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import type { EventContext, EventLifecycle } from "../src/index.js";
import { EventBus, EventModule, Middleware, On, OnStage, UseMiddleware } from "../src/index.js";

describe("middleware attachment parameters", () => {
  it("keeps different handler parameters isolated across concurrent dispatches on one instance", async () => {
    const Lifecycle = {
      before: ["validate"],
      after: ["response"],
    } as const satisfies EventLifecycle;
    let instances = 0;
    const Label = Symbol("label");
    const calls: string[] = [];
    interface Options {
      readonly label: string;
    }
    @Middleware()
    class Base {
      @OnStage(Lifecycle, "validate")
      before(context: EventContext, options: Options) {
        return Effect.gen(function* () {
          yield* Effect.yieldNow;
          context.store.set(Label, options.label);
        });
      }
      @OnStage(Lifecycle, "response")
      after(context: EventContext, options: Options) {
        calls.push(`${options.label}:${String(context.result)}`);
      }
    }
    @Middleware()
    class Shared extends Base {
      constructor() {
        super();
        instances++;
      }
    }
    @On("First")
    @UseMiddleware(Shared, { label: "first" })
    class FirstHandler {
      handle(context: EventContext) {
        return context.store.get(Label);
      }
    }
    @On("Second")
    @UseMiddleware(Shared, { label: "second" })
    class SecondHandler {
      handle(context: EventContext) {
        return context.store.get(Label);
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [FirstHandler, SecondHandler],
        lifecycle: Lifecycle,
      }),
    )
    class Root {
      *onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        const results = yield* Effect.all(
          [bus.dispatchEffect("First"), bus.dispatchEffect("Second")],
          {
            concurrency: "unbounded",
          },
        );
        expect(results).toEqual(["first", "second"]);
        expect(yield* Effect.promise(() => bus.dispatch("First"))).toBe("first");
        expect(calls.sort()).toEqual(["first:first", "first:first", "second:second"]);
        expect(instances).toBe(1);
        // @ts-expect-error Attachment parameters must match the middleware method.
        UseMiddleware(Shared, { label: 123 });
        // @ts-expect-error Parameterized middleware requires its parameters.
        UseMiddleware(Shared);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("passes independent app-wide and module parameters while preserving before/after scope order", async () => {
    const Lifecycle = { before: ["before"], after: ["after"] } as const satisfies EventLifecycle;
    const calls: string[] = [];
    interface Options {
      readonly label: string;
    }
    @Middleware()
    class Global {
      @OnStage(Lifecycle, "before")
      before(_context: EventContext, options: Options) {
        calls.push(`${options.label}:before`);
      }
      @OnStage(Lifecycle, "after")
      after(_context: EventContext, options: Options) {
        calls.push(`${options.label}:after`);
      }
    }
    @Middleware()
    class Local extends Global {
      constructor() {
        super();
      }
    }
    @On("Query")
    class Handler {
      handle() {
        calls.push("handle");
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: Lifecycle,
        middleware: [{ middleware: Local, parameters: { label: "module" } }],
      }),
    )
    class Feature {
      async onApplicationExecute(module: ModuleContext) {
        await module.get(EventBus).dispatch("Query");
        expect(calls).toEqual([
          "global:before",
          "module:before",
          "handle",
          "module:after",
          "global:after",
        ]);
      }
    }
    @Module()
    @UseModule(Feature)
    class Root {}
    await Effect.runPromise(
      createApplication(Root, {
        events: { middleware: [{ middleware: Global, parameters: { label: "global" } }] },
      }),
    );
  });

  it("preserves the original single-argument invocation of parameterless middleware", async () => {
    const Lifecycle = { before: ["before"], after: [] } as const satisfies EventLifecycle;
    @Middleware()
    class Observe {
      @OnStage(Lifecycle, "before")
      before(_context: EventContext) {
        expect(arguments).toHaveLength(1);
      }
    }
    @On("Query")
    @UseMiddleware(Observe)
    class Handler {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: Lifecycle,
      }),
    )
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        await module.get(EventBus).dispatch("Query");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});
