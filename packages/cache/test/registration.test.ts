import { createModuleApplication } from "@efkit/app";
import { bootstrap } from "@efkit/app/host";
import { createToken, Module, UseLayer, UseModule } from "@efkit/core";
import { Context, Effect, Layer, Schema } from "effect";
import { Persistence } from "effect/persistence";
import { expect, it } from "vitest";
import type { CacheAdapter, CachePolicy } from "../src/index.js";
import { Cacheable, memory, UseCache } from "../src/index.js";

type Policy = CachePolicy<[id: string], string, "promise">;
const config = { ttl: 1000, key: (id: string) => [id], schema: Schema.String };

it("resolves an explicitly provided adapter token", async () => {
  const token = createToken<Policy>("token-adapter");
  const adapter = memory({ capacity: 4 });
  let calls = 0;
  class Service {
    @Cacheable(token)
    async read(id: string): Promise<string> {
      calls++;
      return id;
    }
  }
  @Module()
  @UseLayer(adapter.provider)
  @UseCache({
    adapter: adapter.token,
    policies: [{ token, kind: "promise", namespace: "token-adapter", useFactory: () => config }],
  })
  @UseLayer(Service)
  class Root {}
  const app = await bootstrap(Root);
  try {
    expect(await app.get(Service).read("x")).toBe("x");
    expect(await app.get(Service).read("x")).toBe("x");
    expect(calls).toBe(1);
  } finally {
    await app.shutdown();
  }
});

it("lets policy-local settings override injected defaults", async () => {
  const token = createToken<Policy>("override");
  const Adapter = createToken<CacheAdapter>("shared-adapter");
  let loads = 0;
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(Persistence.layerMemory);
        const shared: CacheAdapter = {
          persistence: Context.get(services, Persistence.Persistence),
        };
        class Service {
          @Cacheable(token)
          async read(id: string): Promise<string> {
            return `${id}:${++loads}`;
          }
        }
        @Module()
        @UseLayer(Adapter, shared)
        @UseCache({
          adapter: Adapter,
          useFactory: () => ({ localTtl: 1000, localCapacity: 10 }),
          policies: [
            {
              token,
              kind: "promise",
              namespace: "override",
              useFactory: () => ({ ...config, localTtl: 0 }),
            },
          ],
        })
        @UseLayer(Service)
        class Root {}
        const first = yield* createModuleApplication(Root);
        const second = yield* createModuleApplication(Root);
        expect(yield* Effect.promise(() => first.get(Service).read("x"))).toBe("x:1");
        expect(yield* Effect.promise(() => second.get(Service).read("x"))).toBe("x:1");
        yield* first.get(token).invalidate("x");
        expect(yield* Effect.promise(() => second.get(Service).read("x"))).toBe("x:2");
      }),
    ),
  );
});

it("rejects duplicate policy tokens and namespaces before acquiring policies", async () => {
  const first = createToken<Policy>("first");
  const second = createToken<Policy>("second");
  let factories = 0;
  const make = () => {
    factories++;
    return config;
  };
  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    policies: [
      { token: first, kind: "promise", namespace: "one", useFactory: make },
      { token: first, kind: "promise", namespace: "two", useFactory: make },
    ],
  })
  class DuplicateToken {}
  await expect(bootstrap(DuplicateToken)).rejects.toThrow("Duplicate provider");
  expect(factories).toBe(0);

  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    policies: [
      { token: first, kind: "promise", namespace: "same", useFactory: make },
      { token: second, kind: "promise", namespace: "same", useFactory: make },
    ],
  })
  class DuplicateNamespace {}
  await expect(bootstrap(DuplicateNamespace)).rejects.toThrow("Duplicate provider");
  expect(factories).toBe(0);
});

it("wraps asynchronous defaults and policy factory failures as configuration errors", async () => {
  const token = createToken<Policy>("config");
  const cause = new Error("configuration failed");
  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    useFactory: async () => {
      throw cause;
    },
    policies: [],
  })
  class InvalidDefaults {}
  await expect(bootstrap(InvalidDefaults)).rejects.toMatchObject({
    _tag: "CacheError",
    operation: "config",
    cause,
  });

  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    policies: [
      {
        token,
        kind: "promise",
        namespace: "failed",
        useFactory: async (): Promise<typeof config> => {
          throw cause;
        },
      },
    ],
  })
  class InvalidPolicy {}
  await expect(bootstrap(InvalidPolicy)).rejects.toMatchObject({
    _tag: "CacheError",
    operation: "config",
    cause,
  });

  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    useFactory: () => ({ localCapacity: null }) as never,
    policies: [],
  })
  class NullDefaults {}
  await expect(bootstrap(NullDefaults)).rejects.toMatchObject({
    _tag: "CacheError",
    operation: "config",
    cause: expect.any(TypeError),
  });

  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    useFactory: () => Effect.succeed({}) as never,
    policies: [],
  })
  class EffectDefaults {}
  await expect(bootstrap(EffectDefaults)).rejects.toMatchObject({
    _tag: "CacheError",
    operation: "config",
    cause: expect.any(TypeError),
  });

  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    policies: [
      {
        token,
        kind: "promise",
        namespace: "effect-config",
        useFactory: () => Effect.succeed(config) as never,
      },
    ],
  })
  class EffectPolicy {}
  await expect(bootstrap(EffectPolicy)).rejects.toMatchObject({
    _tag: "CacheError",
    operation: "config",
    cause: expect.any(TypeError),
  });
});

it("uses ordinary owner visibility and rejects missing and cyclic dependencies", async () => {
  const token = createToken<Policy>("visible-policy");
  class Service {
    @Cacheable(token)
    async read(id: string): Promise<string> {
      return id;
    }
  }
  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    policies: [{ token, kind: "promise", namespace: "visible", useFactory: () => config }],
  })
  class Owner {}
  @Module()
  @UseModule(Owner)
  @UseLayer(Service)
  class Visible {}
  const app = await bootstrap(Visible);
  try {
    await expect(app.get(Service).read("ok")).resolves.toBe("ok");
  } finally {
    await app.shutdown();
  }

  @Module()
  @UseLayer(Service)
  class Hidden {}
  @Module()
  @UseModule(Owner)
  @UseModule(Hidden)
  class Root {}
  await expect(bootstrap(Root)).rejects.toThrow("Hidden cannot access provider");
  await expect(bootstrap(Hidden)).rejects.toThrow("Missing provider");

  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    policies: [
      {
        token,
        kind: "promise",
        namespace: "cycle",
        inject: [Service],
        useFactory: (_service: Service) => config,
      },
    ],
  })
  @UseLayer(Service)
  class Cycle {}
  await expect(bootstrap(Cycle)).rejects.toThrow("Provider cycle");
});
