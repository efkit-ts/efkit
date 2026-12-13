import { Context, Effect, Layer, Scope } from "effect";
import { describe, expect, it } from "vitest";
import type { OwnedProvider } from "../src/composition/compose.js";
import type { ApplicationHookContext as StagedHookContext } from "../src/contracts.js";
import type { LazyOptions } from "../src/extension.js";
import { createDeclarationQueue } from "../src/composition/declaration-queue.js";
import { createModuleGraph } from "../src/composition/module-graph.js";
import { LifecycleStore } from "../src/contracts.js";
import { metadata, methodDependency } from "../src/extension.js";
import {
  ConfigService,
  LoggingService,
  Module,
  UseLayer,
  UseModule,
  createModuleRuntime,
  createToken,
  serviceKey,
} from "../src/index.js";
import { BootstrapProviderPlanner } from "../src/providers/bootstrap-provider-planner.js";
import { planProviders } from "../src/providers/plan-providers.js";
import { DefaultModuleComposer } from "../src/services/default-module-composer.js";
import { EffectRuntimeResources } from "../src/services/effect-runtime-resources.js";

describe("bootstrap provider planning", () => {
  it("does not acquire an unrelated native layer to discover bootstrap service outputs", async () => {
    const Native = Context.Service<never, string>("bootstrap/native");
    let acquisitions = 0;
    let factories = 0;
    @Module()
    class Target {
      static configure(options: LazyOptions<{ value: string }>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseLayer(
      Layer.effect(Native)(
        Effect.sync(() => {
          acquisitions++;
          return "value";
        }),
      ),
    )
    @UseModule(
      Target.configure(function* () {
        const value = yield* serviceKey(Native);
        factories++;
        return { value };
      }),
    )
    class Root {}
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    await expect(
      Effect.runPromise(
        new EffectRuntimeResources().prepareEffect(
          composer.prepare(Root, metadata.snapshot()),
          Scope.makeUnsafe("sequential"),
        ),
      ),
    ).rejects.toThrow(/Root configuration for Target.*bootstrap\/native.*init hook/);
    expect(acquisitions).toBe(0);
    expect(factories).toBe(0);
  });

  it("does not acquire any provider when a final plan without bootstrap work is invalid", async () => {
    const Missing = createToken<string>("missing-before-validation");
    let acquisitions = 0;
    class Ordinary {
      constructor() {
        acquisitions++;
      }
      read() {
        return read(this);
      }
    }
    const read = methodDependency(
      Object.getOwnPropertyDescriptor(Ordinary.prototype, "read")!.value,
      Missing,
    );
    @Module()
    @UseLayer(Ordinary)
    class Root {}
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    const prepared = await Effect.runPromise(
      new EffectRuntimeResources().prepareEffect(
        composer.prepare(Root, metadata.snapshot()),
        Scope.makeUnsafe("sequential"),
      ),
    );
    await expect(Effect.runPromise(prepared.commitEffect())).rejects.toThrow("Missing provider");
    expect(acquisitions).toBe(0);
  });

  it("runs a factory until its first missing read and reports the missing provider", async () => {
    const Ordinary = createToken<string>("ordinary-missing-read");
    const Missing = createToken<string>("missing-factory-read");
    const calls: string[] = [];
    @Module()
    @UseLayer({
      token: Ordinary,
      *use() {
        calls.push("factory");
        return yield* serviceKey(Missing);
      },
    })
    class Root {}
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    const prepared = await Effect.runPromise(
      new EffectRuntimeResources().prepareEffect(
        composer.prepare(Root, metadata.snapshot()),
        Scope.makeUnsafe("sequential"),
      ),
    );
    await expect(Effect.runPromise(prepared.commitEffect())).rejects.toThrow("Missing provider");
    expect(calls).toEqual(["factory"]);
  });

  it("snapshots root options before asynchronous preparation without fabricating imports", async () => {
    const nested = { stable: true };
    const options = { value: "before", nested };
    @Module()
    class Root {}
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    const startup = composer.prepare(Root, metadata.snapshot(), [options, undefined]);
    options.value = "after";
    const prepared = await Effect.runPromise(
      new EffectRuntimeResources().prepareEffect(startup, Scope.makeUnsafe("sequential")),
    );
    const registrations = prepared.configs.get(Root)!.registrations;
    expect(registrations).toHaveLength(2);
    expect(registrations[0]?.options).toEqual({ value: "before", nested });
    expect(registrations[0]?.options).toBe(startup.rootConfiguration[0]);
    expect(registrations[1]?.options).toBeUndefined();
    expect(prepared.graph.uses).toEqual([]);
    await Effect.runPromise(prepared.closeEffect());
  });

  it("rejects a removed provider field before any bootstrap acquisition", () => {
    const Input = createToken<string>("input");
    const Bad = createToken<string>("bad");
    @Module()
    class Root {}
    const { graph } = createModuleGraph(Root, metadata.snapshot());
    expect(
      () =>
        new BootstrapProviderPlanner(
          [
            { provider: { token: Input, use: "value" } },
            { provider: { token: Bad, useFactory: () => "stale" } as never },
          ],
          graph,
        ),
    ).toThrow('Provider Symbol(bad): use "use" (a value, class or generator) or "useLayer"');
  });

  it("installs a logger layer after its bootstrap dependency and before ordinary providers", async () => {
    const Early = createToken<string | undefined>("early-undefined");
    const Ordinary = createToken<string>("ordinary-order");
    const calls: string[] = [];
    @Module()
    class Target {
      static configure(options: LazyOptions<{ value: string | undefined }>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseLayer(Early, undefined)
    @UseLayer({
      token: Ordinary,
      *use() {
        calls.push("ordinary");
        return "ordinary";
      },
    })
    @UseModule(
      Target.configure(function* () {
        const value = yield* serviceKey(Early);
        calls.push(`config:${String(value)}`);
        return { value };
      }),
    )
    class Root {}
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    const prepared = await Effect.runPromise(
      new EffectRuntimeResources().prepareEffect(
        composer.prepare(Root, metadata.snapshot()),
        Scope.makeUnsafe("sequential"),
      ),
    );
    const lease = prepared.hookContext(
      Target,
      {
        config: {},
        store: new LifecycleStore(),
        result: undefined,
        get: () => {
          throw new Error("not acquired");
        },
      },
      true,
    );
    const registration = prepared.configs.get(Target)!.registrations[0]!;
    prepared.getFor(Root, LoggingService).stageInstall(lease.context, registration, {
      *layer() {
        const value: string | undefined = yield* serviceKey(Early);
        return Layer.effectDiscard(
          Effect.sync(() => {
            calls.push(`layer:${String(value)}`);
          }),
        );
      },
    });
    lease.release();
    const { services } = await Effect.runPromise(prepared.commitEffect());
    expect(services.get(Early)).toBeUndefined();
    expect(calls).toEqual(["config:undefined", "layer:undefined", "ordinary"]);
    await Effect.runPromise(prepared.closeEffect());
  });

  it("rejects prototype init accessors without evaluating them", async () => {
    let reads = 0;
    @Module()
    class Root {
      get onStartupInit() {
        reads++;
        return () => {};
      }
    }
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    await expect(
      Effect.runPromise(
        new EffectRuntimeResources().prepareEffect(
          composer.prepare(Root, metadata.snapshot()),
          Scope.makeUnsafe("sequential"),
        ),
      ),
    ).rejects.toThrow("Root.onStartupInit must be a prototype method");
    expect(reads).toBe(0);
  });

  it("rejects replacing a bootstrap binding and releases it", async () => {
    const Value = createToken<string>("acquired-bootstrap");
    const calls: string[] = [];
    @Module()
    @UseLayer({
      token: Value,
      *use() {
        return yield* Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("acquire");
            return "initial";
          }),
          () =>
            Effect.sync(() => {
              calls.push("release");
            }),
        );
      },
    })
    class Target {
      static configure(options: LazyOptions<{ value: string }>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        return { value: yield* serviceKey(Value) };
      }),
    )
    class Root {}
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    const prepared = await Effect.runPromise(
      new EffectRuntimeResources().prepareEffect(
        composer.prepare(Root, metadata.snapshot()),
        Scope.makeUnsafe("sequential"),
      ),
    );
    const lease = prepared.hookContext(
      Target,
      {
        config: {},
        store: new LifecycleStore(),
        result: undefined,
        get: () => {
          throw new Error("not acquired");
        },
      },
      true,
    );
    lease.context.useLayer({ token: Value, use: "replacement", replace: true });
    lease.release();
    await expect(Effect.runPromise(prepared.commitEffect())).rejects.toThrow(
      "Cannot replace acquired bootstrap provider",
    );
    expect(calls).toEqual(["acquire", "release"]);
  });

  it("plans only demanded dependencies and reuses service facts in final planning", () => {
    let reads = 0;
    const Input = createToken<string>("early-input");
    class Needed {}
    Object.defineProperty(Needed, Symbol.for("efkit:service-dependencies"), {
      value: Object.freeze({
        dependencies: () => {
          reads++;
          return [Input];
        },
      }),
    });
    class Unrelated {
      constructor(_missing: string) {}
    }
    @Module()
    class Root {}
    const { graph } = createModuleGraph(Root, metadata.snapshot());
    const providers: OwnedProvider[] = [
      { provider: { token: Input, use: "ready" }, owners: new Set([Root]) },
      { provider: { token: Needed, use: Needed }, owners: new Set([Root]) },
      { provider: { token: Unrelated, use: Unrelated }, owners: new Set([Root]) },
    ];
    const planner = new BootstrapProviderPlanner(providers, graph);
    expect(
      planner.demand([{ owner: Root, token: Needed, requester: "Root configuration" }]),
    ).toHaveLength(2);
    expect(reads).toBe(1);
    expect(() => planProviders(providers, graph, planner.cache)).toThrow(
      "Unrelated is a class provider and must be constructible without arguments",
    );
    expect(reads).toBe(1);
  });

  it("plans the selected factory instead of a replaced required-argument class", () => {
    class Required {
      constructor(readonly value: string) {}
    }
    @Module()
    class Root {}
    const { graph } = createModuleGraph(Root, metadata.snapshot());
    const owners = new Set([Root]);
    const providers: OwnedProvider[] = [
      { provider: { token: Required, use: Required }, owners },
      {
        provider: {
          token: Required,
          *use() {
            return new Required("explicit");
          },
          replace: true,
        },
        owners,
      },
    ];
    const plans = planProviders(providers, graph);
    expect(plans).toHaveLength(1);
    expect(plans[0]?.provider).toBe(providers[1]!.provider);
    expect(plans[0]?.dependencies).toEqual([]);
  });

  it("rejects inaccessible and missing early inputs before evaluating factories", () => {
    const Private = createToken<string>("private-input");
    const Missing = createToken<string>("late-input");
    @Module()
    class Owner {}
    @Module()
    class Consumer {}
    @Module()
    @UseModule(Owner)
    @UseModule(Consumer)
    class Root {}
    const { graph } = createModuleGraph(Root, metadata.snapshot());
    const planner = new BootstrapProviderPlanner(
      [{ provider: { token: Private, use: "secret" }, owners: new Set([Owner]) }],
      graph,
    );
    expect(() =>
      planner.demand([{ owner: Consumer, token: Private, requester: "Consumer factory" }], true),
    ).toThrow("Consumer cannot access provider: Symbol(private-input)");
    expect(() =>
      planner.demand([{ owner: Consumer, token: Missing, requester: "Consumer factory" }], true),
    ).toThrow(/Consumer factory.*late-input.*init hook/);
  });

  it("detects module tokens in the demanded closure", () => {
    const A = createToken<string>("bootstrap-a");
    @Module()
    class Root {}
    const { graph } = createModuleGraph(Root, metadata.snapshot());
    const providers: OwnedProvider[] = [
      { provider: { token: A, use: "value" } },
      { provider: { token: Root, use: Root }, owners: new Set([Root]) },
    ];
    const planner = new BootstrapProviderPlanner(providers, graph);
    expect(
      planner.demand([{ owner: Root, token: A, requester: "Root factory" }], true),
    ).toHaveLength(1);
    expect(() =>
      planner.demand([{ owner: Root, token: Root, requester: "Root factory" }], true),
    ).toThrow("Root factory cannot use Root before configuration resolves");
  });

  it("stages declarations only inside an active, owner-scoped init context", () => {
    const Value = createToken<string | undefined>("staged-value");
    @Module()
    class Consumer {}
    @Module()
    @UseModule(Consumer)
    class Root {}
    const { graph } = createModuleGraph(Root, metadata.snapshot());
    const queue = createDeclarationQueue(graph, new Set(), () => {
      throw new Error("not acquired");
    });
    const base = {
      config: {},
      store: new LifecycleStore(),
      result: "initial" as unknown,
      get: () => {
        throw new Error("not acquired");
      },
    };
    const lease = queue.hookContext(Consumer, base, true);
    lease.context.result = "changed";
    expect(base.result).toBe("changed");
    lease.context.useLayer(Value, undefined);
    lease.release();
    expect(() => lease.context.useLayer(Value, "late")).toThrow(/active init hook/);
    const sealed = queue.seal([]);
    expect(sealed.providers[0]?.provider).toMatchObject({ token: Value, use: undefined });
    expect(() => queue.seal([])).toThrow("already sealed");
  });

  it("acquires a bootstrap dependency once and reuses it through commit and close", async () => {
    const Early = createToken<number>("early-resource");
    const Late = createToken<string>("late-resource");
    const calls: string[] = [];
    @Module()
    @UseLayer({
      token: Early,
      *use() {
        return yield* Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("acquire");
            return 7;
          }),
          () =>
            Effect.sync(() => {
              calls.push("release");
            }),
        );
      },
    })
    class Target {
      read() {
        return readEarly(this);
      }
      static configure(options: LazyOptions<{ value: number }>) {
        return { module: Target, options };
      }
      onStartupInit(_config: unknown, context: StagedHookContext) {
        calls.push("init");
        context.useLayer(Late, "ready");
      }
    }
    const readEarly = methodDependency(
      Object.getOwnPropertyDescriptor(Target.prototype, "read")!.value,
      Early,
    );
    @Module()
    @UseModule(
      Target.configure(function* () {
        return { value: yield* serviceKey(Early) };
      }),
    )
    class Root {}
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    const resources = new EffectRuntimeResources();
    const scope = Scope.makeUnsafe("sequential");
    const startup = composer.prepare(Root, metadata.snapshot());
    const prepared = await Effect.runPromise(resources.prepareEffect(startup, scope));
    expect(calls).toEqual(["acquire"]);
    expect(prepared.configs.get(Target)?.registrations[0]?.options).toEqual({ value: 7 });
    const instance = prepared.getFor(Target, Target);
    expect(instance.read()).toBe(7);
    const base = {
      config: {},
      store: new LifecycleStore(),
      result: undefined,
      get: () => {
        throw new Error("not acquired");
      },
    };
    const lease = prepared.hookContext(Target, base, true);
    instance.onStartupInit(prepared.configs.get(Target), lease.context);
    lease.release();
    const committed = await Effect.runPromise(prepared.commitEffect());
    expect(committed.services.get(Late)).toBe("ready");
    expect(committed.services.get(Early)).toBe(7);
    expect(calls).toEqual(["acquire", "init"]);
    await Effect.runPromise(prepared.closeEffect());
    expect(calls).toEqual(["acquire", "init", "release"]);
  });

  it("releases bootstrap resources when an ordinary factory fails at acquisition", async () => {
    const Early = createToken<number>("early-resource-failure");
    const Missing = createToken<string>("late-missing");
    const Ordinary = createToken<string>("ordinary-failure");
    const calls: string[] = [];
    @Module()
    @UseLayer({
      token: Early,
      *use() {
        return yield* Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("acquire");
            return 1;
          }),
          () =>
            Effect.sync(() => {
              calls.push("release");
            }),
        );
      },
    })
    class Target {
      static configure(options: LazyOptions<{ value: number }>) {
        return { module: Target, options };
      }
      onStartupInit() {
        calls.push("init");
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        return { value: yield* serviceKey(Early) };
      }),
    )
    class Root {}
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    const resources = new EffectRuntimeResources();
    const scope = Scope.makeUnsafe("sequential");
    const prepared = await Effect.runPromise(
      resources.prepareEffect(composer.prepare(Root, metadata.snapshot()), scope),
    );
    const base = {
      config: {},
      store: new LifecycleStore(),
      result: undefined,
      get: () => {
        throw new Error("not acquired");
      },
    };
    const lease = prepared.hookContext(Target, base, true);
    prepared.getFor(Target, Target).onStartupInit();
    lease.context.useLayer({
      token: Ordinary,
      *use() {
        calls.push("ordinary");
        return yield* serviceKey(Missing);
      },
    });
    lease.release();
    await expect(Effect.runPromise(prepared.commitEffect())).rejects.toThrow("Missing provider");
    expect(calls).toEqual(["acquire", "init", "ordinary", "release"]);
  });

  it("makes app settings available before local module options resolve", async () => {
    let seen: unknown;
    let local: unknown;
    @Module()
    class Target {
      static configure(options: LazyOptions<{ value: string }>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        const config = yield* serviceKey(ConfigService);
        seen = config.app.app?.name;
        local = config.getModuleConfig();
        return { value: String(config.app.app?.name) };
      }),
    )
    class Root {}
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    const resources = new EffectRuntimeResources();
    const scope = Scope.makeUnsafe("sequential");
    const startup = {
      ...composer.prepare(Root, metadata.snapshot()),
      applicationConfig: { app: { name: "application" } },
    };
    const prepared = await Effect.runPromise(resources.prepareEffect(startup, scope));
    expect(seen).toBe("application");
    expect(local).toEqual([]);
    expect(prepared.configs.get(Target)?.registrations[0]?.options).toEqual({
      value: "application",
    });
    await Effect.runPromise(prepared.closeEffect());
  });

  it("lets a generator read a module's configuration once all of it is resolved", async () => {
    const Probe = createToken<readonly unknown[]>("probe");
    @Module()
    @UseLayer({
      token: Probe,
      *use() {
        return (yield* serviceKey(ConfigService)).getModuleConfig();
      },
    })
    class Pending {
      static configure(options: LazyOptions<{ value: string }>) {
        return { module: Pending, options };
      }
    }
    @Module()
    class Reader {
      static configure(options: LazyOptions<{ value: unknown }>) {
        return { module: Reader, options };
      }
    }
    @Module()
    @UseModule(Pending.configure({ value: "first" }))
    @UseModule(
      Reader.configure(function* () {
        return { value: yield* serviceKey(Probe) };
      }),
    )
    class Settled {}
    @Module()
    @UseModule(
      Pending.configure(function* () {
        return { value: String((yield* serviceKey(Probe)).length) };
      }),
    )
    class Unsettled {}
    const prepare = async (root: typeof Settled) => {
      const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
      const startup = { ...composer.prepare(root, metadata.snapshot()), applicationConfig: {} };
      return Effect.runPromise(
        new EffectRuntimeResources().prepareEffect(startup, Scope.makeUnsafe("sequential")),
      );
    };
    const prepared = await prepare(Settled);
    expect(prepared.configs.get(Reader)?.registrations[0]?.options).toEqual({
      value: [{ value: "first" }],
    });
    await Effect.runPromise(prepared.closeEffect());
    await expect(prepare(Unsettled)).rejects.toThrow("not resolved during bootstrap");
  });

  it("rejects an inaccessible config input before acquiring it or running the factory", async () => {
    const Private = createToken<string>("private-bootstrap");
    const calls: string[] = [];
    @Module()
    @UseLayer({
      token: Private,
      *use() {
        calls.push("acquire");
        return "value";
      },
    })
    class Hidden {}
    @Module()
    class Target {
      static configure(options: LazyOptions<{ value: string }>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        const value: string = yield* serviceKey(Private);
        calls.push("factory");
        return { value };
      }),
    )
    class Importer {}
    @Module()
    @UseModule(Hidden)
    @UseModule(Importer)
    class Root {}
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    const resources = new EffectRuntimeResources();
    await expect(
      Effect.runPromise(
        resources.prepareEffect(
          composer.prepare(Root, metadata.snapshot()),
          Scope.makeUnsafe("sequential"),
        ),
      ),
    ).rejects.toThrow(/Importer cannot access provider.*private-bootstrap/);
    expect(calls).toEqual([]);
  });

  it("rejects an init dependency first declared by its own init before construction", async () => {
    const Late = createToken<string>("init-only");
    let constructed = false;
    @Module()
    class Root {
      constructor() {
        constructed = true;
      }
      onStartupInit(_config: unknown, context: StagedHookContext) {
        context.useLayer(Late, "too late");
      }
    }
    methodDependency(Object.getOwnPropertyDescriptor(Root.prototype, "onStartupInit")!.value, Late);
    const composer = new DefaultModuleComposer(createModuleRuntime().lifecycle);
    const resources = new EffectRuntimeResources();
    await expect(
      Effect.runPromise(
        resources.prepareEffect(
          composer.prepare(Root, metadata.snapshot()),
          Scope.makeUnsafe("sequential"),
        ),
      ),
    ).rejects.toThrow(/Root\.onStartupInit.*init-only.*init hook/);
    expect(constructed).toBe(false);
  });
});
