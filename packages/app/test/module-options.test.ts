import type {
  ApplicationHookContext,
  LazyOptions,
  ModuleClass,
  ModuleLifecycle,
} from "@efkit/core/contracts";
import { createToken, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createApplication } from "../src/index.js";

class Settings {
  url = "memory:";
}

interface Configurable<T> extends ModuleLifecycle<T> {
  configure(options: LazyOptions<T>): { readonly module: ModuleClass; readonly options: unknown };
}

/** A module whose options resolve from `LazyOptions` and whose hook records what it received. */
function configurable<T>(name: string, seen: unknown[]): Configurable<T> {
  @Module()
  class Target implements ModuleLifecycle<T> {
    static configure(options: LazyOptions<T>) {
      return { module: Target, options };
    }
    onStartupStart(config: { registrations: readonly { options?: T }[] }) {
      seen.push([name, config.registrations[0]?.options]);
    }
  }
  return Target;
}

describe("module options", () => {
  it("resolves a generator that reads a provider, an async generator and a value", async () => {
    const seen: unknown[] = [];
    const Sync = configurable<{ url: string }>("sync", seen);
    const Async = configurable<{ url: string }>("async", seen);
    const Value = configurable<{ url: string }>("value", seen);
    @Module()
    @UseLayer(Settings)
    @UseModule(
      Sync.configure(function* () {
        return { url: (yield* serviceKey(Settings)).url };
      }),
    )
    @UseModule(
      Async.configure(async function* () {
        const url = (yield* serviceKey(Settings)).url;
        return { url: await Promise.resolve(url.toUpperCase()) };
      }),
    )
    @UseModule(Value.configure({ url: "literal" }))
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(seen).toEqual([
      ["sync", { url: "memory:" }],
      ["async", { url: "MEMORY:" }],
      ["value", { url: "literal" }],
    ]);
  });

  it("resolves configured modules in graph order", async () => {
    const order: string[] = [];
    const First = configurable<{ n: number }>("first", []);
    const Second = configurable<{ n: number }>("second", []);
    @Module()
    @UseLayer(Settings)
    @UseModule(
      First.configure(function* () {
        yield* serviceKey(Settings);
        order.push("first");
        return { n: 1 };
      }),
    )
    @UseModule(
      Second.configure(function* () {
        yield* serviceKey(Settings);
        order.push("second");
        return { n: 2 };
      }),
    )
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(order).toEqual(["first", "second"]);
  });

  it("wraps a failing generator with its original error as the cause", async () => {
    const failure = new Error("options failed");
    @Module()
    class Target {
      static configure(options: LazyOptions<{ n: number }>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        throw failure;
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toMatchObject({
      message: "Root failed resolving configuration factory for Target",
      cause: failure,
    });
  });

  it("rejects an option read of a provider that an init hook declares, before init", async () => {
    const Late = createToken<string>("late-option");
    const calls: string[] = [];
    @Module()
    class Target {
      static configure(options: LazyOptions<{ value: string }>) {
        return { module: Target, options };
      }
      onStartupInit(_config: unknown, context: ApplicationHookContext) {
        calls.push("init");
        context.useLayer(Late, "late");
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        return { value: yield* serviceKey(Late) };
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Root configuration for Target requires pre-init provider Symbol(late-option); a provider declared in an init hook cannot satisfy a pre-init dependency",
    );
    expect(calls).toEqual([]);
  });

  it("resolves values and yields-nothing generators during inspection and defers the rest", () => {
    const Input = createToken<string>("inspection");
    let runs = 0;
    @Module()
    class Target {
      static configure(options: LazyOptions<{ value: string }>) {
        return { module: Target, options };
      }
    }
    @Module()
    class Pure {
      static configure(options: LazyOptions<{ value: string }>) {
        return { module: Pure, options };
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        runs++;
        return { value: yield* serviceKey(Input) };
      }),
    )
    @UseModule(
      Pure.configure(function* () {
        return { value: "pure" };
      }),
    )
    class Root {}
    const graph = inspectModuleGraph(Root, metadata.snapshot(), [], { deferInjected: true });
    expect(graph.uses.find((use) => use.module === Target)).toMatchObject({
      deferred: true,
      options: undefined,
    });
    expect(graph.uses.find((use) => use.module === Pure)?.options).toEqual({ value: "pure" });
    expect(runs).toBe(1);
  });
});
