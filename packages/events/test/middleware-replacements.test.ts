import { bootstrap } from "@effex/app/host";
import { Module, UseModule } from "@effex/core";
import { describe, expect, it } from "vitest";
import type { EventContext, EventLifecycle } from "../src/index.js";
import { EventBus, EventModule, Middleware, On, OnStage, UseMiddleware } from "../src/index.js";

const Lifecycle = { before: ["before"], after: ["after"] } as const satisfies EventLifecycle;

describe("middleware replacement", () => {
  it("replaces every matching handler attachment globally in its original position", async () => {
    const calls: string[] = [];
    @Middleware()
    class Original {
      constructor() {
        throw new Error("replaced middleware must not be constructed");
      }
      @OnStage(Lifecycle, "before")
      before() {}
    }
    @Middleware()
    class Custom {
      @OnStage(Lifecycle, "before")
      before(_context: EventContext, options: { label: string }) {
        calls.push(options.label);
      }
      @OnStage(Lifecycle, "after")
      after(_context: EventContext, options: { label: string }) {
        calls.push(`${options.label}:after`);
      }
    }
    @Middleware()
    class Surround {
      @OnStage(Lifecycle, "before")
      before() {
        calls.push("surround");
      }
      @OnStage(Lifecycle, "after")
      after() {
        calls.push("surround:after");
      }
    }
    @On("First")
    @UseMiddleware(Surround)
    @UseMiddleware(Original, undefined, { id: "slot" })
    class FirstHandler {
      handle() {
        calls.push("handle");
      }
    }
    @On("Second")
    @UseMiddleware(Original, undefined, { id: "slot" })
    class SecondHandler {
      handle() {
        calls.push("second");
      }
    }
    @Module()
    @UseModule(
      EventModule.configure(() => ({
        handlers: [FirstHandler, SecondHandler],
        lifecycle: Lifecycle,
      })),
    )
    class Feature {}
    @Module()
    @UseModule(
      EventModule.configure(() => ({
        middleware: [
          {
            middleware: Custom,
            parameters: { label: "custom" },
            id: "slot",
            replace: true,
            scope: "global",
          },
        ],
      })),
    )
    @UseModule(Feature)
    class Root {}
    const app = await bootstrap(Root);
    try {
      await app.get(EventBus).dispatch("First");
      await app.get(EventBus).dispatch("Second");
      expect(calls).toEqual([
        "surround",
        "custom",
        "handle",
        "surround:after",
        "custom:after",
        "custom",
        "second",
        "custom:after",
      ]);
    } finally {
      await app.shutdown();
    }
  });

  it("replaces a global attachment only for the selected handler", async () => {
    const calls: string[] = [];
    @Middleware()
    class Original {
      @OnStage(Lifecycle, "before")
      before() {
        calls.push("original");
      }
    }
    @Middleware()
    class Custom {
      @OnStage(Lifecycle, "before")
      before() {
        expect(arguments).toHaveLength(1);
        calls.push("custom");
      }
    }
    @On("First")
    @UseMiddleware(Custom, undefined, { id: "slot", replace: true })
    class FirstHandler {
      handle() {}
    }
    @On("Second")
    class SecondHandler {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure(() => ({
        handlers: [FirstHandler, SecondHandler],
        lifecycle: Lifecycle,
        middleware: [{ middleware: Original, id: "slot", scope: "global" }],
      })),
    )
    class Root {}
    const app = await bootstrap(Root);
    try {
      await app.get(EventBus).dispatch("First");
      await app.get(EventBus).dispatch("Second");
      expect(calls).toEqual(["custom", "original"]);
    } finally {
      await app.shutdown();
    }
  });

  it("limits module-local replacement to handlers owned by that module", async () => {
    const calls: string[] = [];
    @Middleware()
    class Original {
      @OnStage(Lifecycle, "before")
      before() {
        calls.push("original");
      }
    }
    @Middleware()
    class Custom {
      @OnStage(Lifecycle, "before")
      before() {
        calls.push("custom");
      }
    }
    @On("First")
    @UseMiddleware(Original, undefined, { id: "slot" })
    class FirstHandler {
      handle() {}
    }
    @On("Second")
    @UseMiddleware(Original, undefined, { id: "slot" })
    class SecondHandler {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure(() => ({
        handlers: [FirstHandler],
        lifecycle: Lifecycle,
        middleware: [{ middleware: Custom, id: "slot", replace: true }],
      })),
    )
    class FirstModule {}
    @Module()
    @UseModule(EventModule.configure(() => ({ handlers: [SecondHandler], lifecycle: Lifecycle })))
    class SecondModule {}
    @Module()
    @UseModule(FirstModule)
    @UseModule(SecondModule)
    class Root {}
    const app = await bootstrap(Root);
    try {
      await app.get(EventBus).dispatch("First");
      await app.get(EventBus).dispatch("Second");
      expect(calls).toEqual(["custom", "original"]);
    } finally {
      await app.shutdown();
    }
  });

  it("rejects missing targets, duplicate IDs and conflicting replacements", async () => {
    @Middleware()
    class First {
      @OnStage(Lifecycle, "before")
      before() {}
    }
    @Middleware()
    class Second {
      @OnStage(Lifecycle, "before")
      before() {}
    }
    @On("event")
    @UseMiddleware(First, undefined, { id: "slot" })
    class Handler {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure(() => ({
        handlers: [Handler],
        lifecycle: Lifecycle,
        middleware: [{ middleware: Second, id: "missing", replace: true, scope: "global" }],
      })),
    )
    class Missing {}
    await expect(bootstrap(Missing)).rejects.toThrow(
      'Middleware replacement "missing" has no target',
    );

    @On("duplicate")
    @UseMiddleware(First, undefined, { id: "slot" })
    @UseMiddleware(Second, undefined, { id: "slot" })
    class Duplicate {
      handle() {}
    }
    @Module()
    @UseModule(EventModule.configure(() => ({ handlers: [Duplicate], lifecycle: Lifecycle })))
    class DuplicateRoot {}
    await expect(bootstrap(DuplicateRoot)).rejects.toThrow('Duplicate middleware id "slot"');

    @On("conflict")
    @UseMiddleware(First, undefined, { id: "slot" })
    @UseMiddleware(Second, undefined, { id: "slot", replace: true })
    class Conflict {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure(() => ({
        handlers: [Conflict],
        lifecycle: Lifecycle,
        middleware: [{ middleware: Second, id: "slot", replace: true, scope: "global" }],
      })),
    )
    class ConflictRoot {}
    await expect(bootstrap(ConflictRoot)).rejects.toThrow(
      'Conflicting middleware replacements for "slot"',
    );
  });

  it("rejects a replacement that does not implement the target lifecycle", async () => {
    const OtherLifecycle = { before: ["before"], after: [] } as const satisfies EventLifecycle;
    @Middleware()
    class Original {
      @OnStage(Lifecycle, "before")
      before() {}
    }
    @Middleware()
    class WrongLifecycle {
      @OnStage(OtherLifecycle, "before")
      before() {}
    }
    @On("event")
    @UseMiddleware(Original, undefined, { id: "slot" })
    @UseMiddleware(WrongLifecycle, undefined, { id: "slot", replace: true })
    class Handler {
      handle() {}
    }
    @Module()
    @UseModule(EventModule.configure(() => ({ handlers: [Handler], lifecycle: Lifecycle })))
    @UseModule(EventModule.configure(() => ({ lifecycle: OtherLifecycle })))
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow('Middleware replacement "slot" has no hooks');
  });

  it("rejects a replacement that duplicates a class in the target scope", async () => {
    @Middleware()
    class Original {
      @OnStage(Lifecycle, "before")
      before() {}
    }
    @Middleware()
    class Custom {
      @OnStage(Lifecycle, "before")
      before() {}
    }
    @On("event")
    class Handler {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure(() => ({
        handlers: [Handler],
        lifecycle: Lifecycle,
        middleware: [
          { middleware: Original, id: "slot" },
          Custom,
          { middleware: Custom, id: "slot", replace: true },
        ],
      })),
    )
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("registered more than once in the same scope");
  });

  it("validates ID options without confusing them with middleware parameters", () => {
    @Middleware()
    class Parameterized {
      @OnStage(Lifecycle, "before")
      before(_context: EventContext, _options: { id: string }) {}
    }
    @Middleware()
    class Plain {
      @OnStage(Lifecycle, "before")
      before() {}
    }
    class Handler {
      handle() {}
    }
    UseMiddleware(Parameterized, { id: "parameter" })(Handler);
    expect(EventModule.getMiddleware(Handler)[0]).toMatchObject({
      parameters: { id: "parameter" },
    });
    expect(() => UseMiddleware(Plain, undefined, { id: "" })).toThrow("non-empty");
    // @ts-expect-error Replacement requires an ID.
    expect(() => UseMiddleware(Plain, undefined, { replace: true })).toThrow("requires an id");
    // @ts-expect-error One ID cannot identify a batch.
    expect(() => UseMiddleware(Plain, Plain, { id: "slot" })).toThrow("exactly one class");
    // @ts-expect-error Middleware parameters retain their declared type.
    UseMiddleware(Parameterized, { id: 1 }, { id: "slot" });
  });
});
