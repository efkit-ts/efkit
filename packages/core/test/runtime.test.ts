import { Module } from "../src/index.js";
import { describe, expect, expectTypeOf, it } from "vitest";
import { Context, Effect } from "effect";
import {
  ProviderModule,
  UseModule,
  createModuleRuntime,
  createToken,
  isConfigurable,
} from "../src/index.js";
import { LifecycleRunner, LifecycleStore } from "../src/contracts.js";
import { metadata, MetadataRegistry } from "../src/extension.js";
import type { MetadataKey } from "../src/extension.js";
import type {
  LifecycleContext,
  LifecycleDefinition,
  ModuleClass,
  ModuleGraph,
  ModuleOptions,
  ModuleVisibility,
} from "../src/types/core.js";
import type { ConfigurableModule } from "../src/index.js";
import type { ConfigurableModule as ExtensionConfigurableModule } from "../src/extension.js";
import type { ConfigurableModule as ContractConfigurableModule } from "../src/contracts.js";

describe("core without an application host", () => {
  it("compiles hook definitions once without caching invocation contexts or results", async () => {
    let resolutions = 0;
    let calls = 0;
    const stores = new Set<LifecycleStore>();
    const runner = createModuleRuntime().lifecycle;
    const execute = runner.compile<LifecycleContext>({
      name: "compiled",
      stages: [
        {
          name: "handle",
          captureResult: true,
          get hooks() {
            resolutions++;
            return [
              (context: LifecycleContext) => {
                stores.add(context.store);
                return ++calls;
              },
            ];
          },
        },
      ],
    });
    expect(resolutions).toBe(1);
    expect(calls).toBe(0);
    const program = execute((store) => ({ store, result: undefined }));
    expect(await Effect.runPromise(program)).toBe(1);
    expect(await Effect.runPromise(program)).toBe(2);
    expect(resolutions).toBe(1);
    expect(stores.size).toBe(2);
  });

  it("preserves Promise-only lifecycle runner adapters when compiling", async () => {
    class LegacyRunner extends LifecycleRunner {
      calls = 0;

      run<C extends LifecycleContext>(definition: LifecycleDefinition<C>): Promise<unknown> {
        this.calls++;
        return Promise.resolve(definition.context(new LifecycleStore()).result);
      }
    }
    const runner = new LegacyRunner();
    const execute = runner.compile<LifecycleContext>({ name: "legacy", stages: [] });
    const program = execute((store) => ({ store, result: 42 }));
    expect(runner.calls).toBe(0);
    expect(await Effect.runPromise(program)).toBe(42);
    expect(await Effect.runPromise(program)).toBe(42);
    expect(runner.calls).toBe(2);
  });

  it("detects and narrows modules with a callable static configure method", () => {
    class Configured {
      static configure() {
        return {};
      }
    }
    class Inherited extends Configured {}
    class Unconfigured {}
    class NonCallable {}
    Object.defineProperty(NonCallable, "configure", { value: "invalid" });

    const modules: ModuleClass[] = [Configured, Inherited, Unconfigured, NonCallable];
    expect(modules.map(isConfigurable)).toEqual([true, true, false, false]);
    const module = modules[0]!;
    if (isConfigurable(module)) {
      expectTypeOf(module).toExtend<ConfigurableModule>();
      expect(module).toBe(Configured);
    }
  });

  it("rejects a non-callable static configure during composition", () => {
    @Module()
    class Invalid {}
    Object.defineProperty(Invalid, "configure", { value: "invalid" });

    expect(() => createModuleRuntime().composer.compose(Invalid, metadata.snapshot())).toThrow(
      "Invalid.configure must be a function",
    );
  });

  it("checks static configuration while preserving module option inference", () => {
    interface Options {
      readonly name: string;
    }
    @Module<ConfigurableModule<Options>>()
    class Configured {
      static configure(_options: readonly Options[], _graph: ModuleGraph) {
        return {};
      }
    }
    class Optional {
      static configure(_options: readonly (Options | undefined)[], _graph: ModuleGraph) {
        return {};
      }
    }
    // @ts-expect-error Configurable modules must have a static configure method.
    @Module<ConfigurableModule<Options>>()
    class Unconfigured {}
    // @ts-expect-error configure must return a module contribution.
    @Module<ConfigurableModule<Options>>()
    class WrongReturn {
      static configure(_options: readonly Options[], _graph: ModuleGraph) {
        return 42;
      }
    }
    // @ts-expect-error configure must accept the declared module options.
    @Module<ConfigurableModule<Options>>()
    class WrongOptions {
      static configure(_options: readonly { readonly count: number }[], _graph: ModuleGraph) {
        return {};
      }
    }

    expectTypeOf<typeof Configured>().toExtend<ConfigurableModule<Options>>();
    expectTypeOf<typeof Configured>().toExtend<ContractConfigurableModule<Options>>();
    expectTypeOf<typeof Configured>().toExtend<ExtensionConfigurableModule<Options>>();
    expectTypeOf<typeof Configured>().toExtend<ModuleClass>();
    expectTypeOf<typeof Unconfigured>().toExtend<ModuleClass>();
    expectTypeOf<typeof Unconfigured>().not.toExtend<ConfigurableModule<Options>>();
    expectTypeOf<typeof WrongReturn>().not.toExtend<ConfigurableModule<Options>>();
    expectTypeOf<typeof WrongOptions>().not.toExtend<ConfigurableModule<Options>>();
    expectTypeOf<typeof Configured>().not.toExtend<
      ConfigurableModule<{ readonly count: number }>
    >();
    expectTypeOf<{ configure: typeof Configured.configure }>().not.toExtend<
      ConfigurableModule<Options>
    >();
    expectTypeOf<ModuleOptions<typeof Configured>>().toEqualTypeOf<[options: Options]>();
    expectTypeOf<ModuleOptions<typeof Optional>>().toEqualTypeOf<[options?: Options | undefined]>();
    expectTypeOf<ModuleOptions<typeof Unconfigured>>().toEqualTypeOf<[]>();
    expectTypeOf<Parameters<typeof UseModule<typeof Configured>>>().toEqualTypeOf<
      [module: typeof Configured, options: Options, visibility?: ModuleVisibility]
    >();
  });

  it("preserves mixed metadata addition order, frozen views and fork independence", () => {
    const registry = new MetadataRegistry();
    const Many = createToken<readonly string[]>("mixed-metadata");
    const target = {};
    const base = ["base"];
    registry.set(Many, target, base);
    const initial = registry.snapshot();
    registry.add(Many, target, "tail-one");
    const first = registry.get(Many, target);
    expect(Object.isFrozen(first)).toBe(true);
    base.push("external");
    expect(initial.get(Many, target)).toBe(base);
    expect(first).toEqual(["base", "tail-one"]);
    const snapshot = registry.snapshot();
    const fork = registry.fork();
    registry.add(Many, target, "head-one", true);
    registry.add(Many, target, "tail-two");
    registry.add(Many, target, "head-two", true);
    fork.add(Many, target, "fork-tail");
    fork.add(Many, target, "fork-head", true);
    expect(registry.get(Many, target)).toEqual([
      "head-two",
      "head-one",
      "base",
      "tail-one",
      "tail-two",
    ]);
    expect(fork.get(Many, target)).toEqual(["fork-head", "base", "tail-one", "fork-tail"]);
    expect(snapshot.get(Many, target)).toBe(first);
  });

  it("preserves caller services through provider acquisition and scoped cleanup", async () => {
    const Current = Context.Service<never, string>("test/provider-caller");
    const Value = createToken<string>("caller-value");
    const released: string[] = [];
    @Module()
    @UseModule(ProviderModule, {
      provide: [
        {
          token: Value,
          useEffect: () =>
            Effect.acquireRelease(Effect.service(Current), () =>
              Effect.map(Effect.service(Current), (value) => {
                released.push(value);
              }),
            ),
        },
      ],
    })
    class Root {}
    const runtime = createModuleRuntime();
    if (!runtime.resources.openEffect) {
      throw new Error("Expected native resource acquisition");
    }
    const definition = runtime.composer.compose(Root, metadata.snapshot());
    const services = await Effect.runPromise(
      runtime.resources.openEffect(definition).pipe(Effect.provideService(Current, "caller")),
    );
    expect(services.get(Value)).toBe("caller");
    await services.close();
    expect(released).toEqual(["caller"]);
  });

  it("keeps forked metadata and snapshots isolated when shared records are changed", () => {
    const registry = new MetadataRegistry();
    const Value = createToken<string>("shared-value");
    const Added = createToken<string>("fork-value");
    const Many = createToken<readonly string[]>("shared-many");
    const target = {};
    registry.set(Value, target, "original");
    registry.add(Many, target, "original");
    const fork = registry.fork();
    const snapshot = fork.snapshot();
    fork.set(Added, target, "fork");
    fork.add(Many, target, "fork");
    registry.add(Many, target, "parent");
    expect(fork.get(Value, target)).toBe("original");
    expect(fork.get(Many, target)).toEqual(["original", "fork"]);
    expect(registry.get(Many, target)).toEqual(["original", "parent"]);
    expect(snapshot.get(Many, target)).toEqual(["original"]);
    expect(registry.has(Added, target)).toBe(false);
    expect(snapshot.has(Added, target)).toBe(false);
  });

  it("uses typed metadata categories, ordered additions and registration snapshots", () => {
    const registry = new MetadataRegistry();
    const One = createToken<string>("one");
    const Many: MetadataKey<readonly string[]> = createToken<readonly string[]>("many");
    const target = {};
    registry.set(One, target, "original");
    const token = createToken<unknown>("service");
    registry.set(One, token, "provider");
    expect(registry.get(One, token)).toBe("provider");
    registry.add(Many, target, "last");
    const snapshot = registry.snapshot();
    registry.add(Many, target, "first", true);
    expect(snapshot.get(One, target)).toBe("original");
    expect(snapshot.get(Many, target)).toEqual(["last"]);
    expect(registry.get(Many, target)).toEqual(["first", "last"]);
    expect(() => registry.set(One, target, "replacement")).toThrow("already defined");
  });

  it("keeps repeated snapshots current after writes and independent fork updates", () => {
    const registry = new MetadataRegistry();
    const Value = createToken<string | undefined>("snapshot-value");
    const Many = createToken<readonly string[]>("snapshot-many");
    const target = {};
    registry.set(Value, target, undefined);
    const before = [registry.snapshot(), registry.snapshot()];
    const fork = registry.fork();
    registry.add(Many, target, "parent");
    const after = [registry.snapshot(), registry.snapshot()];
    fork.add(Many, target, "fork");
    registry.add(Many, target, "next");
    for (const snapshot of before) {
      expect(snapshot.has(Value, target)).toBe(true);
      expect(snapshot.get(Value, target)).toBeUndefined();
      expect(snapshot.has(Many, target)).toBe(false);
    }
    for (const snapshot of after) {
      expect(snapshot.get(Many, target)).toEqual(["parent"]);
    }
    expect(registry.snapshot().get(Many, target)).toEqual(["parent", "next"]);
    expect(fork.snapshot().get(Many, target)).toEqual(["fork"]);
  });

  it("composes and resolves module resources using only core", async () => {
    const Name = createToken<string>("name");
    const calls: string[] = [];
    @Module()
    @UseModule(ProviderModule, {
      provide: [
        {
          token: Name,
          useFactory: () => {
            calls.push("acquire");
            return "module";
          },
          dispose: () => {
            calls.push("dispose");
          },
        },
      ],
    })
    class Root {}
    const runtime = createModuleRuntime();
    const definition = runtime.composer.compose(Root, metadata.snapshot());
    expect(calls).toEqual([]);
    const services = await runtime.resources.open(definition);
    expect(services.get(Name).toUpperCase()).toBe("MODULE");
    expect(services.get(LifecycleRunner)).toBe(runtime.lifecycle);
    const closing = services.close();
    expect(services.close()).toBe(closing);
    await closing;
    expect(calls).toEqual(["acquire", "dispose"]);
    expect(() => services.get(Name)).toThrow("Module runtime is closed");
  });

  it("isolates concurrent and nested lifecycle executions without app", async () => {
    const { lifecycle: runner } = createModuleRuntime();
    const Value = createToken<string>("value");
    let release!: () => void;
    let entered = 0;
    const together = new Promise<void>((resolve) => {
      release = resolve;
    });
    const execute = (value: string, overlap: boolean): Promise<unknown> =>
      runner.run({
        name: "custom",
        context: (store): LifecycleContext => ({ store, result: undefined }),
        stages: [
          {
            name: "before",
            hooks: [
              async (context) => {
                expect(context.store.has(Value)).toBe(false);
                context.store.set(Value, value);
                if (overlap) {
                  if (++entered === 2) {
                    release();
                  }
                  await together;
                }
              },
            ],
          },
          {
            name: "main",
            hooks: [
              async (context) => {
                if (value === "parent") {
                  expect(await execute("child", false)).toBe("child");
                }
                context.result = context.store.get(Value);
              },
            ],
          },
          {
            name: "after",
            hooks: [
              (context) => {
                expect(context.result).toBe(value);
              },
            ],
          },
        ],
      });
    expect(await Promise.all([execute("parent", true), execute("other", true)])).toEqual([
      "parent",
      "other",
    ]);
  });

  it("runs native lifecycles in the caller's context with isolated stores and scoped resources", async () => {
    const Current = Context.Service<string>("test/current");
    const stores = new Set<LifecycleContext["store"]>();
    const calls: string[] = [];
    const runner = createModuleRuntime().lifecycle;
    const program = runner.runEffect({
      name: "test",
      context: (store): LifecycleContext => ({ store, result: undefined }),
      stages: [
        {
          name: "handle",
          captureResult: true,
          hooks: [
            (context) =>
              Effect.gen(function* () {
                stores.add(context.store);
                const span = yield* Effect.currentSpan;
                expect(span.name).toBe("effex.lifecycle.stage");
                yield* Effect.acquireRelease(
                  Effect.sync(() => calls.push("acquire")),
                  () =>
                    Effect.sync(() => {
                      calls.push("release");
                    }),
                );
                return yield* Current;
              }),
          ],
        },
      ],
    });
    expect(calls).toEqual([]);
    expect(await Effect.runPromise(program.pipe(Effect.provideService(Current, "first")))).toBe(
      "first",
    );
    expect(await Effect.runPromise(program.pipe(Effect.provideService(Current, "second")))).toBe(
      "second",
    );
    expect(stores.size).toBe(2);
    expect(calls).toEqual(["acquire", "release", "acquire", "release"]);
  });
});
