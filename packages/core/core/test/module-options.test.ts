import { Context, Effect } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ModuleConfiguration, ModuleLifecycle } from "../src/contracts.js";
import type { LazyOptions } from "../src/extension.js";
import { createModuleGraph } from "../src/composition/module-graph.js";
import { resolveModuleOptions } from "../src/composition/resolve-module-options.js";
import { metadata } from "../src/extension.js";
import {
  Module,
  UseLayer,
  UseModule,
  createModuleRuntime,
  createToken,
  serviceKey,
} from "../src/index.js";

interface Options {
  readonly value: string;
}

/** A module whose options come from `LazyOptions`, as every capability module declares them. */
function configurable() {
  @Module()
  class Target implements ModuleLifecycle<Options> {
    static configure(options: LazyOptions<Options>) {
      return { module: Target, options };
    }
  }
  return Target;
}

describe("lazy module options", () => {
  it.each([null, 1, [], { shared: "yes" }, { shared: true, global: true }])(
    "rejects malformed visibility %j",
    (visibility) => {
      @Module()
      class Target {}
      expect(() => UseModule(Target, visibility as never)).toThrow("Invalid module visibility");
    },
  );

  it("rejects the import-level global flag on any importer and keeps validating shared", () => {
    @Module()
    class Target {}
    @Module()
    class Intermediate {}
    @Module()
    class Root {}
    for (const importer of [Intermediate, Root]) {
      // @ts-expect-error Application-wide visibility is a declaration of the imported module.
      expect(() => UseModule(Target, { global: true })(importer)).toThrow(
        'Invalid module visibility: @UseModule takes only { shared }; declare @Module({ visibility: "global" }) on the imported module instead',
      );
      expect(() => UseModule(Target, { shared: true })(importer)).toBeInstanceOf(Function);
      expect(() => UseModule(Target, { shared: 1 } as never)(importer)).toThrow(
        "Invalid module visibility",
      );
    }
  });

  it("requires a class and options for a configured module", () => {
    @Module()
    class Target {}
    expect(() => UseModule({ module: Target } as never)).toThrow(
      "Configured module requires a class and options",
    );
    const options = function* () {
      return { value: "x" };
    };
    const stored = configurable().configure(options);
    expect(stored.module).toBeDefined();
    expect(stored.options).toBe(options);
  });

  it("inspects values and dependency-free generators without acquiring resources or running hooks", () => {
    const Input = createToken<string>("inspection-resource");
    let acquisitions = 0;
    let hooks = 0;
    let generators = 0;
    const Target = configurable();
    @Module()
    class Hooked implements ModuleLifecycle<Options> {
      static configure(options: LazyOptions<Options>) {
        return { module: Hooked, options };
      }
      onStartupInit() {
        hooks++;
      }
    }
    @Module()
    @UseLayer({
      token: Input,
      *use() {
        acquisitions++;
        return "value";
      },
    })
    @UseModule(Target.configure({ value: "value" }))
    @UseModule(
      Hooked.configure(function* () {
        generators++;
        return { value: "generated" };
      }),
    )
    class Root {}
    const graph = inspect(Root);
    expect(graph.uses.map(({ module }) => module)).toEqual([Target, Hooked]);
    expect(graph.uses[0]?.options).toEqual({ value: "value" });
    expect(graph.uses[1]?.options).toEqual({ value: "generated" });
    expect(generators).toBe(1);
    expect(acquisitions).toBe(0);
    expect(hooks).toBe(0);
  });

  it("preserves root registration presence and shares its shallow snapshot", () => {
    const nested = { value: 1 };
    const rootOptions = { nested };
    @Module()
    class Root {}
    const { graph } = createModuleGraph(Root, metadata.snapshot());
    const omitted = resolveModuleOptions(graph, []);
    const supplied = resolveModuleOptions(graph, [undefined, rootOptions]);
    expect(omitted.configs.get(Root)?.registrations).toEqual([]);
    const entries = supplied.configs.get(Root)!.registrations;
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ source: "root", owner: Root, options: undefined });
    expect(entries[1]?.options).not.toBe(rootOptions);
    expect((entries[1]!.options as typeof rootOptions).nested).toBe(nested);
    expect(supplied.configuration.get(Root)).toEqual([entries[1]?.options]);
    expect(supplied.configuration.get(Root)?.[0]).toBe(entries[1]?.options);
    expect(supplied.graph.uses).toEqual([]);
  });

  it("snapshots null-prototype option records", () => {
    const options: { value: string } = Object.assign(Object.create(null), { value: "before" });
    @Module()
    class Root {}
    const { graph } = createModuleGraph(Root, metadata.snapshot());
    const result = resolveModuleOptions(graph, [options]);
    options.value = "after";
    const saved = result.configs.get(Root)?.registrations[0]?.options;
    expect(saved).toEqual({ value: "before" });
    expect(Object.isFrozen(saved)).toBe(true);
    expect(result.configuration.get(Root)?.[0]).toBe(saved);
  });

  it("allows a module-owned configure method to choose its own input", () => {
    let declarations = 0;
    @Module()
    class Target implements ModuleLifecycle<{ name: string }> {
      static configure(name: string) {
        declarations++;
        return { module: Target, options: { name } };
      }
    }
    expectTypeOf<ModuleConfiguration<typeof Target>>().toEqualTypeOf<{ name: string }>();
    const descriptor = Target.configure("reports");
    @Module()
    @UseModule(descriptor)
    class Root {}
    expect(declarations).toBe(1);
    const definition = createModuleRuntime().composer.compose(Root, metadata.snapshot());
    expect(declarations).toBe(1);
    expect(definition.configuration?.get(Target)).toEqual([{ name: "reports" }]);
  });

  it("defers a generator that reads a service, and names the read when deferral is not allowed", () => {
    const Input = createToken<string>("inspection-input-deferred");
    let before = 0;
    let after = 0;
    const Target = configurable();
    @Module()
    class Keyed implements ModuleLifecycle<Options> {
      static key = Context.Service<never, string>("test/module-options/keyed");
      static configure(options: LazyOptions<Options>) {
        return { module: Keyed, options };
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        before++;
        const value = yield* serviceKey(Input);
        after++;
        return { value };
      }),
    )
    @UseModule(
      Keyed.configure(function* () {
        return { value: yield* Keyed.key };
      }),
    )
    class Root {}
    expect(() => inspect(Root)).toThrow(
      "Root failed resolving Symbol(inspection-input-deferred) for Target configuration; inspection requires a value or a generator that yields nothing",
    );
    expect(() => createModuleRuntime().composer.compose(Root, metadata.snapshot())).toThrow(
      "Root failed resolving Symbol(inspection-input-deferred) for Target configuration",
    );
    @Module()
    @UseModule(
      Keyed.configure(function* () {
        return { value: yield* Keyed.key };
      }),
    )
    class KeyedRoot {}
    expect(() => inspect(KeyedRoot)).toThrow(
      "KeyedRoot failed resolving test/module-options/keyed for Keyed configuration",
    );
    const graph = inspect(Root, { deferInjected: true });
    expect(graph.uses.map((use) => use.deferred)).toEqual([true, true]);
    expect(graph.uses.every((use) => use.options === undefined)).toBe(true);
    // Every inspection steps the generator once and stops at its first read.
    expect(before).toBe(3);
    expect(after).toBe(0);
  });

  it("defers an async generator during inspection and rejects it in headless composition", () => {
    const Target = configurable();
    @Module()
    @UseModule(
      Target.configure(async function* () {
        return { value: "async" };
      }),
    )
    class Root {}
    expect(inspect(Root, { deferInjected: true }).uses[0]).toMatchObject({
      deferred: true,
      options: undefined,
    });
    expect(() => createModuleRuntime().composer.compose(Root, metadata.snapshot())).toThrow(
      /Root failed resolving .* for Target configuration; inspection requires/,
    );
  });

  it("reports invalid configured factory results and preserves thrown causes", () => {
    const failure = new Error("factory failed");
    const Target = configurable();
    @Module()
    @UseModule(
      Target.configure(function* () {
        throw failure;
      }),
    )
    class Broken {}
    expect(() => createModuleRuntime().composer.compose(Broken, metadata.snapshot())).toThrow(
      expect.objectContaining({
        message: "Broken failed resolving configuration factory for Target",
        cause: failure,
      }),
    );
  });

  const thenable = new Proxy(
    {},
    {
      has: (target, key) => key === "then" || Reflect.has(target, key),
      get: (target, key) => (key === "then" ? () => {} : Reflect.get(target, key)),
    },
  );
  it.each([Promise.resolve({ value: "x" }), Effect.succeed({ value: "x" }), thenable])(
    "rejects a generator returning %s with a named TypeError",
    (returned) => {
      const Target = configurable();
      @Module()
      @UseModule(
        Target.configure(function* () {
          return returned as never;
        }),
      )
      class Root {}
      expect(() => createModuleRuntime().composer.compose(Root, metadata.snapshot())).toThrow(
        new TypeError("Root lazy options for Target must return a synchronous value"),
      );
    },
  );

  it("evaluates a dependency-free generator once per composition and shares its snapshot", () => {
    let calls = 0;
    const options = { value: "saved" };
    const Target = configurable();
    @Module()
    @UseModule(
      Target.configure(function* () {
        calls++;
        return options;
      }),
    )
    class Root {}
    const runtime = createModuleRuntime();
    const first = runtime.composer.compose(Root, metadata.snapshot());
    const second = runtime.composer.compose(Root, metadata.snapshot());
    expect(calls).toBe(2);
    expect(first.graph.uses[0]?.options).toBe(first.configuration?.get(Target)?.[0]);
    expect(first.graph.uses[0]?.options).not.toBe(options);
    expect(first.graph.uses[0]?.options).not.toBe(second.graph.uses[0]?.options);
  });

  it("retains a callable field as an ordinary option value", () => {
    const settings = { label: "static", apply: () => "application callback" };
    @Module()
    class Target {
      static configure(options: LazyOptions<typeof settings>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseModule(Target.configure(settings), { shared: true })
    class Root {}
    const result = createModuleRuntime().composer.compose(Root, metadata.snapshot());
    const value = result.configuration?.get(Target)?.[0] as typeof settings;
    expect(value).toEqual(settings);
    expect(value.apply).toBe(settings.apply);
  });
});

function inspect(
  root: Parameters<typeof createModuleGraph>[0],
  options: { deferInjected?: boolean } = {},
) {
  const { graph } = createModuleGraph(root, metadata.snapshot());
  return resolveModuleOptions(graph, [], false, options.deferInjected ?? false).graph;
}
