import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { Effect } from "effect";
import { expect, it } from "vitest";
import type { EventContext, EventLifecycle } from "../src/index.js";
import {
  EventBus,
  EventModule,
  EventPriority,
  Middleware,
  On,
  OnStage,
  UseMiddleware,
} from "../src/index.js";

it("evaluates higher-priority events first, prepends within a priority, and preserves ambiguity checks", async () => {
  const seen: string[] = [];
  @On("input", { priority: 10 })
  class High {
    handle() {
      seen.push("high");
      return "high";
    }
  }
  @On("input", { priority: 5 })
  class Mid {
    handle() {
      seen.push("mid");
      return "mid";
    }
  }
  @On("input")
  class Low {
    handle() {
      throw new Error("Lower priority must not run");
    }
  }
  @Module()
  @UseModule(EventModule.configure({ handlers: [Low, Mid, High] }))
  class Root {
    async onApplicationExecute(module: ModuleContext) {
      expect(await module.get(EventBus).dispatch("input")).toBe("high");
      expect(seen).toEqual(["high"]);
    }
  }
  await Effect.runPromise(createApplication(Root));

  @On("equal", { prepend: true })
  class First {
    handle() {}
  }
  @On("equal")
  class Second {
    handle() {}
  }
  @Module()
  @UseModule(EventModule.configure({ handlers: [First, Second] }))
  class Ambiguous {
    async onApplicationExecute(module: ModuleContext) {
      await expect(module.get(EventBus).dispatch("equal")).rejects.toThrow(
        "Multiple handlers match",
      );
    }
  }
  await Effect.runPromise(createApplication(Ambiguous));
});

it("orders hooks within a stage across scopes without changing the stage order or result", async () => {
  const Lifecycle = {
    before: ["validate"],
    after: ["result", "response"],
  } as const satisfies EventLifecycle;
  const seen: string[] = [];
  @Middleware()
  class Global {
    @OnStage(Lifecycle, "validate", { priority: -100 })
    late() {
      seen.push("validate:late");
    }
    @OnStage(Lifecycle, "result")
    transform(context: EventContext) {
      context.result = `${String(context.result)}!`;
      seen.push("result");
    }
  }
  @Middleware()
  class Local {
    @OnStage(Lifecycle, "validate")
    end() {
      seen.push("validate:end");
    }
    @OnStage(Lifecycle, "validate", { prepend: true })
    begin() {
      seen.push("validate:begin");
    }
    @OnStage(Lifecycle, "response", { priority: EventPriority.LAST })
    last(context: EventContext) {
      expect(context.result).toBe("ok!");
      seen.push("response:last");
    }
  }
  @On("message")
  @UseMiddleware(Local)
  class Handler {
    handle() {
      seen.push("handle");
      return "ok";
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
    async onApplicationExecute(module: ModuleContext) {
      expect(await module.get(EventBus).dispatch("message")).toBe("ok!");
      expect(seen).toEqual([
        "validate:begin",
        "validate:end",
        "validate:late",
        "handle",
        "result",
        "response:last",
      ]);
    }
  }
  await Effect.runPromise(createApplication(Root, { events: { middleware: [Global] } }));
});

it("selects hooks by lifecycle identity even when lifecycles have identical stage names", async () => {
  const FirstLifecycle = {
    before: ["validate"],
    after: ["result"],
  } as const satisfies EventLifecycle;
  const SecondLifecycle = {
    before: ["validate"],
    after: ["result"],
  } as const satisfies EventLifecycle;
  const seen: string[] = [];
  @Middleware()
  class Shared {
    @OnStage(FirstLifecycle, "validate")
    first() {
      seen.push("first");
    }
    @OnStage(SecondLifecycle, "validate")
    second() {
      seen.push("second");
    }
    @OnStage(FirstLifecycle, "result")
    @OnStage(SecondLifecycle, "result")
    finish(context: EventContext) {
      context.result = `${String(context.result)}!`;
    }
  }
  @On("first")
  @UseMiddleware(Shared)
  class First {
    handle() {
      return "first";
    }
  }
  @On("second")
  @UseMiddleware(Shared)
  class Second {
    handle() {
      return "second";
    }
  }
  @Module()
  @UseModule(EventModule.configure({ handlers: [First], lifecycle: FirstLifecycle }))
  @UseModule(EventModule.configure({ handlers: [Second], lifecycle: SecondLifecycle }))
  class Root {
    async onApplicationExecute(module: ModuleContext) {
      expect(await module.get(EventBus).dispatch("first")).toBe("first!");
      expect(await module.get(EventBus).dispatch("second")).toBe("second!");
      expect(seen).toEqual(["first", "second"]);
    }
  }
  @Module()
  @UseModule(EventModule.configure({ handlers: [First], lifecycle: FirstLifecycle }))
  class FirstOnly {
    async onApplicationExecute(module: ModuleContext) {
      expect(await module.get(EventBus).dispatch("first")).toBe("first!");
      expect(seen).toEqual(["first"]);
    }
  }
  await Effect.runPromise(createApplication(FirstOnly));
  seen.length = 0;
  await Effect.runPromise(createApplication(Root));
});

it("rejects stage bindings to an unregistered copy of a lifecycle", async () => {
  const Lifecycle = { before: ["validate"], after: [] } as const satisfies EventLifecycle;
  const Copy = { ...Lifecycle } as const satisfies EventLifecycle;
  @Middleware()
  class WrongIdentity {
    @OnStage(Copy, "validate")
    before() {}
  }
  @On("message")
  @UseMiddleware(WrongIdentity)
  class Handler {
    handle() {}
  }
  @Module()
  @UseModule(EventModule.configure({ handlers: [Handler], lifecycle: Lifecycle }))
  class Root {}
  await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
    "Unknown middleware stage",
  );
});

it("requires a lifecycle and restricts stages to its literal before and after tuples", () => {
  const Lifecycle = {
    before: ["validate"],
    after: ["result"],
  } as const satisfies EventLifecycle;
  expect(() => OnStage(Lifecycle, "validate")).not.toThrow();
  expect(() => OnStage(Lifecycle, "result")).not.toThrow();
  // @ts-expect-error Stage names cannot widen the lifecycle's declared tuple literals.
  expect(() => OnStage(Lifecycle, "response")).toThrow("Unknown middleware stage");
  // @ts-expect-error The legacy string-only overload is intentionally unavailable.
  expect(() => OnStage("validate")).toThrow("Unknown middleware stage");
});
