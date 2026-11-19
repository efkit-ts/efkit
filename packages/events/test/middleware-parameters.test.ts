import { bootstrap } from "@effex/app/host";
import { Module, UseModule } from "@effex/core";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { EventBus, EventModule, Middleware, On, OnStage, UseMiddleware } from "../src/index.js";
import type { EventContext, EventLifecycle } from "../src/index.js";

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
    class First {}
    class Second {}
    @On(First)
    @UseMiddleware(Shared, { label: "first" })
    class FirstHandler {
      handle(context: EventContext) {
        return context.store.get(Label);
      }
    }
    @On(Second)
    @UseMiddleware(Shared, { label: "second" })
    class SecondHandler {
      handle(context: EventContext) {
        return context.store.get(Label);
      }
    }
    @Module()
    @UseModule(EventModule, {
      handlers: [FirstHandler, SecondHandler],
      lifecycle: Lifecycle,
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const bus = app.get(EventBus);
      expect(
        await Effect.runPromise(
          Effect.all([bus.dispatchEffect(new First()), bus.dispatchEffect(new Second())], {
            concurrency: "unbounded",
          }),
        ),
      ).toEqual(["first", "second"]);
      await expect(bus.dispatch(new First())).resolves.toBe("first");
      expect(calls.sort()).toEqual(["first:first", "first:first", "second:second"]);
      expect(instances).toBe(1);
      // @ts-expect-error Attachment parameters must match the middleware method.
      UseMiddleware(Shared, { label: 123 });
      // @ts-expect-error Parameterized middleware requires its parameters.
      UseMiddleware(Shared);
    } finally {
      await app.shutdown();
    }
  });

  it("passes independent global and module parameters while preserving before/after scope order", async () => {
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
    class Query {}
    @On(Query)
    class Handler {
      handle() {
        calls.push("handle");
      }
    }
    @Module()
    @UseMiddleware(Local, { label: "module" })
    @UseModule(EventModule, {
      handlers: [Handler],
      lifecycle: Lifecycle,
    })
    class Feature {}
    @Module()
    @UseMiddleware(Global, { label: "global" }, { scope: "global" })
    @UseModule(Feature)
    class Root {}
    const app = await bootstrap(Root);
    try {
      await app.get(EventBus).dispatch(new Query());
      expect(calls).toEqual([
        "global:before",
        "module:before",
        "handle",
        "module:after",
        "global:after",
      ]);
      expect(EventModule.getMiddleware(Feature)).toMatchObject([
        { middleware: Local, parameters: { label: "module" }, scope: "local" },
      ]);
    } finally {
      await app.shutdown();
    }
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
    class Query {}
    @On(Query)
    @UseMiddleware(Observe)
    class Handler {
      handle() {}
    }
    @Module()
    @UseModule(EventModule, {
      handlers: [Handler],
      lifecycle: Lifecycle,
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      await app.get(EventBus).dispatch(new Query());
    } finally {
      await app.shutdown();
    }
  });
});
