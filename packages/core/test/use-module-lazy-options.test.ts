import { Context, Effect } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ModuleConfiguration } from "../src/contracts.js";
import { isConfiguredModule } from "../src/composition/is-configured-module.js";
import { createModuleGraph } from "../src/composition/module-graph.js";
import { resolveModuleOptions } from "../src/composition/resolve-module-options.js";
import { metadata } from "../src/extension.js";
import { Module, UseLayer, UseModule, createModuleRuntime, createToken } from "../src/index.js";
import { canAccessProvider } from "../src/providers/can-access-provider.js";
import { inspectModuleGraph } from "../src/runtime/inspect-module-graph.js";

describe("lazy module options", () => {
  it.each([null, 1, [], { shared: "yes" }, { shared: true, global: true }])(
    "rejects malformed visibility %j",
    (visibility) => {
      @Module()
      class Target {}
      expect(() => UseModule(Target, visibility as never)).toThrow("Invalid module visibility");
    },
  );

  it("inspects pure descriptors without acquiring resources or running hooks", () => {
    const Input = createToken<string>("inspection-resource");
    let acquisitions = 0;
    let hooks = 0;
    let factories = 0;
    @Module()
    class Target {
      static configure(factory: () => { value: string }) {
        return { module: Target, factory };
      }
      onStartupInit() {
        hooks++;
      }
    }
    @Module()
    @UseLayer({
      token: Input,
      useFactory: () => {
        acquisitions++;
        return "value";
      },
    })
    @UseModule(
      Target.configure(() => {
        factories++;
        return { value: "pure" };
      }),
    )
    class Root {}
    const graph = inspectModuleGraph(Root, metadata.snapshot());
    expect(graph.uses.map(({ module }) => module)).toEqual([Target]);
    expect(graph.uses[0]?.options).toEqual({ value: "pure" });
    expect(factories).toBe(1);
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
    let evaluations = 0;
    @Module()
    class Target {
      static configure(name: string) {
        declarations++;
        return {
          module: Target,
          factory: () => {
            evaluations++;
            return { name };
          },
        };
      }
    }
    expectTypeOf<ModuleConfiguration<typeof Target>>().toEqualTypeOf<{ name: string }>();
    const descriptor = Target.configure("reports");
    @Module()
    @UseModule(descriptor)
    class Root {}
    expect(declarations).toBe(1);
    expect(evaluations).toBe(0);
    const definition = createModuleRuntime().composer.compose(Root, metadata.snapshot());
    expect(declarations).toBe(1);
    expect(evaluations).toBe(1);
    expect(definition.configuration?.get(Target)).toEqual([{ name: "reports" }]);
  });

  it("resolves each configured import with the importer's typed dependencies", () => {
    class Service {
      readonly prefix = "service";
    }
    const Name = createToken<string>("config-name");
    const Count = Context.Service<never, number>("config-count");
    const calls: string[] = [];
    const nested = { retained: true };

    @Module()
    class Target {
      static configure(
        factory: (
          service: Service,
          name: string,
          count: number,
        ) => {
          label: string;
          nested: typeof nested;
        },
        inject: readonly [typeof Service, typeof Name, typeof Count],
      ) {
        return { module: Target, factory, inject };
      }
    }

    const descriptor = Target.configure(
      (service, name, count) => {
        const label: string = `${service.prefix}:${name}:${count}`;
        calls.push(label);
        return { label, nested };
      },
      [Service, Name, Count],
    );

    @Module()
    @UseModule(descriptor)
    @UseModule(descriptor)
    class First {}

    @Module()
    @UseModule(descriptor, { shared: true })
    class Second {}

    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}

    expect(calls).toEqual([]);
    const { graph } = createModuleGraph(Root, metadata.snapshot());
    const stored = graph.uses.find((use) => use.module === Target)?.options;
    expect(isConfiguredModule(stored)).toBe(true);
    if (!isConfiguredModule(stored)) {
      throw new Error("Missing configured descriptor");
    }
    expect(Object.isFrozen(stored.inject)).toBe(true);
    const service = new Service();
    const resolved = resolveModuleOptions(graph, [], (owner, token) => {
      if (token === Service) {
        return service;
      }
      if (token === Name) {
        return owner.name;
      }
      if (token === Count) {
        return 7;
      }
      throw new Error("unexpected token");
    });
    const entries = resolved.configs.get(Target)!.registrations;
    expect(calls).toEqual(["service:First:7", "service:First:7", "service:Second:7"]);
    expect(entries.map(({ owner }) => owner)).toEqual([First, First, Second]);
    expect(entries[2]?.visibility).toEqual({ shared: true });
    expect(entries[0]?.options).toBe(
      resolved.graph.uses.find((use) => use.module === Target)?.options,
    );
    expect((entries[0]!.options as { nested: typeof nested }).nested).toBe(nested);
    expect(Object.isFrozen(entries[0]?.options)).toBe(true);
  });

  it("names a failed scoped token read without invoking the factory", () => {
    const Hidden = createToken<string>("hidden-config");
    const failure = new Error("not visible");
    let calls = 0;
    @Module()
    @UseLayer(Hidden, "private")
    class HiddenOwner {}
    @Module()
    class Target {
      static configure(
        factory: (value: string) => { value: string },
        inject: readonly [typeof Hidden],
      ) {
        return { module: Target, factory, inject };
      }
    }
    @Module()
    @UseModule(
      Target.configure(
        (value) => {
          calls++;
          return { value };
        },
        [Hidden],
      ),
    )
    class Importer {}
    @Module()
    @UseModule(HiddenOwner)
    @UseModule(Importer)
    class Root {}
    const { graph } = createModuleGraph(Root, metadata.snapshot());
    expect(() =>
      resolveModuleOptions(graph, [], (owner) => {
        expect(owner).toBe(Importer);
        if (!canAccessProvider(owner, new Set([HiddenOwner]), graph)) {
          throw failure;
        }
        return "private";
      }),
    ).toThrow(
      expect.objectContaining({
        message: expect.stringMatching(/Importer.*hidden-config.*Target/),
        cause: failure,
      }),
    );
    expect(calls).toBe(0);
  });

  it("reports invalid configured factory results and preserves thrown causes", () => {
    const failure = new Error("factory failed");
    @Module()
    class Target {
      static configure(factory: () => { value: string }) {
        return { module: Target, factory };
      }
    }
    @Module()
    @UseModule(
      Target.configure(() => {
        throw failure;
      }),
    )
    class Broken {}
    @Module()
    @UseModule(Target.configure(() => Promise.resolve({ value: "invalid" }) as never))
    class Async {}
    expect(() => createModuleRuntime().composer.compose(Broken, metadata.snapshot())).toThrow(
      expect.objectContaining({
        message: "Broken failed resolving configuration factory for Target",
        cause: failure,
      }),
    );
    expect(() => createModuleRuntime().composer.compose(Async, metadata.snapshot())).toThrow(
      "Async lazy options for Target must return a synchronous value",
    );
  });

  it("evaluates a dependency-free import once per composition and shares its snapshot", () => {
    let calls = 0;
    const options = { value: "saved" };
    @Module()
    class Target {
      static configure(factory: () => { value: string }) {
        return { module: Target, factory };
      }
    }
    @Module()
    @UseModule(
      Target.configure(() => {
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

  it("rejects service-backed imports in headless composition before invoking the factory", () => {
    const Input = createToken<string>("inspection-input");
    let calls = 0;
    @Module()
    class Target {
      static configure(
        factory: (value: string) => { value: string },
        inject: readonly [typeof Input],
      ) {
        return { module: Target, factory, inject };
      }
    }
    @Module()
    @UseModule(
      Target.configure(
        (value) => {
          calls++;
          return { value };
        },
        [Input],
      ),
    )
    class Root {}
    expect(() => createModuleRuntime().composer.compose(Root, metadata.snapshot())).toThrow(
      /Root failed resolving .*inspection-input.*Target.*zero-dependency factory/,
    );
    expect(calls).toBe(0);
  });

  it("can defer injected options during inspection without deferring pure factories", () => {
    const Input = createToken<string>("inspection-input-deferred");
    let injectedCalls = 0;
    let pureCalls = 0;
    @Module()
    class Target {
      static configure(
        factory: (value: string) => { value: string },
        inject: readonly [typeof Input],
      ) {
        return { module: Target, factory, inject };
      }
    }
    @Module()
    class Pure {
      static configure(factory: () => { value: string }) {
        return { module: Pure, factory };
      }
    }
    @Module()
    @UseModule(
      Target.configure(
        (value) => {
          injectedCalls++;
          return { value };
        },
        [Input],
      ),
    )
    @UseModule(
      Pure.configure(() => {
        pureCalls++;
        return { value: "pure" };
      }),
    )
    class Root {}
    expect(() => inspectModuleGraph(Root, metadata.snapshot())).toThrow(/zero-dependency factory/);
    const graph = inspectModuleGraph(Root, metadata.snapshot(), [], { deferInjected: true });
    expect(graph.uses.find((use) => use.module === Target)).toMatchObject({
      deferred: true,
      options: undefined,
    });
    expect(graph.uses.find((use) => use.module === Pure)?.options).toEqual({ value: "pure" });
    expect(injectedCalls).toBe(0);
    expect(pureCalls).toBe(1);
  });

  const thenable = new Proxy(
    {},
    {
      has: (target, key) => key === "then" || Reflect.has(target, key),
      get: (target, key) => (key === "then" ? () => {} : Reflect.get(target, key)),
    },
  );
  it.each([Promise.resolve({ value: "x" }), Effect.succeed({ value: "x" }), thenable])(
    "rejects asynchronous configured factory results with a named TypeError",
    (returned) => {
      @Module()
      class Target {
        static configure(factory: () => { value: string }) {
          return { module: Target, factory };
        }
      }
      @Module()
      @UseModule(Target.configure(() => returned as never))
      class Root {}
      expect(() => createModuleRuntime().composer.compose(Root, metadata.snapshot())).toThrow(
        new TypeError("Root lazy options for Target must return a synchronous value"),
      );
    },
  );

  it("retains a callable useFactory field as an ordinary option value", () => {
    const settings = { label: "static", useFactory: () => "application callback" };
    @Module()
    class Target {
      static configure(factory: () => typeof settings) {
        return { module: Target, factory };
      }
    }
    @Module()
    @UseModule(Target.configure(() => settings), { shared: true })
    class Root {}
    const result = createModuleRuntime().composer.compose(Root, metadata.snapshot());
    const value = result.configuration?.get(Target)?.[0] as typeof settings;
    expect(value).toEqual(settings);
    expect(value.useFactory).toBe(settings.useFactory);
    expect(result.graph.uses[0]?.options).toBe(value);
    expect(result.graph.uses[0]?.visibility).toEqual({ shared: true });
  });
});
