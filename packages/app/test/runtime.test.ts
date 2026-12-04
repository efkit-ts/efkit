import type {
  ApplicationContext,
  ApplicationHookContext,
  InjectionToken,
  ModuleConfig,
} from "@efkit/core";
import type { Provider } from "@efkit/core/contracts";
import { DIContainer, Module, ProviderModule, UseModule, UseLayer, createToken } from "@efkit/core";
import { methodDependency } from "@efkit/core/extension";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createModuleApplication as application } from "../src/effect.js";
import { bootstrap } from "../src/host.js";

describe("application composition", () => {
  it("reports invalid provider token and class types as TypeError", async () => {
    class Service {}
    const providers: Provider[] = [
      // @ts-expect-error Provider tokens must be classes or symbols.
      { token: "invalid", useValue: 1 },
      // @ts-expect-error Class bindings must be constructible classes.
      { token: Service, useClass: 1 },
    ];
    for (const provider of providers) {
      @Module()
      class Root {}
      UseModule(ProviderModule.configure(() => ({ provide: [provider] })))(Root);
      await expect(bootstrap(Root)).rejects.toBeInstanceOf(TypeError);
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
    @Module()
    class Root {}
    for (const module of contributors) {
      UseModule(module)(Root);
    }
    const app = await bootstrap(Root);
    expect(instances).toHaveLength(40);
    expect(new Set(instances).size).toBe(1);
    expect(app.get(SharedService)).toBe(instances[0]);
    await app.shutdown();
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
    await expect(bootstrap(InvalidRoot)).rejects.toThrow(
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
    @UseLayer({ token: Value, useFactory: () => thenable })
    class Root {
      onStartupStart(_config: unknown, context: { get<T>(token: InjectionToken<T>): T }) {
        expect(context.get(Value)).toBe("ready");
      }
    }
    const app = await bootstrap(Root);
    expect(app.get(Value)).toBe("ready");
    expect(reads).toBe(1);
    await app.shutdown();
  });

  it("keeps deferred DI resolutions lazy through startup and checks closure on reuse", async () => {
    const Value = createToken<string>("deferred-value");
    const Lookup = createToken<Effect.Effect<string, unknown>>("deferred-lookup");
    @Module()
    @UseLayer(Value, "value")
    @UseLayer({
      token: Lookup,
      inject: [DIContainer],
      useFactory: (container: DIContainer) => container.resolve(Value),
    })
    class Root {}
    const app = await bootstrap(Root);
    const deferred = app.get(Lookup);
    const initialized = app.get(DIContainer).resolve(Value);
    await expect(Effect.runPromise(deferred)).resolves.toBe("value");
    await expect(Effect.runPromise(initialized)).resolves.toBe("value");
    await app.shutdown();
    await expect(Effect.runPromise(deferred)).rejects.toThrow("closed");
    await expect(Effect.runPromise(initialized)).rejects.toThrow("closed");
  });

  it("reuses a module imported by multiple owners and through global scope", async () => {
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
    @UseModule(Database, { global: true })
    class Root {}
    const app = await bootstrap(Root);
    expect(starts).toBe(1);
    expect(instances).toEqual([{ value: "database" }, { value: "database" }]);
    await app.shutdown();
  });

  it("does not import a module merely because it is required", async () => {
    let acquired = false;
    @Module()
    @UseLayer({
      token: Symbol("unimported"),
      useFactory: () => {
        acquired = true;
      },
    })
    class Database {}
    @Module({ deps: [Database] })
    class Feature {}
    @Module()
    @UseModule(Feature)
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("Feature requires inaccessible module: Database");
    expect(acquired).toBe(false);
  });

  it("passes repeated module configurations together before acquiring resources", async () => {
    const Connection = createToken<string>("configured-connection");
    const seen: string[][] = [];
    let acquisitions = 0;
    @Module()
    class Database {
      static configure(factory: () => { url: string }) {
        return { module: Database, factory };
      }
      onStartupInit(config: ModuleConfig<{ url: string }>, context: ApplicationHookContext) {
        const options = config.registrations.flatMap(({ options }) => (options ? [options] : []));
        seen.push(options.map((option) => option.url));
        if (new Set(options.map((option) => option.url)).size !== 1) {
          throw new Error("Conflicting database configuration");
        }
        context.useLayer({
          token: Connection,
          useFactory: () => {
            acquisitions++;
            return options[0]!.url;
          },
        });
      }
    }
    @Module()
    @UseModule(Database.configure(() => ({ url: "one" })))
    class First {}
    @Module()
    @UseModule(Database.configure(() => ({ url: "one" })))
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    const app = await bootstrap(Root);
    expect(seen).toEqual([["one", "one"]]);
    expect(acquisitions).toBe(1);
    await app.shutdown();

    @Module()
    @UseModule(Database.configure(() => ({ url: "two" })))
    class Different {}
    @Module()
    @UseModule(First)
    @UseModule(Different)
    class Conflicting {}
    await expect(bootstrap(Conflicting)).rejects.toThrow("Conflicting database configuration");
    expect(acquisitions).toBe(1);
  });

  it("allows explicit shared and global module requirements and initializes dependencies first", async () => {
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
    class SharedRoot {}
    const shared = await bootstrap(SharedRoot);
    expect(calls).toEqual(["database", "feature"]);
    expect(shared.get(Feature).data).toBe("database");
    await shared.shutdown();

    @Module()
    @UseModule(Feature)
    @UseModule(Database, { global: true })
    class GlobalRoot {}
    const global = await bootstrap(GlobalRoot);
    await global.shutdown();

    @Module()
    @UseModule(Feature)
    @UseModule(Database)
    class PrivateRoot {}
    await expect(bootstrap(PrivateRoot)).rejects.toThrow(
      "Feature requires inaccessible module: Database",
    );
  });

  it("rejects module dependency cycles before acquiring providers", async () => {
    let acquired = false;
    @Module({ deps: () => [Second] })
    @UseLayer({
      token: Symbol("resource"),
      useFactory: () => {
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
    await expect(bootstrap(Root)).rejects.toThrow("Module cycle: First -> Second -> First");
    expect(acquired).toBe(false);
  });

  it("restricts provider dependencies to the importing module", async () => {
    const Secret = createToken<string>("private-secret");
    const Consumer = createToken<string>("consumer");
    let acquired = false;
    @Module()
    @UseLayer(Secret, "secret")
    class Private {}
    @Module()
    @UseModule(Private)
    class Parent {}
    @Module()
    @UseLayer({
      token: Consumer,
      inject: [Secret],
      useFactory: (secret: string) => {
        acquired = true;
        return secret;
      },
    })
    class Sibling {}
    @Module()
    @UseModule(Parent)
    @UseModule(Sibling)
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("Sibling cannot access provider");
    expect(acquired).toBe(false);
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
    await expect(bootstrap(Root)).rejects.toThrow("Root cannot access provider: Database");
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
    await expect(bootstrap(Root)).rejects.toThrow("Feature requires inaccessible module: Database");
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
      useFactory: () => {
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
    class Root {}
    const app = await bootstrap(Root);
    expect(observed).toBeInstanceOf(Error);
    expect(String(observed)).toContain("Child cannot access provider");
    expect(app.get(Secret)).toBe("secret");
    await app.shutdown();
  });

  it("allows a child to use an explicitly global ancestor", async () => {
    const Value = createToken<string>("global-ancestor");
    let observed: string | undefined;
    @Module()
    class Child {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        observed = context.get(Value);
      }
    }
    @Module()
    @UseLayer(Value, "global")
    @UseModule(Child)
    class Parent {}
    @Module()
    @UseModule(Parent, { global: true })
    class Root {}
    const app = await bootstrap(Root);
    expect(observed).toBe("global");
    await app.shutdown();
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
        UseLayer({ token: Consumer, inject: [Secret], useFactory: (secret: string) => secret })(
          Child,
        );
      }
      @Module()
      @UseLayer({
        token: Secret,
        useFactory: () => {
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
      await expect(bootstrap(Root)).rejects.toThrow("Child cannot access provider");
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
              inject: [Secret],
              useFactory: (secret: string) => secret,
            }),
          );
        });
      }
    }
    @Module()
    @UseLayer({
      token: Secret,
      useFactory: () => {
        acquired = true;
        return "secret";
      },
    })
    @UseModule(Child)
    class Parent {}
    @Module()
    @UseModule(Parent, { shared: true })
    class Root {}
    const app = await bootstrap(Root);
    expect(acquired).toBe(true);
    expect(String(lookupError)).toContain("Child cannot access provider");
    expect(String(registrationError)).toContain("Child cannot access provider");
    await app.shutdown();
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
    await expect(bootstrap(Root)).rejects.toThrow("Sibling cannot access provider");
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
    @UseModule(ProviderModule, { global: true })
    class Root {}
    const app = await bootstrap(Root);
    const first = app.get(First).read();
    const second = app.get(Second).read();
    await expect(Effect.runPromise(first.resolve(Secret))).rejects.toThrow(
      "cannot access provider",
    );
    await expect(
      Effect.runPromise(
        first.register({
          token: Dynamic,
          inject: [Secret],
          useFactory: (secret: string) => secret,
        }),
      ),
    ).rejects.toThrow("cannot access provider");
    await Effect.runPromise(first.register({ token: Dynamic, useValue: "dynamic" }));
    await expect(Effect.runPromise(second.resolve(Dynamic))).rejects.toThrow(
      "cannot access provider",
    );
    await expect(Effect.runPromise(first.resolve(Dynamic))).resolves.toBe("dynamic");
    await app.shutdown();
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
          yield* readContainer(this).register({ token: Value, useValue: "value" });
          yield* readContainer(this).register({
            token: Derived,
            inject: [Value],
            useEffect: (value: string) =>
              Effect.acquireRelease(Effect.succeed(`${value}:derived`), () =>
                Effect.sync(() => {
                  calls.push("released");
                }),
              ),
          });
        });
      }
    }
    const readContainer = methodDependency(
      Object.getOwnPropertyDescriptor(Root.prototype, "onStartupStart")!.value,
      DIContainer,
    );
    const app = await bootstrap(Root);
    const container = app.get(DIContainer);
    expect(container).toBe(readContainer(app.get(Root)));
    expect(await Effect.runPromise(container.resolve(Derived))).toBe("value:derived");
    expect(app.get(Derived)).toBe("value:derived");
    await app.shutdown();
    expect(calls).toEqual(["released"]);
    await expect(Effect.runPromise(container.resolve(Value))).rejects.toThrow("closed");
  });

  it("rolls back failed dynamic acquisitions and permits a retry", async () => {
    const Resource = createToken<string>("dynamic-resource");
    const calls: string[] = [];
    const failure = new Error("acquire failed");
    @Module()
    @UseModule(ProviderModule)
    class Root {}
    const app = await bootstrap(Root);
    const container = app.get(DIContainer);
    await expect(
      Effect.runPromise(
        container.register({
          token: Resource,
          useEffect: () =>
            Effect.gen(function* () {
              yield* Effect.acquireRelease(Effect.succeed("resource"), () =>
                Effect.sync(() => {
                  calls.push("released");
                }),
              );
              return yield* Effect.fail(failure);
            }),
        }),
      ),
    ).rejects.toBe(failure);
    expect(calls).toEqual(["released"]);
    await Effect.runPromise(container.register({ token: Resource, useValue: "retry" }));
    await expect(Effect.runPromise(container.resolve(Resource))).resolves.toBe("retry");
    await expect(
      Effect.runPromise(container.register({ token: Resource, useValue: "duplicate" })),
    ).rejects.toThrow("Duplicate provider");
    await app.shutdown();
  });

  it("isolates container bindings between applications", async () => {
    const Value = createToken<string>("isolated-value");
    @Module()
    @UseModule(ProviderModule)
    class Root {}
    const first = await bootstrap(Root);
    const second = await bootstrap(Root);
    const firstContainer = first.get(DIContainer);
    const secondContainer = second.get(DIContainer);
    expect(firstContainer).not.toBe(secondContainer);
    await Effect.runPromise(firstContainer.register({ token: Value, useValue: "first" }));
    await expect(Effect.runPromise(secondContainer.resolve(Value))).rejects.toThrow(
      "Missing provider",
    );
    await first.shutdown();
    await expect(
      Effect.runPromise(firstContainer.register({ token: Value, useValue: "late" })),
    ).rejects.toThrow("closed");
    await Effect.runPromise(secondContainer.register({ token: Value, useValue: "second" }));
    expect(second.get(Value)).toBe("second");
    await second.shutdown();
  });

  it("injects the provider module's container into another module", async () => {
    const Value = createToken<string>("module-value");
    @Module()
    @UseModule(ProviderModule)
    class Providers {}
    @Module()
    class Consumer {
      onStartupStart() {
        return readContainer(this).register({ token: Value, useValue: "registered" });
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
    class Root {}
    const app = await bootstrap(Root);
    expect(readContainer(app.get(Consumer))).not.toBe(app.get(DIContainer));
    expect(app.get(Value)).toBe("registered");
    await app.shutdown();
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
    @Module()
    @UseModule(ProviderModule)
    class Root {}
    const app = await bootstrap(Root);
    const container = app.get(DIContainer);
    const registering = Effect.runPromise(
      container.register({
        token: Pending,
        useFactory: async () => {
          entered();
          await gate;
          return "pending";
        },
      }),
    );
    await started;
    await Effect.runPromise(container.register({ token: Independent, useValue: "independent" }));
    const dependent = {
      token: Dependent,
      inject: [Pending],
      useFactory: (value: string) => `${value}:dependent`,
    };
    await expect(Effect.runPromise(container.register(dependent))).rejects.toThrow(
      "Missing provider",
    );
    finish();
    await registering;
    await Effect.runPromise(container.register(dependent));
    expect(app.get(Independent)).toBe("independent");
    expect(app.get(Dependent)).toBe("pending:dependent");
    await app.shutdown();
  });

  it("validates dynamic dependencies and releases dependents before dependencies", async () => {
    const Base = createToken<string>("dynamic-base");
    const Derived = createToken<string>("dynamic-derived");
    const calls: string[] = [];
    @Module()
    @UseLayer(Base, "static")
    class Root {}
    const app = await bootstrap(Root);
    const container = app.get(DIContainer);
    await expect(
      Effect.runPromise(container.register({ token: Base, useValue: "duplicate" })),
    ).rejects.toThrow("Duplicate provider");
    await expect(
      Effect.runPromise(
        container.register({
          token: Derived,
          inject: [Symbol("missing")],
          useFactory: () => "invalid",
        }),
      ),
    ).rejects.toThrow("Missing provider");
    const Resource = createToken<string>("dynamic-resource");
    await Effect.runPromise(
      container.register({
        token: Resource,
        inject: [Base],
        useFactory: (base: string) => base,
        dispose: () => {
          calls.push("resource");
        },
      }),
    );
    await Effect.runPromise(
      container.register({
        token: Derived,
        inject: [Resource],
        useFactory: (resource: string) => `${resource}:derived`,
        dispose: () => {
          calls.push("derived");
        },
      }),
    );
    expect(app.get(Derived)).toBe("static:derived");
    await app.shutdown();
    expect(calls).toEqual(["derived", "resource"]);
  });

  it("reports an uninitialized container during static provider acquisition", async () => {
    const Value = createToken<string>("static-acquisition");
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({
        provide: [
          {
            token: Value,
            inject: [DIContainer],
            useEffect: (container: DIContainer) => container.resolve(Value),
          },
        ],
      })),
    )
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("DI container is not initialized");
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
    @Module()
    @UseModule(ProviderModule)
    class Root {}
    const app = await bootstrap(Root);
    const container = app.get(DIContainer);
    const registering = Effect.runPromise(
      container.register({
        token: Resource,
        useEffect: () =>
          Effect.acquireRelease(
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
          ),
      }),
    ).catch((error: unknown) => error);
    await started;
    await expect(
      Effect.runPromise(container.register({ token: Resource, useValue: "duplicate" })),
    ).rejects.toThrow("Duplicate provider");
    let stopped = false;
    const shutdown = app.shutdown().then(() => {
      stopped = true;
    });
    expect(stopped).toBe(false);
    finish();
    expect(await registering).toBeInstanceOf(Error);
    await shutdown;
    expect(calls).toEqual(["acquired", "released"]);
  });

  it("supports useClass bindings and shorthand class providers with injection", async () => {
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
      useClass: SqlRepository,
      dispose: () => {
        calls.push("disposed");
      },
    })
    @UseLayer(Service)
    class Root {}
    const app = await bootstrap(Root);
    expect(app.get(Repository)).toBeInstanceOf(SqlRepository);
    expect(app.get(Service).read()).toBe(app.get(Repository));
    expect(app.get(Service).read().read()).toBe("value");
    await app.shutdown();
    expect(calls).toEqual(["disposed"]);
  });

  it("rejects class providers with conflicting binding kinds", async () => {
    class Service {}
    @Module()
    class Root {}
    // @ts-expect-error A provider cannot specify multiple binding kinds.
    UseLayer({ token: Service, useClass: Service, useValue: new Service() })(Root);
    await expect(bootstrap(Root)).rejects.toThrow("must have exactly one binding");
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
      inject: [Value],
      useEffect: (value: string) => Effect.succeed(`${value}:derived`),
      dispose: () => {
        calls.push("disposed");
      },
    })
    @UseModule(
      ProviderModule.configure(() => ({ provide: [{ token: Symbol("grouped"), useValue: 1 }] })),
    )
    class Root {}
    const app = await bootstrap(Root);
    expect(app.get(Value)).toBe("value");
    expect(app.get(FunctionValue)).toBe(getValue);
    expect(app.get(Empty)).toBeUndefined();
    expect(app.get(Derived)).toBe("value:derived");
    await app.shutdown();
    expect(calls).toEqual(["disposed"]);
  });

  it("validates shorthand providers together with grouped providers", async () => {
    const Value = createToken<string>("value");
    @Module()
    @UseLayer(Value, "one")
    @UseModule(ProviderModule.configure(() => ({ provide: [{ token: Value, useValue: "two" }] })))
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("Duplicate provider");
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
      ProviderModule.configure(() => ({
        provide: [
          { token: Config, useValue: "test" },
          {
            token: Database,
            inject: [Config],
            useFactory: (config: string) => {
              calls.push("database acquired");
              return new Database(config);
            },
            dispose: () => {
              calls.push("database released");
            },
          },
          {
            token: Repository,
            inject: [Database],
            useFactory: (database: Database) => new Repository(database),
            dispose: () => {
              calls.push("repository released");
            },
          },
        ],
      })),
    )
    class Shared {}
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
    const app = await bootstrap(Root);
    expect(app.get(Config)).toBe("test");
    expect(app.get(Repository).database).toBe(app.get(Database));
    expect(app.get(Repository)).toBe(app.get(Repository));
    expect(calls).toEqual(["database acquired"]);
    const shutdown = app.shutdown();
    expect(app.shutdown()).toBe(shutdown);
    await shutdown;
    expect(calls).toEqual(["database acquired", "repository released", "database released"]);
    expect(() => app.get(Database)).toThrow("shut down");
  });

  it("validates the full provider graph before acquiring any resources", async () => {
    let acquired = false;
    const Missing = Symbol("Missing");
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({
        provide: [
          {
            token: Symbol("Resource"),
            useFactory: () => {
              acquired = true;
            },
          },
          { token: Symbol("Dependent"), inject: [Missing], useFactory: () => null },
        ],
      })),
    )
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("Missing provider: Symbol(Missing)");
    expect(acquired).toBe(false);
  });

  it("cleans up acquired resources when initialization fails", async () => {
    const calls: string[] = [];
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({
        provide: [
          {
            token: Symbol("Resource"),
            useFactory: () => "resource",
            dispose: () => {
              calls.push("released");
            },
          },
          {
            token: Symbol("Failure"),
            useFactory: () => {
              throw new Error("initialization failed");
            },
          },
        ],
      })),
    )
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("initialization failed");
    expect(calls).toEqual(["released"]);
  });

  it("continues cleanup and reports disposal failures", async () => {
    const calls: string[] = [];
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({
        provide: [
          {
            token: Symbol("First"),
            useFactory: () => 1,
            dispose: () => {
              calls.push("first");
            },
          },
          {
            token: Symbol("Second"),
            useFactory: () => 2,
            dispose: () => {
              calls.push("second");
              throw new Error("cleanup failed");
            },
          },
        ],
      })),
    )
    class Root {}
    const app = await bootstrap(Root);
    await expect(app.shutdown()).rejects.toThrow("cleanup failed");
    expect(calls).toEqual(["second", "first"]);
    await expect(app.shutdown()).rejects.toThrow("cleanup failed");
  });

  it("rejects duplicate providers and provider cycles", async () => {
    const First = Symbol("First");
    const Second = Symbol("Second");
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({
        provide: [
          { token: First, useValue: 1 },
          { token: First, useValue: 2 },
        ],
      })),
    )
    class Duplicate {}
    await expect(bootstrap(Duplicate)).rejects.toThrow("Duplicate provider");
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({
        provide: [
          { token: First, inject: [Second], useFactory: () => 1 },
          { token: Second, inject: [First], useFactory: () => 2 },
        ],
      })),
    )
    class Cycle {}
    await expect(bootstrap(Cycle)).rejects.toThrow(
      "Provider cycle: Symbol(First) -> Symbol(Second) -> Symbol(First)",
    );
  });

  it("accepts plain modules and rejects cycles and required-argument class providers", async () => {
    @Module()
    class Plain {}
    const app = await bootstrap(Plain);
    expect(app.get(Plain)).toBeInstanceOf(Plain);
    await app.shutdown();
    @Module()
    class First {}
    @Module()
    class Second {}
    UseModule(Second)(First);
    UseModule(First)(Second);
    await expect(bootstrap(First)).rejects.toThrow("Module cycle: First -> Second -> First");
    class Service {
      constructor(readonly dependency: string) {}
    }
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({ provide: [{ token: Service, useClass: Service }] })),
    )
    class RequiredArguments {}
    await expect(bootstrap(RequiredArguments)).rejects.toThrow(
      "Service is a class provider and must be constructible without arguments",
    );
  });

  it("isolates separate applications and preserves undefined value bindings", async () => {
    const Empty: InjectionToken<undefined> = Symbol("Empty");
    class Service {}
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({
        provide: [
          { token: Service, useClass: Service },
          { token: Empty, useValue: undefined },
        ],
      })),
    )
    class Root {}
    const first = await bootstrap(Root);
    const second = await bootstrap(Root);
    expect(first.get(Service)).not.toBe(second.get(Service));
    expect(first.get(Empty)).toBeUndefined();
    expect(() => first.get(Symbol("Unknown"))).toThrow("Missing provider");
    await first.shutdown();
    expect(second.get(Service)).toBeInstanceOf(Service);
    await second.shutdown();
  });

  it("uses the caller's Effect scope and cleans up on success, failure and interruption", async () => {
    let releases = 0;
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({
        provide: [
          {
            token: Symbol("Resource"),
            useFactory: () => "resource",
            dispose: () => {
              releases++;
            },
          },
        ],
      })),
    )
    class Root {}
    await Effect.runPromise(Effect.scoped(application(Root)));
    expect(releases).toBe(1);
    await expect(
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            yield* application(Root);
            // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            return yield* Effect.fail(new Error("command failed"));
          }),
        ),
      ),
    ).rejects.toThrow("command failed");
    expect(releases).toBe(2);
    const controller = new AbortController();
    const command = Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* application(Root);
          controller.abort();
          return yield* Effect.never;
        }),
      ),
      { signal: controller.signal },
    );
    await expect(command).rejects.toThrow();
    expect(releases).toBe(3);
  });

  it("acquires scoped Effect providers and keeps useFactory Effect and generator values unchanged", async () => {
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
      ProviderModule.configure(() => ({
        provide: [
          {
            token: Resource,
            inject: [Name],
            useEffect: (name: string) =>
              Effect.acquireRelease(
                Effect.sync(() => {
                  calls.push("acquire");
                  return name;
                }),
                () =>
                  Effect.sync(() => {
                    calls.push("release scope");
                  }),
              ),
            dispose: () =>
              Effect.sync(() => {
                calls.push("dispose");
              }),
          },
          { token: Name, useValue: "resource" },
          { token: EffectValue, useFactory: () => value },
          { token: IteratorValue, useFactory: () => iterator },
        ],
      })),
    )
    class Root {}
    const app = await bootstrap(Root);
    expect(app.get(Resource)).toBe("resource");
    expect(app.get(EffectValue)).toBe(value);
    expect(app.get(IteratorValue)).toBe(iterator);
    expect(calls).toEqual(["acquire"]);
    await app.shutdown();
    expect(calls).toEqual(["acquire", "dispose", "release scope"]);
  });

  it("releases earlier Effect providers when a later Effect provider fails", async () => {
    const failure = new Error("effect acquisition failed");
    const calls: string[] = [];
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({
        provide: [
          {
            token: Symbol("first"),
            useEffect: () =>
              Effect.acquireRelease(Effect.succeed("resource"), () =>
                Effect.sync(() => {
                  calls.push("release");
                }),
              ),
          },
          { token: Symbol("failure"), useEffect: () => Effect.fail(failure) },
        ],
      })),
    )
    class Root {}
    await expect(bootstrap(Root)).rejects.toBe(failure);
    expect(calls).toEqual(["release"]);
  });

  it("validates Effect provider dependencies before acquiring resources", async () => {
    let acquired = false;
    const First = Symbol("first");
    const Second = Symbol("second");
    @Module()
    @UseModule(
      ProviderModule.configure(() => ({
        provide: [
          {
            token: First,
            inject: [Second],
            useEffect: () =>
              Effect.sync(() => {
                acquired = true;
              }),
          },
          { token: Second, inject: [First], useEffect: () => Effect.void },
        ],
      })),
    )
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("Provider cycle");
    expect(acquired).toBe(false);
  });
});
