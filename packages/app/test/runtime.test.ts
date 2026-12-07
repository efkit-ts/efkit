import type {
  ApplicationContext,
  ApplicationHookContext,
  InjectionToken,
  ModuleConfig,
} from "@efkit/core";
import type { Provider } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/contracts";
import {
  createToken,
  DIContainer,
  Module,
  ProviderModule,
  serviceKey,
  UseLayer,
  UseModule,
} from "@efkit/core";
import { methodDependency } from "@efkit/core/extension";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { createApplication } from "../src/index.js";

describe("application composition", () => {
  it("reports invalid provider token and class types as TypeError", async () => {
    class Service {}
    const providers: Provider[] = [
      // @ts-expect-error Provider tokens must be classes, symbols or Effect keys.
      { token: "invalid", use: 1 },
      // @ts-expect-error A removed binding kind is rejected.
      { token: Service, useClass: Service },
    ];
    for (const provider of providers) {
      @Module()
      class Root {}
      UseModule(ProviderModule.configure({ provide: [provider] }))(Root);
      await expect(Effect.runPromise(createApplication(Root))).rejects.toBeInstanceOf(TypeError);
    }
  });

  it("resolves a service handed to many modules only from its receivers", async () => {
    class SharedService {}
    const instances: SharedService[] = [];
    const contributors = Array.from(
      { length: 40 },
      () =>
        class Contributor {
          onStartupInit(config: ModuleConfig, context: ApplicationHookContext) {
            context.useLayer(SharedService, config.registrations[0]!);
          }
          onStartupStart(_config: unknown, context: ApplicationContext) {
            instances.push(context.get(SharedService));
          }
        },
    );
    for (const module of contributors) {
      Module()(module);
    }
    let rootService: SharedService | undefined;
    @Module()
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        rootService = context.get(SharedService);
      }
    }
    for (const module of contributors) {
      UseModule(module)(Root);
    }
    await Effect.runPromise(createApplication(Root));
    expect(instances).toHaveLength(40);
    expect(new Set(instances).size).toBe(1);
    expect(rootService).toBe(instances[0]);
    @Module()
    class Outsider {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        context.get(SharedService);
      }
    }
    @Module()
    class InvalidRoot {}
    UseModule(Outsider)(InvalidRoot);
    for (const module of contributors) {
      UseModule(module)(InvalidRoot);
    }
    await expect(Effect.runPromise(createApplication(InvalidRoot))).rejects.toThrow(
      "Outsider cannot access provider: SharedService",
    );
  });

  it("awaits virtual thenable providers once before initializing dependents", async () => {
    const Value = createToken<string>("thenable-value");
    const ready = Promise.resolve("ready");
    let reads = 0;
    const thenable = new Proxy<PromiseLike<string>>(
      // oxlint-disable-next-line unicorn/no-thenable -- Exercise a supported PromiseLike provider.
      { then: ready.then.bind(ready) },
      {
        has(target, key) {
          return key === "then" ? false : Reflect.has(target, key);
        },
        get(target, key, receiver) {
          if (key === "then") {
            reads++;
          }
          return Reflect.get(target, key, receiver);
        },
      },
    );
    @Module()
    @UseLayer({
      token: Value,
      *use() {
        return (yield thenable) as string;
      },
    })
    class Root {
      onStartupStart(_config: unknown, context: { get<T>(token: InjectionToken<T>): T }) {
        expect(context.get(Value)).toBe("ready");
      }
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        expect(context.get(Value)).toBe("ready");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(reads).toBe(1);
  });

  it("keeps deferred DI resolutions lazy through startup and checks closure on reuse", async () => {
    const Value = createToken<string>("deferred-value");
    const Lookup = createToken<Effect.Effect<string, unknown>>("deferred-lookup");
    @Module()
    @UseLayer(Value, "value")
    @UseLayer({
      token: Lookup,
      *use() {
        return (yield* serviceKey(DIContainer)).resolve(Value);
      },
    })
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        deferred = context.get(Lookup);
        initialized = context.get(DIContainer).resolve(Value);
        return Effect.gen(function* () {
          expect(yield* deferred).toBe("value");
          expect(yield* initialized).toBe("value");
        });
      }
    }
    let deferred!: Effect.Effect<string, unknown>;
    let initialized!: Effect.Effect<string, unknown>;
    await Effect.runPromise(createApplication(Root));
    await expect(Effect.runPromise(deferred)).rejects.toThrow("closed");
    await expect(Effect.runPromise(initialized)).rejects.toThrow("closed");
  });

  it("reuses a module imported by several owners", async () => {
    const Value = createToken<string>("shared-module-value");
    const instances: object[] = [];
    let starts = 0;
    @Module()
    @UseLayer(Value, "database")
    class Database {
      onStartupInit() {
        starts++;
      }
    }
    @Module({ deps: [Database] })
    @UseModule(Database)
    class First {
      onStartupStart(_config: unknown, context: { get<T>(token: InjectionToken<T>): T }) {
        instances.push({ value: context.get(Value) });
      }
    }
    @Module({ deps: [Database] })
    @UseModule(Database)
    class Second {
      onStartupStart(_config: unknown, context: { get<T>(token: InjectionToken<T>): T }) {
        instances.push({ value: context.get(Value) });
      }
    }
    @Module()
    @UseModule(First)
    @UseModule(Second)
    @UseModule(Database)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(starts).toBe(1);
    expect(instances).toEqual([{ value: "database" }, { value: "database" }]);
  });

  it("registers a class-global module once for two parents and hands it both registrations in order", async () => {
    const seen: string[] = [];
    let starts = 0;
    let siblingSaw: unknown;
    @Module({ visibility: "global" })
    class Shared {
      static configure(options: LazyOptions<string>) {
        return { module: Shared, options };
      }
      onStartupStart(config: ModuleConfig<string>) {
        starts++;
        seen.push(...config.registrations.map(({ owner, options }) => `${owner.name}:${options}`));
      }
    }
    @Module()
    @UseModule(Shared.configure("first"))
    class First {}
    @Module()
    @UseModule(Shared.configure("second"))
    class Second {}
    @Module()
    class Sibling {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        // The class declaration alone makes Shared visible to a module that never imported it.
        siblingSaw = context.get(Shared);
      }
    }
    @Module()
    @UseModule(First)
    @UseModule(Second)
    @UseModule(Sibling)
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        rootSaw = context.get(Shared);
      }
    }
    let rootSaw: unknown;
    await Effect.runPromise(createApplication(Root));
    expect(starts).toBe(1);
    expect(seen).toEqual(["First:first", "Second:second"]);
    expect(siblingSaw).toBe(rootSaw);
  });

  it("does not import a module merely because it is required", async () => {
    let acquired = false;
    @Module()
    @UseLayer({
      token: Symbol("unimported"),
      *use() {
        acquired = true;
      },
    })
    class Database {}
    @Module({ deps: [Database] })
    class Feature {}
    @Module()
    @UseModule(Feature)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Feature requires inaccessible module: Database",
    );
    expect(acquired).toBe(false);
  });

  it("passes repeated module configurations together before acquiring resources", async () => {
    const Connection = createToken<string>("configured-connection");
    const seen: string[][] = [];
    let acquisitions = 0;
    @Module()
    class Database {
      static configure(options: LazyOptions<{ url: string }>) {
        return { module: Database, options };
      }
      onStartupInit(config: ModuleConfig<{ url: string }>, context: ApplicationHookContext) {
        const options = config.registrations.flatMap(({ options }) => (options ? [options] : []));
        seen.push(options.map((option) => option.url));
        if (new Set(options.map((option) => option.url)).size !== 1) {
          throw new Error("Conflicting database configuration");
        }
        context.useLayer({
          token: Connection,
          *use() {
            acquisitions++;
            return options[0]!.url;
          },
        });
      }
    }
    @Module()
    @UseModule(Database.configure({ url: "one" }))
    class First {}
    @Module()
    @UseModule(Database.configure({ url: "one" }))
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(seen).toEqual([["one", "one"]]);
    expect(acquisitions).toBe(1);

    @Module()
    @UseModule(Database.configure({ url: "two" }))
    class Different {}
    @Module()
    @UseModule(First)
    @UseModule(Different)
    class Conflicting {}
    await expect(Effect.runPromise(createApplication(Conflicting))).rejects.toThrow(
      "Conflicting database configuration",
    );
    expect(acquisitions).toBe(1);
  });

  it("allows shared and class-global module requirements and initializes dependencies first", async () => {
    const Data = createToken<string>("shared-data");
    const calls: string[] = [];
    @Module()
    @UseLayer(Data, "database")
    class Database {
      onStartupInit() {
        calls.push("database");
      }
    }
    @Module({ deps: [Database] })
    class Feature {
      get data() {
        return readData(this);
      }
      onStartupInit() {
        calls.push("feature");
      }
    }
    const readData = methodDependency(
      Object.getOwnPropertyDescriptor(Feature.prototype, "onStartupInit")!.value,
      Data,
    );
    @Module()
    @UseModule(Feature)
    @UseModule(Database, { shared: true })
    class SharedRoot {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        featureData = context.get(Feature).data;
      }
    }
    let featureData: string | undefined;
    await Effect.runPromise(createApplication(SharedRoot));
    expect(calls).toEqual(["database", "feature"]);
    expect(featureData).toBe("database");

    // Application-wide reach is a declaration of the module itself, not of one import.
    @Module({ visibility: "global" })
    @UseLayer(Data, "global")
    class GlobalDatabase {
      onStartupInit() {
        calls.push("global database");
      }
    }
    @Module({ deps: [GlobalDatabase] })
    class GlobalFeature {
      onStartupInit() {
        calls.push("global feature");
      }
    }
    @Module()
    @UseModule(GlobalFeature)
    @UseModule(GlobalDatabase)
    class GlobalRoot {}
    calls.length = 0;
    await Effect.runPromise(createApplication(GlobalRoot));
    expect(calls).toEqual(["global database", "global feature"]);

    @Module()
    @UseModule(Feature)
    @UseModule(Database)
    class PrivateRoot {}
    await expect(Effect.runPromise(createApplication(PrivateRoot))).rejects.toThrow(
      "Feature requires inaccessible module: Database",
    );
  });

  it("rejects module dependency cycles before acquiring providers", async () => {
    let acquired = false;
    @Module({ deps: () => [Second] })
    @UseLayer({
      token: Symbol("resource"),
      *use() {
        acquired = true;
      },
    })
    class First {}
    @Module({ deps: () => [First] })
    class Second {}
    @Module()
    @UseModule(First, { shared: true })
    @UseModule(Second, { shared: true })
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Module cycle: First -> Second -> First",
    );
    expect(acquired).toBe(false);
  });

  it("restricts provider dependencies to the importing module", async () => {
    const Secret = createToken<string>("private-secret");
    const Consumer = createToken<string>("consumer");
    let completed = false;
    @Module()
    @UseLayer(Secret, "secret")
    class Private {}
    @Module()
    @UseModule(Private)
    class Parent {}
    @Module()
    @UseLayer({
      token: Consumer,
      *use() {
        const secret = yield* serviceKey(Secret);
        completed = true;
        return secret;
      },
    })
    class Sibling {}
    @Module()
    @UseModule(Parent)
    @UseModule(Sibling)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Sibling cannot access provider",
    );
    expect(completed).toBe(false);
  });

  it("does not re-export a module's private imports to its parent", async () => {
    @Module()
    class Database {}
    @Module()
    @UseModule(Database)
    class Feature {}
    @Module()
    @UseModule(Feature)
    class Root {
      read() {}
    }
    methodDependency(Object.getOwnPropertyDescriptor(Root.prototype, "read")!.value, Database);
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Root cannot access provider: Database",
    );
  });

  it("does not grant a shared dependency through only one of several parents", async () => {
    @Module()
    class Database {}
    @Module({ deps: [Database] })
    class Feature {}
    @Module()
    @UseModule(Feature)
    @UseModule(Database, { shared: true })
    class First {}
    @Module()
    @UseModule(Feature)
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Feature requires inaccessible module: Database",
    );
  });

  it("keeps shared ancestors private through a diamond while preserving shared peers", async () => {
    const Secret = createToken<string>("ancestor-secret");
    const Peer = createToken<string>("shared-peer");
    let acquired = false;
    let observed: unknown;
    @Module()
    class Child {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        expect(acquired).toBe(true);
        expect(context.get(Peer)).toBe("peer");
        try {
          context.get(Secret);
        } catch (error) {
          observed = error;
        }
      }
    }
    @Module()
    @UseLayer({
      token: Secret,
      *use() {
        acquired = true;
        return "secret";
      },
    })
    @UseModule(Child)
    class Parent {}
    @Module()
    @UseModule(Child)
    class Bridge {}
    @Module()
    @UseLayer(Peer, "peer")
    class Database {}
    @Module()
    @UseModule(Parent, { shared: true })
    @UseModule(Bridge)
    @UseModule(Database, { shared: true })
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        rootSecret = context.get(Secret);
      }
    }
    let rootSecret: string | undefined;
    await Effect.runPromise(createApplication(Root));
    expect(observed).toBeInstanceOf(Error);
    expect(String(observed)).toContain("Child cannot access provider");
    expect(rootSecret).toBe("secret");
  });

  it("allows a child to use a class-global ancestor", async () => {
    const Value = createToken<string>("global-ancestor");
    let observed: string | undefined;
    @Module()
    class Child {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        observed = context.get(Value);
      }
    }
    @Module({ visibility: "global" })
    @UseLayer(Value, "global")
    @UseModule(Child)
    class Parent {}
    @Module()
    @UseModule(Parent)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(observed).toBe("global");
  });

  it.each(["method", "factory"] as const)(
    "rejects a child %s dependency on an already acquired shared ancestor",
    async (kind) => {
      const Secret = createToken<string>("acquired-parent-secret");
      const Consumer = createToken<string>("child-consumer");
      let acquired = false;
      @Module()
      class Child {
        read() {}
      }
      if (kind === "method") {
        methodDependency(Object.getOwnPropertyDescriptor(Child.prototype, "read")!.value, Secret);
      } else {
        UseLayer({
          token: Consumer,
          *use() {
            return yield* serviceKey(Secret);
          },
        })(Child);
      }
      @Module()
      @UseLayer({
        token: Secret,
        *use() {
          acquired = true;
          return "secret";
        },
      })
      @UseModule(Child)
      class Parent {
        onStartupInit() {}
      }
      methodDependency(
        Object.getOwnPropertyDescriptor(Parent.prototype, "onStartupInit")!.value,
        Secret,
      );
      @Module()
      @UseModule(Parent, { shared: true })
      class Root {}
      await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
        "Child cannot access provider",
      );
      expect(acquired).toBe(true);
    },
  );

  it("rejects child container lookup and dynamic injection of a shared ancestor", async () => {
    const Secret = createToken<string>("container-parent-secret");
    const Dynamic = createToken<string>("container-child-dynamic");
    let acquired = false;
    let lookupError: unknown;
    let registrationError: unknown;
    @Module()
    class Child {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        const container = context.get(DIContainer);
        return Effect.gen(function* () {
          lookupError = yield* Effect.flip(container.resolve(Secret));
          registrationError = yield* Effect.flip(
            container.register({
              token: Dynamic,
              *use() {
                return yield* serviceKey(Secret);
              },
            }),
          );
        });
      }
    }
    @Module()
    @UseLayer({
      token: Secret,
      *use() {
        acquired = true;
        return "secret";
      },
    })
    @UseModule(Child)
    class Parent {}
    @Module()
    @UseModule(Parent, { shared: true })
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(acquired).toBe(true);
    expect(String(lookupError)).toContain("Child cannot access provider");
    expect(String(registrationError)).toContain("Child cannot access provider");
  });

  it("checks module visibility when resolving services in hooks", async () => {
    const Secret = createToken<string>("hook-private");
    @Module()
    @UseLayer(Secret, "secret")
    class Private {}
    @Module()
    @UseModule(Private)
    class Parent {}
    @Module()
    class Sibling {
      onStartupStart(_config: unknown, context: { get<T>(token: InjectionToken<T>): T }) {
        context.get(Secret);
      }
    }
    @Module()
    @UseModule(Parent)
    @UseModule(Sibling)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Sibling cannot access provider",
    );
  });

  it("scopes injected containers and dynamic registrations to the owning module", async () => {
    const Secret = createToken<string>("private-secret");
    const Dynamic = createToken<string>("private-dynamic");
    @Module()
    class First {
      read() {
        return readFirst(this);
      }
    }
    const readFirst = methodDependency(
      Object.getOwnPropertyDescriptor(First.prototype, "read")!.value,
      DIContainer,
    );
    @Module()
    @UseLayer(Secret, "secret")
    class Second {
      read() {
        return readSecond(this);
      }
    }
    const readSecond = methodDependency(
      Object.getOwnPropertyDescriptor(Second.prototype, "read")!.value,
      DIContainer,
    );
    @Module()
    @UseModule(First)
    @UseModule(Second)
    @UseModule(ProviderModule)
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        const first = context.get(First).read();
        const second = context.get(Second).read();
        return Effect.gen(function* () {
          expect(String(yield* Effect.flip(first.resolve(Secret)))).toContain(
            "cannot access provider",
          );
          expect(
            String(
              yield* Effect.flip(
                first.register({
                  token: Dynamic,
                  *use() {
                    return yield* serviceKey(Secret);
                  },
                }),
              ),
            ),
          ).toContain("cannot access provider");
          yield* first.register({ token: Dynamic, use: "dynamic" });
          expect(String(yield* Effect.flip(second.resolve(Dynamic)))).toContain(
            "cannot access provider",
          );
          expect(yield* first.resolve(Dynamic)).toBe("dynamic");
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("injects an Effect DI container", async () => {
    const Value = createToken<string>("dynamic");
    const Derived = createToken<string>("derived");
    const calls: string[] = [];
    @Module()
    @UseModule(ProviderModule)
    class Root {
      onStartupStart() {
        return Effect.gen({ self: this }, function* () {
          yield* readContainer(this).register({ token: Value, use: "value" });
          yield* readContainer(this).register({
            token: Derived,
            *use() {
              const value: string = yield* serviceKey(Value);
              return yield* Effect.acquireRelease(Effect.succeed(`${value}:derived`), () =>
                Effect.sync(() => {
                  calls.push("released");
                }),
              );
            },
          });
        });
      }
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        container = context.get(DIContainer);
        expect(container).toBe(readContainer(this));
        return Effect.gen(function* () {
          expect(yield* container.resolve(Derived)).toBe("value:derived");
          expect(context.get(Derived)).toBe("value:derived");
        });
      }
    }
    let container!: DIContainer;
    const readContainer = methodDependency(
      Object.getOwnPropertyDescriptor(Root.prototype, "onStartupStart")!.value,
      DIContainer,
    );
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["released"]);
    await expect(Effect.runPromise(container.resolve(Value))).rejects.toThrow("closed");
  });

  it("rolls back failed dynamic acquisitions and permits a retry", async () => {
    const Resource = createToken<string>("dynamic-resource");
    const calls: string[] = [];
    const failure = new Error("acquire failed");
    @Module()
    @UseModule(ProviderModule)
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        const container = context.get(DIContainer);
        return Effect.gen(function* () {
          expect(
            yield* Effect.flip(
              container.register({
                token: Resource,
                *use() {
                  yield* Effect.acquireRelease(Effect.succeed("resource"), () =>
                    Effect.sync(() => {
                      calls.push("released");
                    }),
                  );
                  return yield* Effect.fail(failure);
                },
              }),
            ),
          ).toBe(failure);
          expect(calls).toEqual(["released"]);
          yield* container.register({ token: Resource, use: "retry" });
          expect(yield* container.resolve(Resource)).toBe("retry");
          expect(
            String(yield* Effect.flip(container.register({ token: Resource, use: "duplicate" }))),
          ).toContain("Duplicate provider");
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("isolates container bindings between applications", async () => {
    const Value = createToken<string>("isolated-value");
    const contexts: ApplicationContext[] = [];
    const releases: (() => void)[] = [];
    const entered: (() => void)[] = [];
    const started = Array.from(
      { length: 2 },
      () =>
        new Promise<void>((resolve) => {
          entered.push(resolve);
        }),
    );
    @Module()
    @UseModule(ProviderModule)
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        contexts.push(context);
        entered[contexts.length - 1]!();
        return Effect.promise(
          () =>
            new Promise<void>((resolve) => {
              releases.push(resolve);
            }),
        );
      }
    }
    const program = createApplication(Root);
    const first = Effect.runPromise(program);
    await started[0];
    const second = Effect.runPromise(program);
    await started[1];
    const firstContainer = contexts[0]!.get(DIContainer);
    const secondContainer = contexts[1]!.get(DIContainer);
    expect(firstContainer).not.toBe(secondContainer);
    await Effect.runPromise(firstContainer.register({ token: Value, use: "first" }));
    await expect(Effect.runPromise(secondContainer.resolve(Value))).rejects.toThrow(
      "Missing provider",
    );
    releases[0]!();
    await first;
    await expect(
      Effect.runPromise(firstContainer.register({ token: Value, use: "late" })),
    ).rejects.toThrow("closed");
    await Effect.runPromise(secondContainer.register({ token: Value, use: "second" }));
    expect(contexts[1]!.get(Value)).toBe("second");
    releases[1]!();
    await second;
  });

  it("injects the provider module's container into another module", async () => {
    const Value = createToken<string>("module-value");
    @Module()
    @UseModule(ProviderModule)
    class Providers {}
    @Module()
    class Consumer {
      onStartupStart() {
        return readContainer(this).register({ token: Value, use: "registered" });
      }
    }
    const readContainer = methodDependency(
      Object.getOwnPropertyDescriptor(Consumer.prototype, "onStartupStart")!.value,
      DIContainer,
    );
    @Module()
    @UseModule(Providers)
    @UseModule(Consumer)
    @UseModule(ProviderModule, { shared: true })
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        expect(readContainer(context.get(Consumer))).not.toBe(context.get(DIContainer));
        expect(context.get(Value)).toBe("registered");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("supports unrelated concurrent registrations but requires committed dependencies", async () => {
    const Pending = createToken<string>("pending");
    const Independent = createToken<string>("independent");
    const Dependent = createToken<string>("dependent");
    let entered!: () => void;
    let finish!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let context!: ApplicationContext;
    let ready!: () => void;
    let stop!: () => void;
    const startedApplication = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const runningApplication = new Promise<void>((resolve) => {
      stop = resolve;
    });
    @Module()
    @UseModule(ProviderModule)
    class Root {
      onApplicationExecute(_config: unknown, current: ApplicationContext) {
        context = current;
        ready();
        return Effect.promise(() => runningApplication);
      }
    }
    const app = Effect.runPromise(createApplication(Root));
    await startedApplication;
    const container = context.get(DIContainer);
    const registering = Effect.runPromise(
      container.register({
        token: Pending,
        async *use() {
          entered();
          await gate;
          return "pending";
        },
      }),
    );
    await started;
    await Effect.runPromise(container.register({ token: Independent, use: "independent" }));
    const dependent = {
      token: Dependent,
      *use() {
        return `${yield* serviceKey(Pending)}:dependent`;
      },
    };
    await expect(Effect.runPromise(container.register(dependent))).rejects.toThrow(
      "Missing provider",
    );
    finish();
    await registering;
    await Effect.runPromise(container.register(dependent));
    expect(context.get(Independent)).toBe("independent");
    expect(context.get(Dependent)).toBe("pending:dependent");
    stop();
    await app;
  });

  it("validates dynamic dependencies and releases dependents before dependencies", async () => {
    const Base = createToken<string>("dynamic-base");
    const Derived = createToken<string>("dynamic-derived");
    const Resource = createToken<string>("dynamic-resource");
    const calls: string[] = [];
    @Module()
    @UseLayer(Base, "static")
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        const container = context.get(DIContainer);
        return Effect.gen(function* () {
          expect(
            String(yield* Effect.flip(container.register({ token: Base, use: "duplicate" }))),
          ).toContain("Duplicate provider");
          expect(
            String(
              yield* Effect.flip(
                container.register({
                  token: Derived,
                  *use() {
                    return (yield* serviceKey(Symbol("missing"))) as string;
                  },
                }),
              ),
            ),
          ).toContain("Missing provider");
          yield* container.register({
            token: Resource,
            *use() {
              return yield* serviceKey(Base);
            },
            dispose: () => {
              calls.push("resource");
            },
          });
          yield* container.register({
            token: Derived,
            *use() {
              return `${yield* serviceKey(Resource)}:derived`;
            },
            dispose: () => {
              calls.push("derived");
            },
          });
          expect(context.get(Derived)).toBe("static:derived");
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["derived", "resource"]);
  });

  it("reports an uninitialized container during static provider acquisition", async () => {
    const Value = createToken<string>("static-acquisition");
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          {
            token: Value,
            *use() {
              return yield* (yield* serviceKey(DIContainer)).resolve(Value);
            },
          },
        ],
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "DI container is not initialized",
    );
  });

  it("waits for in-flight dynamic acquisition during shutdown and releases it", async () => {
    const Resource = createToken<string>("pending-resource");
    let entered!: () => void;
    let finish!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const calls: string[] = [];
    let container!: DIContainer;
    let ready!: () => void;
    let stop!: () => void;
    let stopping!: () => void;
    const startedApplication = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const runningApplication = new Promise<void>((resolve) => {
      stop = resolve;
    });
    const stoppingApplication = new Promise<void>((resolve) => {
      stopping = resolve;
    });
    @Module()
    @UseModule(ProviderModule)
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        container = context.get(DIContainer);
        ready();
        return Effect.promise(() => runningApplication);
      }
      onShutdownStop() {
        stopping();
      }
    }
    const app = Effect.runPromise(createApplication(Root));
    await startedApplication;
    const registering = Effect.runPromise(
      container.register({
        token: Resource,
        *use() {
          return yield* Effect.acquireRelease(
            Effect.gen(function* () {
              entered();
              yield* Effect.promise(() => gate);
              calls.push("acquired");
              return "resource";
            }),
            () =>
              Effect.sync(() => {
                calls.push("released");
              }),
          );
        },
      }),
    ).catch((error: unknown) => error);
    await started;
    await expect(
      Effect.runPromise(container.register({ token: Resource, use: "duplicate" })),
    ).rejects.toThrow("Duplicate provider");
    let stopped = false;
    stop();
    const shutdown = app.then(() => {
      stopped = true;
    });
    await stoppingApplication;
    expect(stopped).toBe(false);
    finish();
    expect(await registering).toBeInstanceOf(Error);
    await shutdown;
    expect(calls).toEqual(["acquired", "released"]);
  });

  it("supports class bindings and shorthand class providers with injection", async () => {
    abstract class Repository {
      abstract read(): string;
    }
    // @ts-expect-error A shorthand class provider must be constructible.
    UseLayer(Repository);
    class SqlRepository extends Repository {
      read() {
        return "value";
      }
    }
    class Service {
      read() {
        return readRepository(this);
      }
    }
    const readRepository = methodDependency(
      Object.getOwnPropertyDescriptor(Service.prototype, "read")!.value,
      Repository,
    );
    const calls: string[] = [];
    @Module()
    @UseLayer({
      token: Repository,
      use: SqlRepository,
      dispose: () => {
        calls.push("disposed");
      },
    })
    @UseLayer(Service)
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        expect(context.get(Repository)).toBeInstanceOf(SqlRepository);
        expect(context.get(Service).read()).toBe(context.get(Repository));
        expect(context.get(Service).read().read()).toBe("value");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["disposed"]);
  });

  it("rejects providers with conflicting binding kinds", async () => {
    class Service {}
    @Module()
    class Root {}
    UseLayer({ token: Service, use: Service, useLayer: Layer.effectDiscard(Effect.void) })(Root);
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "must have exactly one binding",
    );
  });

  it("registers repeated value and descriptor providers alongside existing grouped providers", async () => {
    const Value = createToken<string>("value");
    // @ts-expect-error The value must match the token type.
    UseLayer(Value, 123);
    const FunctionValue = createToken<() => string>("function");
    const Empty = createToken<undefined>("empty");
    const Derived = createToken<string>("derived");
    const getValue = () => "not a factory";
    const calls: string[] = [];
    @Module()
    @UseLayer(Value, "value")
    @UseLayer(FunctionValue, getValue)
    @UseLayer(Empty, undefined)
    @UseLayer({
      token: Derived,
      *use() {
        return `${yield* serviceKey(Value)}:derived`;
      },
      dispose: () => {
        calls.push("disposed");
      },
    })
    @UseModule(ProviderModule.configure({ provide: [{ token: Symbol("grouped"), use: 1 }] }))
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        expect(context.get(Value)).toBe("value");
        expect(context.get(FunctionValue)).toBe(getValue);
        expect(context.get(Empty)).toBeUndefined();
        expect(context.get(Derived)).toBe("value:derived");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["disposed"]);
  });

  it("validates shorthand providers together with grouped providers", async () => {
    const Value = createToken<string>("value");
    @Module()
    @UseLayer(Value, "one")
    @UseModule(ProviderModule.configure({ provide: [{ token: Value, use: "two" }] }))
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("Duplicate provider");
  });

  it("initializes shared dependencies once and releases dependents first", async () => {
    const calls: string[] = [];
    const Config: InjectionToken<string> = Symbol("Config");
    @Module()
    class Database {
      constructor(readonly config: string) {}
    }
    class Repository {
      constructor(readonly database: Database) {}
    }
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          { token: Config, use: "test" },
          {
            token: Database,
            *use() {
              calls.push("database acquired");
              return new Database(yield* serviceKey(Config));
            },
            dispose: () => {
              calls.push("database released");
            },
          },
          {
            token: Repository,
            *use() {
              return new Repository(yield* serviceKey(Database));
            },
            dispose: () => {
              calls.push("repository released");
            },
          },
        ],
      }),
    )
    class Shared {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        expect(context.get(Config)).toBe("test");
        expect(context.get(Repository).database).toBe(context.get(Database));
        expect(context.get(Repository)).toBe(context.get(Repository));
        expect(calls).toEqual(["database acquired"]);
      }
    }
    @Module()
    @UseModule(Shared)
    class Left {}
    @Module()
    @UseModule(Shared)
    class Right {}
    @Module()
    @UseModule(Left)
    @UseModule(Right)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["database acquired", "repository released", "database released"]);
  });

  it("reports a factory's missing read at bootstrap and releases what it acquired", async () => {
    const calls: string[] = [];
    const Missing = Symbol("Missing");
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          {
            token: Symbol("Resource"),
            *use() {
              calls.push("acquired");
              return "resource";
            },
            dispose: () => {
              calls.push("released");
            },
          },
          {
            token: Symbol("Dependent"),
            *use() {
              return yield* serviceKey(Missing);
            },
          },
        ],
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Missing provider: Symbol(Missing)",
    );
    expect(calls).toEqual(["acquired", "released"]);
  });

  it("cleans up acquired resources when initialization fails", async () => {
    const calls: string[] = [];
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          {
            token: Symbol("Resource"),
            *use() {
              return "resource";
            },
            dispose: () => {
              calls.push("released");
            },
          },
          {
            token: Symbol("Failure"),
            *use() {
              throw new Error("initialization failed");
            },
          },
        ],
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "initialization failed",
    );
    expect(calls).toEqual(["released"]);
  });

  it("continues cleanup and reports disposal failures", async () => {
    const calls: string[] = [];
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          {
            token: Symbol("First"),
            *use() {
              return 1;
            },
            dispose: () => {
              calls.push("first");
            },
          },
          {
            token: Symbol("Second"),
            *use() {
              return 2;
            },
            dispose: () => {
              calls.push("second");
              throw new Error("cleanup failed");
            },
          },
        ],
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("cleanup failed");
    expect(calls).toEqual(["second", "first"]);
  });

  it("rejects duplicate providers and provider cycles", async () => {
    const First = Symbol("First");
    const Second = Symbol("Second");
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          { token: First, use: 1 },
          { token: First, use: 2 },
        ],
      }),
    )
    class Duplicate {}
    await expect(Effect.runPromise(createApplication(Duplicate))).rejects.toThrow(
      "Duplicate provider",
    );
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          {
            token: First,
            *use() {
              return yield* serviceKey(Second);
            },
          },
          {
            token: Second,
            *use() {
              return yield* serviceKey(First);
            },
          },
        ],
      }),
    )
    class Cycle {}
    await expect(Effect.runPromise(createApplication(Cycle))).rejects.toThrow(
      "Provider cycle: Symbol(First) -> Symbol(Second) -> Symbol(First)",
    );
  });

  it("accepts plain modules and rejects cycles and required-argument class providers", async () => {
    @Module()
    class Plain {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        expect(context.get(Plain)).toBeInstanceOf(Plain);
      }
    }
    await Effect.runPromise(createApplication(Plain));
    @Module()
    class First {}
    @Module()
    class Second {}
    UseModule(Second)(First);
    UseModule(First)(Second);
    await expect(Effect.runPromise(createApplication(First))).rejects.toThrow(
      "Module cycle: First -> Second -> First",
    );
    class Service {
      constructor(readonly dependency: string) {}
    }
    @Module()
    @UseModule(ProviderModule.configure({ provide: [{ token: Service, use: Service }] }))
    class RequiredArguments {}
    await expect(Effect.runPromise(createApplication(RequiredArguments))).rejects.toThrow(
      "Service is a class provider and must be constructible without arguments",
    );
  });

  it("isolates separate applications and preserves undefined value bindings", async () => {
    const Empty: InjectionToken<undefined> = Symbol("Empty");
    class Service {}
    const contexts: ApplicationContext[] = [];
    const releases: (() => void)[] = [];
    const entered: (() => void)[] = [];
    const started = Array.from(
      { length: 2 },
      () =>
        new Promise<void>((resolve) => {
          entered.push(resolve);
        }),
    );
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          { token: Service, use: Service },
          { token: Empty, use: undefined },
        ],
      }),
    )
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        contexts.push(context);
        entered[contexts.length - 1]!();
        return Effect.promise(
          () =>
            new Promise<void>((resolve) => {
              releases.push(resolve);
            }),
        );
      }
    }
    const program = createApplication(Root);
    const first = Effect.runPromise(program);
    await started[0];
    const second = Effect.runPromise(program);
    await started[1];
    expect(contexts[0]!.get(Service)).not.toBe(contexts[1]!.get(Service));
    expect(contexts[0]!.get(Empty)).toBeUndefined();
    expect(() => contexts[0]!.get(Symbol("Unknown"))).toThrow("Missing provider");
    releases[0]!();
    await first;
    expect(contexts[1]!.get(Service)).toBeInstanceOf(Service);
    releases[1]!();
    await second;
  });

  it("cleans up on success, failure and interruption", async () => {
    let releases = 0;
    let mode: "success" | "failure" | "interrupt" = "success";
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          {
            token: Symbol("Resource"),
            *use() {
              return "resource";
            },
            dispose: () => {
              releases++;
            },
          },
        ],
      }),
    )
    class Root {
      onApplicationExecute() {
        if (mode === "failure") {
          // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          return Effect.fail(new Error("command failed"));
        }
        if (mode === "interrupt") {
          entered();
          return Effect.never;
        }
        return Effect.void;
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(releases).toBe(1);
    mode = "failure";
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("command failed");
    expect(releases).toBe(2);
    mode = "interrupt";
    const controller = new AbortController();
    const command = Effect.runPromise(createApplication(Root), { signal: controller.signal });
    await started;
    controller.abort();
    await expect(command).rejects.toThrow();
    expect(releases).toBe(3);
  });

  it("acquires scoped Effect resources and keeps Effect and generator values unchanged", async () => {
    const calls: string[] = [];
    const Name: InjectionToken<string> = Symbol("Name");
    const Resource: InjectionToken<string> = Symbol("Resource");
    const EffectValue: InjectionToken<Effect.Effect<string>> = Symbol("EffectValue");
    const IteratorValue = createToken<Generator<string, void, unknown>>("IteratorValue");
    const iterator = (function* () {
      calls.push("iterator executed");
      yield "iterator value";
    })();
    const value = Effect.sync(() => {
      calls.push("value executed");
      return "effect value";
    });
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          {
            token: Resource,
            *use() {
              const name: string = yield* serviceKey(Name);
              return yield* Effect.acquireRelease(
                Effect.sync(() => {
                  calls.push("acquire");
                  return name;
                }),
                () =>
                  Effect.sync(() => {
                    calls.push("release scope");
                  }),
              );
            },
            dispose: () =>
              Effect.sync(() => {
                calls.push("dispose");
              }),
          },
          { token: Name, use: "resource" },
          { token: EffectValue, use: value },
          { token: IteratorValue, use: iterator },
        ],
      }),
    )
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationContext) {
        expect(context.get(Resource)).toBe("resource");
        expect(context.get(EffectValue)).toBe(value);
        expect(context.get(IteratorValue)).toBe(iterator);
        expect(calls).toEqual(["acquire"]);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["acquire", "dispose", "release scope"]);
  });

  it("releases earlier Effect providers when a later Effect provider fails", async () => {
    const failure = new Error("effect acquisition failed");
    const calls: string[] = [];
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          {
            token: Symbol("first"),
            *use() {
              return yield* Effect.acquireRelease(Effect.succeed("resource"), () =>
                Effect.sync(() => {
                  calls.push("release");
                }),
              );
            },
          },
          {
            token: Symbol("failure"),
            *use() {
              return yield* Effect.fail(failure);
            },
          },
        ],
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
    expect(calls).toEqual(["release"]);
  });

  it("rejects a factory cycle before either provider completes", async () => {
    let acquired = false;
    const First = Symbol("first");
    const Second = Symbol("second");
    @Module()
    @UseModule(
      ProviderModule.configure({
        provide: [
          {
            token: First,
            *use() {
              yield* serviceKey(Second);
              acquired = true;
            },
          },
          {
            token: Second,
            *use() {
              return yield* serviceKey(First);
            },
          },
        ],
      }),
    )
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Provider cycle: Symbol(first) -> Symbol(second) -> Symbol(first)",
    );
    expect(acquired).toBe(false);
  });
});
