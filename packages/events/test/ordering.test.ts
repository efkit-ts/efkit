import { bootstrap } from "@effex/app/host";
import { Module, UseModule } from "@effex/core";
import { expect, it } from "vitest";
import { EventBus, EventModule, Middleware, On, OnStage, UseMiddleware } from "../src/index.js";
import type { EventContext, EventLifecycle } from "../src/index.js";

it("evaluates higher-priority events first, prepends within a priority, and preserves ambiguity checks", async () => {
  const seen: string[] = [];
  @On(
    () => {
      seen.push("end");
      return false;
    },
    { priority: 10 },
  )
  class End {
    handle() {}
  }
  @On(
    () => {
      seen.push("begin");
      return false;
    },
    { priority: 10, prepend: true },
  )
  class Begin {
    handle() {}
  }
  @On(
    () => {
      seen.push("selected");
      return true;
    },
    { priority: 5 },
  )
  class Selected {
    handle() {
      return "selected";
    }
  }
  @On(() => {
    throw new Error("Lower priority must not run");
  })
  class Lower {
    handle() {}
  }
  @Module()
  @UseModule(EventModule, { handlers: [End, Begin, Lower, Selected] })
  class Root {}
  const app = await bootstrap(Root);
  try {
    expect(await app.get(EventBus).dispatch("input")).toBe("selected");
    expect(seen).toEqual(["begin", "end", "selected"]);
  } finally {
    await app.shutdown();
  }

  @On("equal", { prepend: true })
  class First {
    handle() {}
  }
  @On("equal")
  class Second {
    handle() {}
  }
  @Module()
  @UseModule(EventModule, { handlers: [First, Second] })
  class Ambiguous {}
  const other = await bootstrap(Ambiguous);
  try {
    await expect(other.get(EventBus).dispatch("equal")).rejects.toThrow("Multiple handlers match");
  } finally {
    await other.shutdown();
  }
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
    @OnStage(Lifecycle, "response", { priority: -Number.MAX_VALUE })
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
  @UseMiddleware(Global, { scope: "global" })
  @UseModule(EventModule, { handlers: [Handler], lifecycle: Lifecycle })
  class Root {}
  const app = await bootstrap(Root);
  try {
    expect(await app.get(EventBus).dispatch("message")).toBe("ok!");
    expect(seen).toEqual([
      "validate:begin",
      "validate:end",
      "validate:late",
      "handle",
      "result",
      "response:last",
    ]);
  } finally {
    await app.shutdown();
  }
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
  @UseModule(EventModule, { handlers: [First], lifecycle: FirstLifecycle })
  @UseModule(EventModule, { handlers: [Second], lifecycle: SecondLifecycle })
  class Root {}
  @Module()
  @UseModule(EventModule, { handlers: [First], lifecycle: FirstLifecycle })
  class FirstOnly {}
  const firstOnly = await bootstrap(FirstOnly);
  try {
    expect(await firstOnly.get(EventBus).dispatch("first")).toBe("first!");
    expect(seen).toEqual(["first"]);
  } finally {
    await firstOnly.shutdown();
  }
  seen.length = 0;
  const app = await bootstrap(Root);
  try {
    expect(await app.get(EventBus).dispatch("first")).toBe("first!");
    expect(await app.get(EventBus).dispatch("second")).toBe("second!");
    expect(seen).toEqual(["first", "second"]);
  } finally {
    await app.shutdown();
  }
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
  @UseModule(EventModule, { handlers: [Handler], lifecycle: Lifecycle })
  class Root {}
  await expect(bootstrap(Root)).rejects.toThrow("Unknown middleware stage");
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
