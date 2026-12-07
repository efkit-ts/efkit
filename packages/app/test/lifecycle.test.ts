import type {
  ApplicationContext,
  ApplicationHookContext,
  InjectionToken,
  ModuleConfig,
  ModuleLifecycle,
} from "@efkit/core";
import type { ModuleConfiguration } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/contracts";
import { createToken, CurrentLifecycle, Module, SettingsService, UseLayer } from "@efkit/core";
import { ProviderModule, UseModule } from "@efkit/core";
import { Effect, Logger } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ApplicationOptions } from "../src/index.js";
import { createApplication } from "../src/index.js";

describe("metadata and application lifecycles", () => {
  it("stores typed module options through module-owned configuration", async () => {
    interface Options {
      readonly name: string;
    }
    const seen: unknown[] = [];
    @Module()
    class Dependency implements ModuleLifecycle {
      static configure(options: LazyOptions<Options>) {
        return { module: Dependency, options };
      }
      onStartupInit(_config: unknown, context: ApplicationContext) {
        seen.push(context.get(SettingsService).module);
      }
    }
    @Module()
    @UseModule(Dependency.configure({ name: "child" }), { shared: true })
    class Root implements ModuleLifecycle {
      static configure(options: LazyOptions<Options>) {
        return { module: Root, options };
      }
      onStartupInit(_config: unknown, context: ApplicationContext) {
        seen.push(context.get(SettingsService).module);
      }
    }
    expectTypeOf<ModuleConfiguration<typeof Dependency>>().toEqualTypeOf<Options>();
    @Module()
    @UseModule(Root.configure({ name: "root" }))
    class AppModule {}
    await Effect.runPromise(createApplication(AppModule));
    expect(seen).toEqual([[{ name: "child" }], [{ name: "root" }]]);
  });

  it("runs explicit module hooks in their lifecycle stages with scoped module configuration", async () => {
    const calls: string[] = [];
    interface Options {
      readonly name: string;
    }
    @Module()
    class Dependency implements ModuleLifecycle {
      static configure(options: LazyOptions<Options>) {
        return { module: Dependency, options };
      }

      *onStartupInit(_config: unknown, context: ApplicationContext) {
        const lifecycle = yield* CurrentLifecycle;
        const config = context.get(SettingsService).module;
        expect(config).toEqual([{ name: "dependency" }]);
        calls.push(`${lifecycle.name}:${lifecycle.stage}`);
      }
      *onStartupStart() {
        const lifecycle = yield* CurrentLifecycle;
        calls.push(`${lifecycle.name}:${lifecycle.stage}`);
      }
      onStartupReady() {
        calls.push("dependency:ready");
      }
      onShutdownStop() {
        calls.push("dependency:stop");
      }
      onShutdownDrain() {
        calls.push("dependency:drain");
      }
      *onShutdownDispose() {
        const lifecycle = yield* CurrentLifecycle;
        expect(lifecycle.name).toBe("shutdown");
        expect(lifecycle.stage).toBe("moduleDispose");
        calls.push("dependency:dispose");
      }
    }
    @Module()
    @UseModule(
      Dependency.configure(function* () {
        calls.push("configure");
        return { name: "dependency" };
      }),
    )
    class Root implements ModuleLifecycle {
      onStartupInit() {
        calls.push("root:init");
      }
      onShutdownStop() {
        calls.push("root:stop");
      }
      onShutdownDispose() {
        calls.push("root:dispose");
      }
    }
    const app = createApplication(Root);
    expect(calls).toEqual([]);
    await Effect.runPromise(app);
    expect(calls).toEqual([
      "configure",
      "startup:moduleInit",
      "root:init",
      "startup:moduleStart",
      "dependency:ready",
      "root:stop",
      "dependency:stop",
      "dependency:drain",
      "root:dispose",
      "dependency:dispose",
    ]);
  });

  it("runs each named lifecycle hook once", async () => {
    const calls: string[] = [];
    @Module()
    class Root implements ModuleLifecycle {
      onStartupInit() {
        calls.push("named:init");
      }
      onShutdownStop() {
        calls.push("named:stop");
      }
      onShutdownDispose() {
        calls.push("named:dispose");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["named:init", "named:stop", "named:dispose"]);
  });

  it("reports non-callable module disposal hooks as type errors", async () => {
    @Module()
    class Root {
      readonly onShutdownDispose = "invalid";
    }
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBeInstanceOf(TypeError);
  });

  it("prepares without side effects and runs hooks in dependency order with separate shutdown storage", async () => {
    const calls: string[] = [];
    const Local: InjectionToken<string> = Symbol("local");
    const stores = new Set<ApplicationContext["store"]>();
    let startupStore: ApplicationContext["store"] | undefined;
    @Module()
    class Dependency {
      onStartupInit(_config: unknown, context: ApplicationContext) {
        calls.push(`dependency:init:${String(context.config.app?.name)}`);
        context.store.set(Local, "startup");
        startupStore = context.store;
      }
      onStartupStart(_config: unknown, context: ApplicationContext) {
        calls.push(`dependency:start:${context.store.get(Local)}`);
      }
      onShutdownStop(_config: unknown, context: ApplicationContext) {
        expect(context.store.has(Local)).toBe(false);
        context.store.set(Local, "shutdown");
        stores.add(context.store);
        calls.push("dependency:stop");
      }
      onShutdownDrain(_config: unknown, context: ApplicationContext) {
        expect(context.store.get(Local)).toBe("shutdown");
        calls.push("dependency:drain");
      }
      onShutdownDispose() {
        calls.push("dependency:dispose");
      }
    }
    @Module()
    @UseModule(Dependency)
    class Root {
      onStartupInit(_config: unknown, context: ApplicationContext) {
        expect(context.get(Dependency)).toBeInstanceOf(Dependency);
        expect(context.store).toBe(startupStore);
        calls.push("root:init");
      }
      onStartupStart() {
        calls.push("root:start");
      }
      onStartupReady() {
        calls.push("root:ready");
      }
      onShutdownStop(_config: unknown, context: ApplicationContext) {
        stores.add(context.store);
        expect(context.store).not.toBe(startupStore);
        calls.push("root:stop");
      }
      onShutdownDispose() {
        calls.push("root:dispose");
      }
    }
    const app = createApplication(Root, { app: { name: "test" } });
    expect(calls).toEqual([]);
    await Effect.runPromise(app);
    expect(calls.slice(0, 5)).toEqual([
      "dependency:init:test",
      "root:init",
      "dependency:start:startup",
      "root:start",
      "root:ready",
    ]);
    expect(stores.size).toBe(1);
    expect(calls.slice(5)).toEqual([
      "root:stop",
      "dependency:stop",
      "dependency:drain",
      "root:dispose",
      "dependency:dispose",
    ]);
  });

  it("snapshots module declarations per application", async () => {
    const Name: InjectionToken<string> = Symbol("name");
    const observed: (string | undefined)[] = [];
    @Module()
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        try {
          observed.push(context.get(Name));
        } catch (error) {
          expect(String(error)).toContain("Missing provider");
          observed.push(undefined);
        }
      }
    }
    const original = createApplication(Root);
    UseModule(ProviderModule.configure({ provide: [{ token: Name, use: "later" }] }))(Root);
    const later = createApplication(Root);
    await Effect.runPromise(original);
    await Effect.runPromise(later);
    expect(observed).toEqual([undefined, "later"]);
  });

  it("keeps app and root-module options separate without reconfiguring imported modules", async () => {
    interface Settings {
      value: string;
    }
    const Name: InjectionToken<string> = Symbol("root name");
    const ChildName: InjectionToken<string> = Symbol("child name");
    @Module()
    class Child {
      static configure(options: LazyOptions<Settings>) {
        return { module: Child, options };
      }
      onStartupInit(config: ModuleConfig<Settings>, context: ApplicationHookContext) {
        const settings = config.registrations[0]?.options;
        if (!settings) {
          throw new Error("Missing child configuration");
        }
        context.useLayer(ChildName, settings.value);
      }
    }
    @Module()
    @UseModule(Child.configure({ value: "child" }))
    class Root {
      static configure(options: LazyOptions<Settings>) {
        return { module: Root, options };
      }
      onStartupInit(config: ModuleConfig<Settings>, context: ApplicationHookContext) {
        const settings = config.registrations[0]?.options;
        if (!settings) {
          throw new Error("Missing root configuration");
        }
        context.useLayer(Name, settings.value);
      }

      onStartupStart(_config: unknown, context: ApplicationContext) {
        expect(context.config).toEqual({ app: { environment: "test" } });
        expect(context.get(ChildName)).toBe("child");
      }
    }
    // Each host composes its own root around the module it configures.
    function compose(value: string) {
      @Module()
      @UseModule(Root.configure({ value }))
      class AppModule {
        onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
          expect(context.get(Name)).toBe(value);
        }
      }
      return AppModule;
    }
    expectTypeOf<Parameters<typeof createApplication<typeof Root>>[1]>().toEqualTypeOf<
      ApplicationOptions | Effect.Effect<ApplicationOptions, unknown> | undefined
    >();
    const settings = { app: { environment: "test" } };
    const first = createApplication(compose("first"), settings);
    const second = createApplication(compose("second"), settings);
    await Promise.all([Effect.runPromise(first), Effect.runPromise(second)]);
  });

  it("rejects module lists and replaced wrapper options", () => {
    @Module()
    class Root {}
    // @ts-expect-error Imports belong to the module declaration.
    expect(() => createApplication(Root, { modules: [] })).toThrow("@UseModule()");
    const obsolete = { config: {}, modules: [] };
    // @ts-expect-error Imports belong to the module declaration.
    expect(() => createApplication(Root, obsolete)).toThrow("@UseModule()");
    // @ts-expect-error Registration options belong to @UseModule.
    expect(() => createApplication(Root, { module: { value: "invalid" } })).toThrow(
      "Unknown application option: module",
    );
    // @ts-expect-error The cli flag moved under app.cli.enable.
    expect(() => createApplication(Root, { cli: true })).toThrow("Unknown application option: cli");
  });

  it("disposes partially initialized modules and preserves the initialization failure", async () => {
    const calls: string[] = [];
    const failure = new Error("module init failed");
    @Module()
    class Dependency {
      onStartupInit() {
        calls.push("dependency:init");
      }
      onShutdownDispose() {
        calls.push("dependency:dispose");
      }
    }
    @Module()
    @UseModule(Dependency)
    class Root {
      onStartupInit() {
        calls.push("root:init");
        throw failure;
      }
      onShutdownDispose() {
        calls.push("root:dispose");
      }
    }
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
    expect(calls).toEqual(["dependency:init", "root:init", "root:dispose", "dependency:dispose"]);
  });

  it("continues draining and disposal after a stop hook fails", async () => {
    const calls: string[] = [];
    const failure = new Error("stop failed");
    @Module()
    class Root {
      onShutdownStop() {
        calls.push("stop");
        throw failure;
      }
      onShutdownDrain() {
        calls.push("drain");
      }
      onShutdownDispose() {
        calls.push("dispose");
      }
    }
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
    expect(calls).toEqual(["stop", "drain", "dispose"]);
  });

  it("does not dispose externally owned module values", async () => {
    let disposed = false;
    @Module()
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(context.get(Root)).toBe(instance);
      }
      onShutdownDispose() {
        disposed = true;
      }
    }
    const instance = new Root();
    UseModule(ProviderModule.configure({ provide: [{ token: Root, use: instance }] }))(Root);
    await Effect.runPromise(createApplication(Root));
    expect(disposed).toBe(false);
  });

  it("rolls back activated modules before disposing resources when readiness fails", async () => {
    const calls: string[] = [];
    const failure = new Error("not ready");
    @Module()
    class Root {
      onStartupStart() {
        calls.push("start");
      }
      onStartupReady() {
        throw failure;
      }
      onShutdownStop() {
        calls.push("stop");
      }
      onShutdownDrain() {
        calls.push("drain");
      }
      onShutdownDispose() {
        calls.push("dispose");
      }
    }
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
    expect(calls).toEqual(["start", "stop", "drain", "dispose"]);
  });

  it("runs Effect and Promise-of-Effect hooks and module disposal in lifecycle order", async () => {
    const calls: string[] = [];
    const run = (name: string) =>
      Effect.sync(() => {
        calls.push(name);
      });
    @Module()
    class Dependency {
      onStartupInit() {
        return run("dependency:init");
      }
      onShutdownStop() {
        return run("dependency:stop");
      }
      onShutdownDispose() {
        return run("dependency:dispose");
      }
    }
    @Module()
    @UseModule(Dependency)
    class Root {
      onStartupInit() {
        return Promise.resolve(run("root:init"));
      }
      onStartupStart() {
        return run("root:start");
      }
      onStartupReady() {
        return run("root:ready");
      }
      onShutdownStop() {
        return run("root:stop");
      }
      onShutdownDrain() {
        return run("root:drain");
      }
      onShutdownDispose() {
        return Promise.resolve(run("root:dispose"));
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual([
      "dependency:init",
      "root:init",
      "root:start",
      "root:ready",
      "root:stop",
      "dependency:stop",
      "root:drain",
      "root:dispose",
      "dependency:dispose",
    ]);
  });

  it("rolls back on Effect hook failure and aggregates Effect cleanup failures", async () => {
    const startup = new Error("ready failed");
    const stop = new Error("stop failed");
    const drain = new Error("drain failed");
    const dispose = new Error("dispose failed");
    const calls: string[] = [];
    @Module()
    class Root {
      onStartupReady() {
        return Effect.fail(startup);
      }
      onShutdownStop() {
        calls.push("stop");
        return Effect.fail(stop);
      }
      onShutdownDrain() {
        calls.push("drain");
        return Effect.fail(drain);
      }
      onShutdownDispose() {
        calls.push("dispose");
        return Effect.fail(dispose);
      }
    }
    const error: unknown = await Effect.runPromise(createApplication(Root)).catch(
      (failure: unknown) => failure,
    );
    expect(error).toBeInstanceOf(AggregateError);
    const errors = (error as AggregateError).errors;
    expect(errors[0]).toBe(startup);
    expect(errors[1]).toBeInstanceOf(AggregateError);
    expect((errors[1] as AggregateError).errors).toEqual([stop, drain, dispose]);
    expect(calls).toEqual(["stop", "drain", "dispose"]);
  });

  it("only stops initialized modules when an Effect init fails", async () => {
    const calls: string[] = [];
    const failure = new Error("init failed");
    @Module()
    class Dependency {
      onStartupInit() {
        return Effect.sync(() => {
          calls.push("dependency:init");
        });
      }
      onShutdownStop() {
        return Effect.sync(() => {
          calls.push("dependency:stop");
        });
      }
      onShutdownDispose() {
        return Effect.sync(() => {
          calls.push("dependency:dispose");
        });
      }
    }
    @Module()
    @UseModule(Dependency)
    class Root {
      onStartupInit() {
        return Effect.fail(failure);
      }
      onShutdownStop() {
        return Effect.sync(() => {
          calls.push("root:stop");
        });
      }
      onShutdownDispose() {
        return Effect.sync(() => {
          calls.push("root:dispose");
        });
      }
    }
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
    expect(calls).toEqual(["dependency:init", "root:dispose", "dependency:dispose"]);
  });

  describe("app.shutdown.timeout", () => {
    const Resource = createToken<string>("shutdown-resource");
    /** A root whose drain hook answers `drain` and whose disposed provider records it. */
    function draining(drain: () => Promise<void>, record: string[]) {
      @Module()
      @UseLayer({
        token: Resource,
        use: "held",
        dispose: () => {
          record.push("disposed");
        },
      })
      class Feature {
        onShutdownDrain(): Promise<void> {
          return drain();
        }
      }
      @Module()
      @UseModule(Feature)
      class Root {}
      return Root;
    }

    it("cuts a drain hook that never settles and still disposes", async () => {
      const record: string[] = [];
      const Root = draining(() => new Promise(() => {}), record);
      const started = performance.now();
      await Effect.runPromise(
        createApplication(Root, { app: { shutdown: { timeout: "50 millis" } } }),
      );
      expect(performance.now() - started).toBeLessThan(2_000);
      expect(record).toEqual(["disposed"]);
    });

    it("lets a hook finish inside the budget", async () => {
      const record: string[] = [];
      const Root = draining(
        () =>
          new Promise<void>((resolve) =>
            setTimeout(() => {
              record.push("drained");
              resolve();
            }, 10),
          ),
        record,
      );
      await Effect.runPromise(
        createApplication(Root, { app: { shutdown: { timeout: "1 second" } } }),
      );
      expect(record).toEqual(["drained", "disposed"]);
    });

    it("rejects a negative duration before any hook runs", async () => {
      const record: string[] = [];
      const Root = draining(() => Promise.resolve(), record);
      const app = createApplication(Root, { app: { shutdown: { timeout: "-1 millis" } } });
      await expect(Effect.runPromise(app)).rejects.toThrow(
        "app.shutdown.timeout must be a non-negative duration",
      );
    });

    it("checks the deadline again after a hook blocked synchronously", async () => {
      const record: string[] = [];
      const warnings: string[] = [];
      @Module()
      class Dependency {
        onShutdownStop() {
          record.push("dependency:stop");
        }
        onShutdownDrain() {
          record.push("dependency:drain");
        }
      }
      @Module()
      @UseLayer({
        token: Resource,
        use: "held",
        dispose: () => {
          record.push("disposed");
        },
      })
      @UseModule(Dependency)
      class Root {
        onShutdownStop() {
          const end = performance.now() + 60;
          while (performance.now() < end) {
            // A synchronous hook cannot be interrupted: it overruns the budget.
          }
          record.push("root:stop");
        }
        onShutdownDrain() {
          record.push("root:drain");
        }
      }
      await Effect.runPromise(
        createApplication(Root, { app: { shutdown: { timeout: "20 millis" } } }).pipe(
          Effect.provide(
            Logger.layer([
              Logger.make(({ message }) => {
                if (String(message).includes("Shutdown timeout reached")) {
                  warnings.push(String(message));
                }
              }),
            ]),
          ),
        ),
      );
      expect(record).toEqual(["root:stop", "disposed"]);
      expect(warnings).toHaveLength(1);
    });
  });
});
