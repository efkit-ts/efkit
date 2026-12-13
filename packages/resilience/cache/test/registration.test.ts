import { createApplication } from "@efkit/app";
import {
  createToken,
  Module,
  serviceKey,
  UseLayer,
  UseModule,
  type ModuleContext,
} from "@efkit/core";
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
    policies: [{ token, kind: "promise", namespace: "token-adapter", options: config }],
  })
  @UseLayer(Service)
  class Root {
    async onApplicationExecute(module: ModuleContext) {
      expect(await module.get(Service).read("x")).toBe("x");
      expect(await module.get(Service).read("x")).toBe("x");
      expect(calls).toBe(1);
    }
  }
  await Effect.runPromise(createApplication(Root));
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
        let first: ModuleContext | undefined;
        @Module()
        @UseLayer(Adapter, shared)
        @UseCache(
          {
            adapter: Adapter,
            policies: [
              {
                token,
                kind: "promise",
                namespace: "override",
                options: { ...config, localTtl: 0 },
              },
            ],
          },
          { localTtl: 1000, localCapacity: 10 },
        )
        @UseLayer(Service)
        class Root {
          onApplicationExecute(module: ModuleContext) {
            return Effect.gen(function* () {
              if (!first) {
                first = module;
                expect(yield* Effect.promise(() => module.get(Service).read("x"))).toBe("x:1");
                yield* createApplication(Root);
                return;
              }
              expect(yield* Effect.promise(() => module.get(Service).read("x"))).toBe("x:1");
              yield* first.get(token).invalidate("x");
              expect(yield* Effect.promise(() => module.get(Service).read("x"))).toBe("x:2");
            });
          }
        }
        yield* createApplication(Root);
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
      {
        token: first,
        kind: "promise",
        namespace: "one",
        options: function* () {
          return make();
        },
      },
      {
        token: first,
        kind: "promise",
        namespace: "two",
        options: function* () {
          return make();
        },
      },
    ],
  })
  class DuplicateToken {}
  await expect(Effect.runPromise(createApplication(DuplicateToken))).rejects.toThrow(
    "Duplicate provider",
  );
  expect(factories).toBe(0);

  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    policies: [
      {
        token: first,
        kind: "promise",
        namespace: "same",
        options: function* () {
          return make();
        },
      },
      {
        token: second,
        kind: "promise",
        namespace: "same",
        options: function* () {
          return make();
        },
      },
    ],
  })
  class DuplicateNamespace {}
  await expect(Effect.runPromise(createApplication(DuplicateNamespace))).rejects.toThrow(
    "Duplicate provider",
  );
  expect(factories).toBe(0);
});

it("reports defaults and policy option failures as they are and invalid values as configuration errors", async () => {
  const token = createToken<Policy>("config");
  const cause = new Error("configuration failed");
  @Module()
  @UseCache({ adapter: memory({ capacity: 4 }), policies: [] }, async function* () {
    throw cause;
  })
  class InvalidDefaults {}
  await expect(Effect.runPromise(createApplication(InvalidDefaults))).rejects.toBe(cause);

  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    policies: [
      {
        token,
        kind: "promise",
        namespace: "failed",
        options: async function* () {
          throw cause;
        },
      },
    ],
  })
  class InvalidPolicy {}
  await expect(Effect.runPromise(createApplication(InvalidPolicy))).rejects.toBe(cause);

  const invalid = { adapter: memory({ capacity: 4 }), policies: [] };
  expect(() => UseCache(invalid, { localCapacity: null } as never)).toThrow(
    "Invalid local cache capacity",
  );
  expect(() => UseCache(invalid, Effect.succeed({}) as never)).toThrow("Invalid cache defaults");

  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    policies: [
      {
        token,
        kind: "promise",
        namespace: "effect-config",
        options: Effect.succeed(config) as never,
      },
    ],
  })
  class EffectPolicy {}
  await expect(Effect.runPromise(createApplication(EffectPolicy))).rejects.toMatchObject({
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
    policies: [{ token, kind: "promise", namespace: "visible", options: config }],
  })
  class Owner {}
  @Module()
  @UseModule(Owner)
  @UseLayer(Service)
  class Visible {
    async onApplicationExecute(module: ModuleContext) {
      await expect(module.get(Service).read("ok")).resolves.toBe("ok");
    }
  }
  await Effect.runPromise(createApplication(Visible));

  @Module()
  @UseLayer(Service)
  class Hidden {}
  @Module()
  @UseModule(Owner)
  @UseModule(Hidden)
  class Root {}
  await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
    "Hidden cannot access provider",
  );
  await expect(Effect.runPromise(createApplication(Hidden))).rejects.toThrow("Missing provider");

  @Module()
  @UseCache({
    adapter: memory({ capacity: 4 }),
    policies: [
      {
        token,
        kind: "promise",
        namespace: "cycle",
        options: function* () {
          yield* serviceKey(Service);
          return config;
        },
      },
    ],
  })
  @UseLayer(Service)
  class Cycle {}
  await expect(Effect.runPromise(createApplication(Cycle))).rejects.toThrow("Provider cycle");
});
