import type {
  ApplicationContext,
  ApplicationHookContext,
  ModuleConfig,
  ModuleContext,
} from "@efkit/core";
import type { LazyOptions } from "@efkit/core/contracts";
import {
  ApplicationConfig,
  ConfigService,
  createToken,
  DIContainer,
  LoggingService,
  Module,
  ModuleInfo,
  serviceKey,
  UseLayer,
  UseModule,
} from "@efkit/core";
import { LifecycleRunner } from "@efkit/core/contracts";
import { metadata } from "@efkit/core/extension";
import { Effect, Logger, References } from "effect";
import { describe, expect, it } from "vitest";
import { createApplication } from "../src/index.js";

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly "@app/configuration-global": { readonly scope?: string };
    readonly "@app/configuration-root": { readonly owner?: string };
  }
}

describe("module registration and fixed app services", () => {
  it("uses the caller logger for configuration and init before a custom logger is installed", async () => {
    const messages: unknown[] = [];
    @Module()
    class Target {
      static configure(options: LazyOptions<object>) {
        return { module: Target, options };
      }
      onStartupInit(_config: unknown, context: ApplicationHookContext) {
        context.get(LoggingService).info("init");
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        (yield* serviceKey(LoggingService)).info("config");
        return {};
      }),
    )
    class Root {}
    await Effect.runPromise(
      createApplication(Root).pipe(
        Effect.provide(Logger.layer([Logger.make(({ message }) => messages.push(message))])),
      ),
    );
    expect(messages).toEqual([["config"], ["init"], ["Application initialized"]]);
  });

  it("releases bootstrap resources after a failed commit without starting modules", async () => {
    const Early = createToken<string>("app-early");
    const Late = createToken<string>("app-late");
    const Missing = createToken<string>("app-missing");
    const calls: string[] = [];
    @Module()
    class Target {
      static configure(options: LazyOptions<{ value: string }>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseLayer({
      token: Early,
      *use() {
        return yield* Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("acquire");
            return "ready";
          }),
          () =>
            Effect.sync(() => {
              calls.push("release");
            }),
        );
      },
    })
    @UseModule(
      Target.configure(function* () {
        return { value: yield* serviceKey(Early) };
      }),
    )
    class Root {
      onStartupInit(_config: unknown, context: ApplicationHookContext) {
        calls.push("init");
        context.useLayer({
          token: Late,
          *use() {
            return yield* serviceKey(Missing);
          },
        });
      }
      onStartupStart() {
        calls.push("start");
      }
    }
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("Missing provider");
    expect(calls).toEqual(["acquire", "init", "release"]);
  });

  it("evaluates a reused descriptor once per registration in each application", async () => {
    let evaluations = 0;
    let starts = 0;
    @Module()
    class Target {
      static configure(options: LazyOptions<{ value: number }>) {
        return { module: Target, options };
      }
      onStartupStart(config: ModuleConfig<{ value: number }>) {
        starts++;
        expect(config.registrations.map(({ options }) => options?.value)).toHaveLength(3);
      }
    }
    const descriptor = Target.configure(function* () {
      return { value: ++evaluations };
    });
    @Module()
    @UseModule(descriptor)
    @UseModule(descriptor)
    class First {}
    @Module()
    @UseModule(descriptor)
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    await Effect.runPromise(createApplication(Root));
    expect(evaluations).toBe(6);
    expect(starts).toBe(2);
  });

  it("rejects cyclic bootstrap provider dependencies before the configuration factory", async () => {
    const A = createToken<string>("config-cycle-a");
    const B = createToken<string>("config-cycle-b");
    let calls = 0;
    @Module()
    class Target {
      static configure(options: LazyOptions<object>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseLayer({
      token: A,
      *use() {
        return yield* serviceKey(B);
      },
    })
    @UseLayer({
      token: B,
      *use() {
        return yield* serviceKey(A);
      },
    })
    @UseModule(
      Target.configure(function* () {
        yield* serviceKey(A);
        calls++;
        return {};
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      /Provider cycle:.*config-cycle-a.*config-cycle-b.*config-cycle-a/,
    );
    expect(calls).toBe(0);
  });

  it("rejects declarations after init, including through a captured context", async () => {
    const Value = createToken<string>("late-declaration");
    let captured: ApplicationHookContext | undefined;
    @Module()
    class Root {
      onStartupInit(_config: unknown, context: ApplicationHookContext) {
        captured = context;
      }
      onStartupStart(_config: unknown, context: ApplicationHookContext) {
        expect(() => context.useLayer(Value, "late")).toThrow(/active init hook/);
        expect(() => captured?.useLayer(Value, "late")).toThrow(/active init hook/);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("resolves each import but runs module hooks and singleton acquisition once", async () => {
    const Cache = createToken<{ warm: boolean }>("reports-cache");
    class Handler {
      constructor(readonly cache: { warm: boolean }) {}
    }
    const calls: string[] = [];
    let constructed = 0;
    let warmups = 0;
    let registrations: readonly unknown[] = [];
    @Module()
    class Reports {
      constructor() {
        constructed++;
      }
      static configure(options: LazyOptions<{ warmCache: boolean }>) {
        return { module: Reports, options };
      }
      onStartupInit(config: ModuleConfig<{ warmCache: boolean }>, context: ApplicationHookContext) {
        calls.push("init");
        registrations = config.registrations.map(({ owner }) => owner);
        const warm = config.registrations.some(({ options }) => options?.warmCache);
        if (warm) {
          warmups++;
        }
        context.useLayer({
          token: Cache,
          *use() {
            calls.push("acquire");
            return { warm };
          },
          dispose: () => {
            calls.push("dispose");
          },
        });
        context.useLayer({
          token: Handler,
          *use() {
            return new Handler(yield* serviceKey(Cache));
          },
        });
      }
      onStartupStart(_module: unknown, app: ApplicationHookContext) {
        calls.push("start");
        expect(app.get(Handler).cache.warm).toBe(true);
      }
      onStartupReady() {
        calls.push("ready");
      }
      onShutdownStop() {
        calls.push("stop");
      }
    }
    const descriptor = Reports.configure(function* () {
      calls.push("config");
      return { warmCache: true };
    });
    @Module()
    @UseModule(Reports)
    @UseModule(descriptor)
    class First {}
    @Module()
    @UseModule(descriptor)
    class Second {}
    @Module()
    class Bare {
      onStartupStart() {
        calls.push("bare");
      }
    }
    @Module()
    @UseModule(First)
    @UseModule(Second)
    @UseModule(Bare)
    class Root {
      onApplicationExecute() {
        expect(constructed).toBe(1);
        expect(warmups).toBe(1);
        expect(registrations).toEqual([First, First, Second]);
        expect(calls.filter((call) => call === "config")).toHaveLength(2);
        expect(calls).toEqual(["config", "config", "init", "acquire", "start", "bare", "ready"]);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls.slice(-2)).toEqual(["stop", "dispose"]);
  });

  it("requires explicit module identity for roots and imports", async () => {
    class Unmarked {}
    @Module()
    class Root {}
    expect(() => UseModule(Unmarked)(Root)).toThrow("@Module()");
    await expect(Effect.runPromise(createApplication(Unmarked))).rejects.toThrow("@Module()");
  });

  it("exposes repeated registrations per importer and across the application during init", async () => {
    let initialized = 0;
    @Module()
    class Reusable {
      static configure(options: LazyOptions<{ label: string }>) {
        return { module: Reusable, options };
      }
      onStartupStart(_config: unknown, context: ApplicationContext) {
        initialized++;
        const module = context.get(ModuleInfo);
        expect(module.module).toBe(Reusable);
        expect(module.getRegistrations()).toHaveLength(3);
        expect(
          [...module.getRegistrationScopes().values()]
            .map((uses) => uses.length)
            .sort((left, right) => left - right),
        ).toEqual([1, 2]);
      }
    }
    @Module()
    @UseModule(Reusable.configure({ label: "one" }))
    @UseModule(Reusable.configure({ label: "two" }))
    class First {}
    @Module()
    @UseModule(Reusable.configure({ label: "three" }))
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(initialized).toBe(1);
  });

  it("lets a module explicitly reject duplicate registrations in an importing scope", async () => {
    @Module()
    class Single {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        for (const uses of context.get(ModuleInfo).getRegistrationScopes().values()) {
          if (uses.length > 1) {
            throw new Error("Single is registered more than once in an importing scope");
          }
        }
      }
    }
    @Module()
    @UseModule(Single)
    @UseModule(Single)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("more than once");
  });

  it("lets a module independently reject repeated registration across different importers", async () => {
    @Module()
    class ApplicationSingleton {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        const module = context.get(ModuleInfo);
        for (const uses of module.getRegistrationScopes().values()) {
          expect(uses).toHaveLength(1);
        }
        if (module.getRegistrations().length > 1) {
          throw new Error("Only one registration is supported in this application");
        }
      }
    }
    @Module()
    @UseModule(ApplicationSingleton)
    class First {}
    @Module()
    @UseModule(ApplicationSingleton)
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Only one registration",
    );
  });

  it("keeps a global module on its registration options and its own settings", async () => {
    const seen: unknown[] = [];
    @Module({ visibility: "global", namespace: "app", name: "configuration-global" })
    class Global {
      static configure(options: LazyOptions<{ own: string }>) {
        return { module: Global, options };
      }
      onStartupStart(module: ModuleContext<{ own: string }>, context: ApplicationContext) {
        seen.push(
          context.get(ConfigService).module,
          module.getModuleSetting("@app/configuration-global"),
          module.get(ApplicationConfig),
          context.get(ConfigService).getAppConfig(),
        );
        expect(() => module.getModuleSetting("@app/configuration-root" as never)).toThrow(
          'Global cannot read module setting "@app/configuration-root"',
        );
      }
    }
    @Module({ namespace: "app", name: "configuration-root" })
    @UseModule(Global.configure({ own: "not-an-app-setting" }))
    class Root {}
    await Effect.runPromise(
      createApplication(Root, {
        app: { name: "caller" },
        "@app/configuration-global": { scope: "application" },
        "@app/configuration-root": { owner: "root" },
      }),
    );
    expect(seen).toEqual([
      [{ own: "not-an-app-setting" }],
      { scope: "application" },
      { app: { name: "caller" } },
      { app: { name: "caller" } },
    ]);
  });

  it.each([
    DIContainer,
    ConfigService,
    ConfigService.key,
    LoggingService,
    LoggingService.key,
    LifecycleRunner,
    ModuleInfo,
    References.CurrentLoggers,
  ])("rejects static and dynamic replacement of fixed app service %s", async (token) => {
    @Module()
    @UseLayer({ token, use: undefined })
    class StaticRoot {}
    await expect(Effect.runPromise(createApplication(StaticRoot))).rejects.toThrow("read-only");
    @Module()
    class DynamicRoot {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        return context.get(DIContainer).register({ token, use: undefined, replace: true });
      }
    }
    await expect(Effect.runPromise(createApplication(DynamicRoot))).rejects.toThrow("read-only");
  });

  it("swaps logging providers without replacing the service or changing caller config", async () => {
    const first: unknown[] = [],
      second: unknown[] = [];
    @Module()
    class Root {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        const logging = context.get(LoggingService);
        logging.swapProvider(Logger.make(({ message }) => first.push(message)));
        logging.info("first");
        logging.swapProvider(Logger.make(({ message }) => second.push(message)));
        logging.info("second");
        expect(context.get(LoggingService)).toBe(logging);
        expect(context.get(ApplicationConfig)).toEqual({ app: { name: "caller" } });
      }
    }
    await Effect.runPromise(createApplication(Root, { app: { name: "caller" } }));
    expect(first).toEqual([["first"]]);
    expect(second).toEqual([["second"], ["Application initialized"]]);
  });

  it("gives init hooks the declarations as they were when the application was created", async () => {
    const Before = createToken<string>("before");
    const After = createToken<string>("after");
    const target = {};
    const seen: (string | undefined)[] = [];
    @Module()
    class Probe {
      onStartupInit(_module: unknown, app: ApplicationHookContext) {
        seen.push(app.metadata.get(Before, target), app.metadata.get(After, target));
      }
    }
    @Module()
    @UseModule(Probe)
    class Root {}
    metadata.set(Before, target, "before");
    const application = createApplication(Root);
    metadata.set(After, target, "after");
    await Effect.runPromise(application);
    expect(seen).toEqual(["before", undefined]);
  });

  it("gives hooks a module context with its own uses, scoped lookup and annotated logger", async () => {
    const records: { message: unknown; annotations: Record<string, unknown> }[] = [];
    const Own = createToken<string>("own");
    const Importer = createToken<string>("importer");
    const seen: { owner: string; value: number | undefined }[] = [];
    @Module()
    @UseLayer({ token: Own, use: "probe" })
    class Probe {
      static configure(options: LazyOptions<{ value: number }>) {
        return { module: Probe, options };
      }
      onStartupStart(module: ModuleContext<{ value: number }>, app: ApplicationHookContext) {
        app.get(LoggingService).swapProvider(
          Logger.make(({ message, fiber }) =>
            records.push({
              message,
              annotations: Object.fromEntries(
                Object.entries(fiber.getRef(References.CurrentLogAnnotations)),
              ),
            }),
          ),
        );
        seen.push(
          ...module.uses.map(({ owner, options }) => ({
            owner: owner.name,
            value: options?.value,
          })),
        );
        expect(module.get(Own)).toBe("probe");
        expect(() => module.get(Importer)).toThrow("Probe cannot access provider");
        module.logger.child({ step: "start" }).info("probe started");
      }
    }
    @Module()
    @UseLayer({ token: Importer, use: "first" })
    @UseModule(Probe.configure({ value: 1 }))
    class First {}
    @Module()
    @UseModule(Probe.configure({ value: 2 }))
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(seen).toEqual([
      { owner: "First", value: 1 },
      { owner: "Second", value: 2 },
    ]);
    expect(records).toContainEqual({
      message: ["probe started"],
      annotations: expect.objectContaining({ module: "Probe", step: "start" }),
    });
  });
});
