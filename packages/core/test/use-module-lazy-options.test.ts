import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import type { ConfigurableModule, ModuleContribution, ModuleGraph } from "../src/contracts.js";
import { metadata } from "../src/extension.js";
import { Module, UseModule, createModuleRuntime, moduleOptions } from "../src/index.js";

describe("lazy module options", () => {
  it("resolves a lazy factory to the same configuration as static options", () => {
    const calls: unknown[][] = [];

    @Module<ConfigurableModule<{ readonly value: string }>>()
    class Target {
      static configure(options: readonly { readonly value: string }[]): ModuleContribution {
        calls.push([...options]);
        return {};
      }
    }

    @Module()
    @UseModule(Target, { useFactory: () => ({ value: "lazy" }) })
    class Root {}

    createModuleRuntime().composer.compose(Root, metadata.snapshot());

    expect(calls).toEqual([[{ value: "lazy" }]]);
  });

  it("injects resolved options from another module, including lazy dependencies", () => {
    const seen: unknown[] = [];

    @Module<ConfigurableModule<{ readonly port: number }>>()
    class Base {
      static configure(_options: readonly { readonly port: number }[]): ModuleContribution {
        return {};
      }
    }

    @Module<ConfigurableModule<{ readonly url: string }>>()
    class Client {
      static configure(options: readonly { readonly url: string }[], _graph: ModuleGraph) {
        seen.push(options[0]);
        return {};
      }
    }

    @Module()
    @UseModule(Base, { useFactory: () => ({ port: 3000 }) })
    @UseModule(Client, {
      inject: [Base],
      useFactory: (baseOptions) => ({
        url: `http://localhost:${baseOptions[0]?.port}`,
      }),
    })
    class Root {}

    createModuleRuntime().composer.compose(Root, metadata.snapshot());

    expect(seen).toEqual([{ url: "http://localhost:3000" }]);
  });

  it("rejects cyclic injects with a named error before configure", () => {
    const calls: string[] = [];

    @Module<ConfigurableModule<{ readonly value: string }>>()
    class A {
      static configure() {
        calls.push("A");
        return {};
      }
    }

    @Module<ConfigurableModule<{ readonly value: string }>>()
    class B {
      static configure() {
        calls.push("B");
        return {};
      }
    }

    @Module()
    @UseModule(A, { inject: [B], useFactory: () => ({ value: "a" }) })
    @UseModule(B, { inject: [A], useFactory: () => ({ value: "b" }) })
    class Root {}

    expect(() => createModuleRuntime().composer.compose(Root, metadata.snapshot())).toThrow(
      "Lazy module option cycle: A -> B -> A",
    );
    expect(calls).toEqual([]);
  });

  it.each([Promise.resolve({ value: "x" }), Effect.succeed({ value: "x" })])(
    "rejects asynchronous factory results with a named TypeError",
    (returned) => {
      @Module<ConfigurableModule<{ readonly value: string }>>()
      class Target {
        static configure() {
          return {};
        }
      }

      @Module()
      @UseModule(Target, { useFactory: () => returned as never })
      class Root {}

      expect(() => createModuleRuntime().composer.compose(Root, metadata.snapshot())).toThrow(
        new TypeError("Root lazy options for Target must return a synchronous value"),
      );
    },
  );

  it("keeps a callable useFactory field in ordinary static options", () => {
    const calls: unknown[][] = [];
    const settings = { label: "static", useFactory: () => "application callback" };

    @Module<ConfigurableModule<typeof settings>>()
    class Target {
      static configure(options: readonly (typeof settings)[]) {
        calls.push([...options]);
        return {};
      }
    }

    @Module()
    @UseModule(Target, settings)
    class Root {}

    createModuleRuntime().composer.compose(Root, metadata.snapshot());

    expect(calls).toEqual([[settings]]);
  });

  it("types lazy factory options for configured modules", () => {
    @Module<ConfigurableModule<{ readonly value: string }>>()
    class Target {
      static configure() {
        return {};
      }
    }

    UseModule(Target, { useFactory: () => ({ value: "ok" }) });
    UseModule(Target, { useFactory: () => ({ value: "ok" }), inject: [] });
  });

  it("supports moduleOptions declaration", () => {
    const calls: unknown[][] = [];
    @Module()
    class Target {
      static readonly moduleOptions = moduleOptions<{ readonly name: string }>();
      static configure(options: readonly { readonly name: string }[]) {
        calls.push([...options]);
        return {};
      }
    }
    @Module()
    @UseModule(Target, { useFactory: () => ({ name: "lazy" }) })
    class Root {}
    createModuleRuntime().composer.compose(Root, metadata.snapshot());
    expect(calls).toEqual([[{ name: "lazy" }]]);
  });

  it("produces the same graph configuration as static options", () => {
    const settings = { value: "same" };
    @Module<ConfigurableModule<{ readonly value: string }>>()
    class Target {
      static configure(options: readonly { readonly value: string }[], graph: ModuleGraph) {
        const use = graph.uses.find(({ module }) => module === Target);
        expect(options[0]).toBe(settings);
        expect(use?.options).toBe(settings);
        expect(use?.visibility).toEqual({ shared: true });
        return {};
      }
    }

    @Module()
    @UseModule(Target, settings, { shared: true })
    class StaticRoot {}

    @Module()
    @UseModule(Target, { useFactory: () => settings }, { shared: true })
    class LazyRoot {}

    const runtime = createModuleRuntime();
    const staticComposition = runtime.composer.compose(StaticRoot, metadata.snapshot());
    const lazyComposition = runtime.composer.compose(LazyRoot, metadata.snapshot());

    expect(lazyComposition.configuration?.get(Target)).toEqual(
      staticComposition.configuration?.get(Target),
    );
  });

  it("names importing and imported modules when a lazy factory throws", () => {
    const failure = new Error("boom");
    @Module<ConfigurableModule<{ readonly value: string }>>()
    class Target {
      static configure() {
        return {};
      }
    }

    @Module()
    @UseModule(Target, {
      useFactory: () => {
        throw failure;
      },
    })
    class Root {}

    expect(() => createModuleRuntime().composer.compose(Root, metadata.snapshot())).toThrow(
      expect.objectContaining({
        message: "Root failed resolving lazy options for Target",
        cause: failure,
      }),
    );
  });

  it("rejects inaccessible injected option modules with a named error", () => {
    @Module<ConfigurableModule<{ readonly value: string }>>()
    class Hidden {
      static configure() {
        return {};
      }
    }

    @Module<ConfigurableModule<{ readonly value: string }>>()
    class Target {
      static configure() {
        return {};
      }
    }

    @Module()
    @UseModule(Target, { inject: [Hidden], useFactory: () => ({ value: "x" }) })
    class Importer {}

    @Module()
    @UseModule(Hidden)
    @UseModule(Importer)
    class Root {}

    expect(() => createModuleRuntime().composer.compose(Root, metadata.snapshot())).toThrow(
      /Importer cannot inject options from inaccessible module: Hidden/,
    );
  });
});
