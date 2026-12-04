import type { ApplicationHookContext } from "@efkit/core/contracts";
import {
  createModuleRuntime,
  createToken,
  DIContainer,
  invoke,
  Module,
  serviceKey,
  UseLayer,
  UseModule,
} from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { Context, Effect, Path } from "effect";
import { describe, expect, it } from "vitest";
import { bootstrap } from "../src/host.js";
import { serviceFacts } from "./support/service-facts.js";

describe("use providers", () => {
  it("resolves a value, a class, a sync generator and an async generator", async () => {
    class Settings {
      url = "memory:";
    }
    class Clock {
      *now() {
        return (yield* serviceKey(Settings, this)).url;
      }
    }
    serviceFacts(Clock, Settings);
    const Weather = Context.Service<never, { temp: number }>("test/use/weather");
    const Limits = createToken<{ retries: number }>("limits");
    const Value = createToken<number>("value");
    const Mailer = createToken<{ url: string; temp: number; retries: number }>("mailer");
    const Fetcher = createToken<string>("fetcher");
    @Module()
    @UseLayer(Settings)
    @UseLayer(Clock)
    @UseLayer({ token: Weather, use: { temp: 21 } })
    @UseLayer(Limits, { retries: 3 })
    @UseLayer(Value, 1)
    @UseLayer({
      token: Mailer,
      *use() {
        const settings = yield* serviceKey(Settings);
        const weather = yield* Weather;
        const limits = yield* serviceKey(Limits);
        return { url: settings.url, temp: weather.temp, retries: limits.retries };
      },
    })
    @UseLayer({
      token: Fetcher,
      async *use() {
        const value: number = yield* serviceKey(Value);
        return await Promise.resolve(`fetched ${value}`);
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      expect(app.get(Mailer)).toEqual({ url: "memory:", temp: 21, retries: 3 });
      expect(app.get(Fetcher)).toBe("fetched 1");
      await expect(Effect.runPromise(invoke(() => app.get(Clock).now()))).resolves.toBe("memory:");
    } finally {
      await app.shutdown();
    }
  });

  it("awaits yielded promises in order and combines their values", async () => {
    const Combined = createToken<string>("combined");
    @Module()
    @UseLayer({
      token: Combined,
      async *use() {
        const first = (yield Promise.resolve("first")) as string;
        const second = (yield new Promise((resolve) => resolve("second"))) as string;
        return `${first}+${second}`;
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      expect(app.get(Combined)).toBe("first+second");
    } finally {
      await app.shutdown();
    }
  });

  it("discovers factory reads and acquires what they read first", async () => {
    const calls: string[] = [];
    const First = createToken<string>("first");
    const Second = createToken<string>("second");
    const Source = createToken<string>("source");
    const ServiceValue = createToken<string>("service-value");
    class ServiceSource {
      constructor(readonly value: string) {}
    }
    class Service {
      *read() {
        return (yield* serviceKey(ServiceSource, this)).value.toUpperCase();
      }
    }
    serviceFacts(Service, ServiceSource);
    @Module()
    @UseLayer({
      token: First,
      *use() {
        const second = yield* serviceKey(Second);
        calls.push("first");
        return `first(${second})`;
      },
    })
    @UseLayer({
      token: Second,
      *use() {
        calls.push("second");
        return "second";
      },
    })
    @UseLayer(Source, "source")
    @UseLayer({
      token: ServiceSource,
      *use() {
        return new ServiceSource(`${yield* serviceKey(Source)}-service`);
      },
    })
    @UseLayer(Service)
    @UseLayer({
      token: ServiceValue,
      *use() {
        return yield* (yield* serviceKey(Service)).read();
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      expect(calls).toEqual(["second", "first"]);
      expect(app.get(First)).toBe("first(second)");
      expect(app.get(ServiceValue)).toBe("SOURCE-SERVICE");
    } finally {
      await app.shutdown();
    }
  });

  it("reports a missing, a hidden and a cyclic factory read at bootstrap", async () => {
    const Missing = createToken<string>("missing");
    const Nowhere = createToken<string>("nowhere");
    @Module()
    @UseLayer({
      token: Missing,
      *use() {
        return yield* serviceKey(Nowhere);
      },
    })
    class MissingRoot {}
    await expect(bootstrap(MissingRoot)).rejects.toThrow("Missing provider: Symbol(nowhere)");

    const Secret = createToken<string>("secret");
    const Consumer = createToken<string>("consumer");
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
        return yield* serviceKey(Secret);
      },
    })
    class Sibling {}
    @Module()
    @UseModule(Parent)
    @UseModule(Sibling)
    class HiddenRoot {}
    await expect(bootstrap(HiddenRoot)).rejects.toThrow(
      "Sibling cannot access provider: Symbol(secret)",
    );

    const A = createToken<string>("cycle-a");
    const B = createToken<string>("cycle-b");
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
    class CycleRoot {}
    await expect(bootstrap(CycleRoot)).rejects.toThrow(
      "Provider cycle: Symbol(cycle-a) -> Symbol(cycle-b) -> Symbol(cycle-a)",
    );
  });

  it("lets a helper read what the factory read first, and names an unread provider", async () => {
    const Db = Context.Service<never, { query: string }>("test/use/db");
    const Report = createToken<string>("report");
    const helper = () =>
      Effect.gen(function* () {
        return (yield* Db).query;
      });
    @Module()
    @UseLayer({
      token: Report,
      *use() {
        const db = yield* Db;
        return `${db.query} then ${yield* helper()}`;
      },
    })
    // Declared after its reader: not acquired when the reader runs.
    @UseLayer({ token: Db, use: { query: "select" } })
    class Root {}
    const app = await bootstrap(Root);
    try {
      expect(app.get(Report)).toBe("select then select");
    } finally {
      await app.shutdown();
    }

    @Module()
    @UseLayer({
      token: Report,
      *use() {
        return yield* helper();
      },
    })
    @UseLayer({ token: Db, use: { query: "select" } })
    class UnreadRoot {}
    await expect(bootstrap(UnreadRoot)).rejects.toThrow(
      "reads test/use/db inside a helper before it is acquired; read it directly in the factory first (yield* serviceKey(Token) or yield* Key)",
    );
  });

  it("keeps functions, Effects, classes and generator functions passed as values", async () => {
    class Plain {}
    const fn = () => 1;
    const effect = Effect.succeed(1);
    const generator = function* () {};
    const Function = createToken<() => number>("function");
    const EffectValue = createToken<Effect.Effect<number>>("effect");
    const ClassValue = createToken<typeof Plain>("class");
    const Generator = createToken<() => Generator<void>>("generator");
    const Instance = createToken<Plain>("instance");
    @Module()
    @UseLayer(Function, fn)
    @UseLayer(EffectValue, effect)
    @UseLayer(ClassValue, Plain)
    @UseLayer(Generator, generator)
    @UseLayer({ token: Instance, use: Plain })
    class Root {}
    const app = await bootstrap(Root);
    try {
      expect(app.get(Function)).toBe(fn);
      expect(app.get(Function)()).toBe(1);
      expect(app.get(EffectValue)).toBe(effect);
      expect(Effect.isEffect(app.get(EffectValue))).toBe(true);
      expect(app.get(ClassValue)).toBe(Plain);
      expect(app.get(Generator)).toBe(generator);
      expect(app.get(Instance)).toBeInstanceOf(Plain);
    } finally {
      await app.shutdown();
    }
  });

  it("releases a factory's scoped resources at shutdown", async () => {
    const released: string[] = [];
    const Resource = createToken<string>("resource");
    @Module()
    @UseLayer({
      token: Resource,
      *use() {
        return yield* Effect.acquireRelease(
          Effect.sync(() => {
            released.push("acquired");
            return "resource";
          }),
          () =>
            Effect.sync(() => {
              released.push("released");
            }),
        );
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    expect(app.get(Resource)).toBe("resource");
    await app.shutdown();
    expect(released).toEqual(["acquired", "released"]);
  });

  it("reads an ambient service the caller provides", async () => {
    const Where = createToken<string>("where");
    @Module()
    @UseLayer({
      token: Where,
      *use() {
        return (yield* Path.Path).join("tmp", "ambient");
      },
    })
    class Root {}
    const definition = createModuleRuntime().composer.compose(Root, metadata.snapshot(), [], []);
    const services = await Effect.runPromise(
      createModuleRuntime().resources.openEffect(definition).pipe(Effect.provide(Path.layer)),
    );
    expect(services.get(Where)).toBe("tmp/ambient");
    await services.close();
  });

  it("resolves factories declared in an init hook and after startup", async () => {
    const Late = createToken<string>("late");
    const Dynamic = createToken<string>("dynamic");
    const Ready = createToken<string>("ready");
    @Module()
    @UseLayer(Ready, "ready")
    class Root {
      onStartupInit(_config: unknown, context: ApplicationHookContext) {
        context.useLayer({
          token: Late,
          *use() {
            return `${yield* serviceKey(Ready)}-late`;
          },
        });
      }
      onStartupStart(_config: unknown, context: ApplicationHookContext) {
        return context.get(DIContainer).register({
          token: Dynamic,
          *use() {
            return (yield* serviceKey(Late)).toUpperCase();
          },
        });
      }
    }
    const app = await bootstrap(Root);
    try {
      expect(app.get(Late)).toBe("ready-late");
      expect(app.get(Dynamic)).toBe("READY-LATE");
    } finally {
      await app.shutdown();
    }
  });

  it("releases consumers before what they read, on shutdown and on failure", async () => {
    const calls: string[] = [];
    const Shared = createToken<string>("shared");
    const First = createToken<string>("release-first");
    const Second = createToken<string>("release-second");
    const Consumer = createToken<string>("release-consumer");
    const Failing = createToken<string>("release-failing");
    const dispose = (name: string) => () => {
      calls.push(name);
    };
    // Providers acquire in source order, top first, so `Shared` completes first and `Consumer` last.
    @Module()
    @UseLayer({ token: Shared, use: "shared", dispose: dispose("shared") })
    @UseLayer({
      token: First,
      *use() {
        return `first(${yield* serviceKey(Shared)})`;
      },
      dispose: dispose("first"),
    })
    @UseLayer({
      token: Second,
      *use() {
        return `second(${yield* serviceKey(Shared)})`;
      },
      dispose: dispose("second"),
    })
    @UseLayer({
      token: Consumer,
      *use() {
        return yield* serviceKey(Second);
      },
      dispose: dispose("consumer"),
    })
    class Root {}
    const app = await bootstrap(Root);
    expect(app.get(Consumer)).toBe("second(shared)");
    await app.shutdown();
    expect(calls).toEqual(["consumer", "second", "first", "shared"]);

    calls.length = 0;
    @Module()
    @UseLayer({ token: Shared, use: "shared", dispose: dispose("shared") })
    @UseLayer({
      token: First,
      *use() {
        return `first(${yield* serviceKey(Shared)})`;
      },
      dispose: dispose("first"),
    })
    @UseLayer({
      token: Second,
      *use() {
        return `second(${yield* serviceKey(Shared)})`;
      },
      dispose: dispose("second"),
    })
    @UseLayer({
      token: Consumer,
      *use() {
        return yield* serviceKey(Second);
      },
      dispose: dispose("consumer"),
    })
    // Acquired last: everything before it is released in reverse completion order.
    @UseLayer({
      token: Failing,
      *use() {
        throw new Error("release failure");
      },
    })
    class Broken {}
    await expect(bootstrap(Broken)).rejects.toThrow("release failure");
    expect(calls).toEqual(["consumer", "second", "first", "shared"]);
  });

  it("runs each side of a factory cycle at most once", async () => {
    const runs: string[] = [];
    const A = createToken<string>("once-a");
    const B = createToken<string>("once-b");
    @Module()
    @UseLayer({
      token: A,
      *use() {
        runs.push("a");
        return yield* serviceKey(B);
      },
    })
    @UseLayer({
      token: B,
      *use() {
        runs.push("b");
        return yield* serviceKey(A);
      },
    })
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow(
      "Provider cycle: Symbol(once-a) -> Symbol(once-b) -> Symbol(once-a)",
    );
    expect(runs.sort()).toEqual(["a", "b"]);
  });
});
