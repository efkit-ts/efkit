import { createApplication } from "@efkit/app";
import { createToken, Module, serviceKey, UseLayer, type ModuleContext } from "@efkit/core";
import { Retry, UseRetry } from "@efkit/retry";
import { Cause, Context, Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import type { CachePolicy } from "../src/index.js";
import { Cacheable, CacheError, memory, UseCache } from "../src/index.js";

const User = Schema.Struct({ id: Schema.String, value: Schema.Number });
type User = typeof User.Type;
const UserById = createToken<CachePolicy<[id: string], User, "promise">>("user-by-id");

describe("cache decorators", () => {
  it("binds a named policy, returns fresh values and exposes invalidation", async () => {
    let loads = 0;
    let defaults = 0;
    class Settings {
      readonly ttl = 60_000;
    }
    class Users {
      @Cacheable(UserById)
      async find(id: string): Promise<User> {
        return { id, value: ++loads };
      }
    }
    @Module()
    @UseLayer(Settings)
    @UseCache(
      {
        adapter: memory({ capacity: 10 }),
        policies: [
          {
            token: UserById,
            kind: "promise",
            namespace: "users",
            options: async function* () {
              const settings = yield* serviceKey(Settings);
              return { ttl: settings.ttl, key: (id: string) => [id], schema: User };
            },
          },
        ],
      },
      async function* () {
        defaults++;
        const settings = yield* serviceKey(Settings);
        return { localCapacity: 10, localTtl: settings.ttl };
      },
    )
    @UseLayer(Users)
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          const users = module.get(Users);
          if (defaults === 2) {
            expect(yield* Effect.promise(() => users.find("one"))).toEqual({ id: "one", value: 3 });
            return;
          }
          expect(defaults).toBe(1);
          const first = yield* Effect.promise(() => users.find("one"));
          Object.assign(first, { value: 99 });
          expect(yield* Effect.promise(() => users.find("one"))).toEqual({ id: "one", value: 1 });
          expect(loads).toBe(1);
          yield* module.get(UserById).invalidate("one");
          expect(yield* Effect.promise(() => users.find("one"))).toEqual({ id: "one", value: 2 });
          yield* createApplication(Root);
          expect(defaults).toBe(2);
          expect(yield* Effect.promise(() => users.find("one"))).toEqual({ id: "one", value: 2 });
          expect(() => new Users().find("one")).toThrow("constructed by Efkit DI");
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("preserves retry dependencies in either decorator order", async () => {
    const First = createToken<CachePolicy<[id: string], string, "promise">>("first");
    const Second = createToken<CachePolicy<[id: string], string, "promise">>("second");
    let firstCalls = 0;
    let secondCalls = 0;
    class Service {
      @Retry("attempt")
      @Cacheable(First)
      async first(id: string): Promise<string> {
        if (++firstCalls === 1) {
          throw new Error("retry first");
        }
        return id;
      }
      @Cacheable(Second)
      @Retry("attempt")
      async second(id: string): Promise<string> {
        if (++secondCalls === 1) {
          throw new Error("retry second");
        }
        return id;
      }
    }
    @Module()
    @UseRetry({ name: "attempt" }, { attempts: 2 })
    @UseCache({
      adapter: memory({ capacity: 10 }),
      policies: [
        {
          token: First,
          kind: "promise",
          namespace: "first",
          options: { ttl: 1000, key: (id: string) => [id], schema: Schema.String },
        },
        {
          token: Second,
          kind: "promise",
          namespace: "second",
          options: { ttl: 1000, key: (id: string) => [id], schema: Schema.String },
        },
      ],
    })
    @UseLayer(Service)
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const service = module.get(Service);
        expect(await service.first("a")).toBe("a");
        expect(await service.first("a")).toBe("a");
        expect(await service.second("b")).toBe("b");
        expect(await service.second("b")).toBe("b");
        expect([firstCalls, secondCalls]).toEqual([2, 2]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("supports custom decorator aliases and respects inherited method shadowing", async () => {
    const token = createToken<CachePolicy<[id: string], string, "promise">>("inherited");
    const Cached = () => Cacheable(token);
    let inheritedCalls = 0;
    let shadowCalls = 0;
    class Base {
      @Cached()
      async read(id: string): Promise<string> {
        inheritedCalls++;
        return id;
      }
    }
    class Inherited extends Base {}
    class Shadow extends Base {
      override async read(id: string): Promise<string> {
        shadowCalls++;
        return id;
      }
    }
    @Module()
    @UseCache({
      adapter: memory({ capacity: 4 }),
      policies: [
        {
          token,
          kind: "promise",
          namespace: "inherited",
          options: { ttl: 1000, key: (id: string) => [id], schema: Schema.String },
        },
      ],
    })
    @UseLayer(Inherited)
    @UseLayer(Shadow)
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const inherited = module.get(Inherited);
        const shadow = module.get(Shadow);
        expect(await inherited.read("x")).toBe("x");
        expect(await inherited.read("x")).toBe("x");
        expect(await shadow.read("x")).toBe("x");
        expect(await shadow.read("x")).toBe("x");
        expect([inheritedCalls, shadowCalls]).toEqual([1, 2]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("keeps Effect methods lazy and runs misses with the first caller's services", async () => {
    const Prefix = Context.Service<string>("test/cache-prefix");
    const token =
      createToken<CachePolicy<[id: string], string, "effect", "domain", string>>("effect-policy");
    let loads = 0;
    class Service {
      @Cacheable(token)
      read(id: string): Effect.Effect<string, "domain" | CacheError, string> {
        return Effect.map(Prefix, (prefix) => {
          loads++;
          return `${prefix}:${id}`;
        });
      }
    }
    @Module()
    @UseCache({
      adapter: memory({ capacity: 4 }),
      policies: [
        {
          token,
          kind: "effect",
          namespace: "effects",
          options: { ttl: 1000, key: (id: string) => [id], schema: Schema.String },
        },
      ],
    })
    @UseLayer(Service)
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          const effect = module.get(Service).read("x");
          expect(loads).toBe(0);
          expect(yield* effect.pipe(Effect.provideService(Prefix, "first"))).toBe("first:x");
          expect(yield* effect.pipe(Effect.provideService(Prefix, "second"))).toBe("first:x");
          expect(loads).toBe(1);
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("rejects static methods and leaves factory-created instances unbound", async () => {
    expect(() => {
      class Static {
        @Cacheable(UserById)
        static async find(id: string): Promise<User> {
          return { id, value: 1 };
        }
      }
      return Static;
    }).toThrow("@Cacheable requires a public instance method");
    expect(() => {
      class Private {
        @Cacheable(UserById)
        async #find(id: string): Promise<User> {
          return { id, value: 1 };
        }
        read() {
          return this.#find("x");
        }
      }
      return Private;
    }).toThrow("@Cacheable requires a public instance method");

    class Service {
      @Cacheable(UserById)
      async find(id: string): Promise<User> {
        return { id, value: 1 };
      }
    }
    @Module()
    @UseCache({
      adapter: memory({ capacity: 4 }),
      policies: [
        {
          token: UserById,
          kind: "promise",
          namespace: "factory",
          options: { ttl: 1000, key: (id: string) => [id], schema: User },
        },
      ],
    })
    @UseLayer({
      token: Service,
      *use() {
        return new Service();
      },
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        expect(() => module.get(Service).find("x")).toThrow("constructed by Efkit DI");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("reports a loader returning the wrong runtime kind on a miss", async () => {
    const PromisePolicy = createToken<CachePolicy<[id: string], string, "promise">>("promise-kind");
    const EffectPolicy = createToken<CachePolicy<[id: string], string, "effect">>("effect-kind");
    class Service {
      @Cacheable(PromisePolicy)
      promise(_id: string): Promise<string> {
        return 42 as never;
      }
      @Cacheable(EffectPolicy)
      effect(_id: string): Effect.Effect<string, CacheError> {
        return 42 as never;
      }
    }
    @Module()
    @UseCache({
      adapter: memory({ capacity: 4 }),
      policies: [
        {
          token: PromisePolicy,
          kind: "promise",
          namespace: "promise-kind",
          options: { ttl: 1000, key: (id: string) => [id], schema: Schema.String },
        },
        {
          token: EffectPolicy,
          kind: "effect",
          namespace: "effect-kind",
          options: { ttl: 1000, key: (id: string) => [id], schema: Schema.String },
        },
      ],
    })
    @UseLayer(Service)
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          yield* Effect.promise(() =>
            expect(module.get(Service).promise("x")).rejects.toBeInstanceOf(TypeError),
          );
          const error = yield* module
            .get(Service)
            .effect("x")
            .pipe(Effect.catchCause((cause) => Effect.succeed(Cause.squash(cause))));
          expect(error).toBeInstanceOf(TypeError);
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});

function checkCacheableTypes() {
  const EffectPolicy =
    createToken<CachePolicy<[id: string], string, "effect", "failure", never>>("effect");
  const NoDomainError = createToken<CachePolicy<[id: string], string, "effect">>("no-domain-error");
  class Valid {
    @Cacheable(EffectPolicy)
    read(_id: string): Effect.Effect<string, "failure" | CacheError> {
      return Effect.succeed("ok");
    }
  }
  class Invalid {
    // @ts-expect-error Effect error channels must include CacheError.
    @Cacheable(EffectPolicy)
    missingError(_id: string): Effect.Effect<string, "failure"> {
      return Effect.succeed("bad");
    }
    // @ts-expect-error Even a never-error loader must declare CacheError.
    @Cacheable(NoDomainError)
    noError(_id: string): Effect.Effect<string> {
      return Effect.succeed("bad");
    }
    // @ts-expect-error The method cannot require services outside its policy.
    @Cacheable(EffectPolicy)
    extraService(_id: string): Effect.Effect<string, "failure" | CacheError, "extra"> {
      return Effect.succeed("bad");
    }
    // @ts-expect-error A promise policy cannot decorate a synchronous method.
    @Cacheable(UserById)
    synchronous(_id: string): User {
      return { id: "bad", value: 0 };
    }
    // @ts-expect-error The argument type must match the policy.
    @Cacheable(UserById)
    async wrongArgument(_id: number): Promise<User> {
      return { id: "bad", value: 0 };
    }
    // @ts-expect-error The result type must match the policy.
    @Cacheable(UserById)
    async wrongResult(_id: string): Promise<string> {
      return "bad";
    }
    // @ts-expect-error Additional arguments could change the cached result.
    @Cacheable(UserById)
    async extraArgument(_id: string, _extra?: string): Promise<User> {
      return { id: "bad", value: 0 };
    }
  }
  const adapter = memory({ capacity: 1 });
  const wrongKind = {
    token: UserById,
    kind: "effect" as const,
    namespace: "wrong",
    options: { ttl: 1, key: (id: string) => [id], schema: User },
  };
  UseCache({
    adapter,
    // @ts-expect-error Registration kind must match the policy token.
    policies: [wrongKind],
  });
  const wrongKey = {
    token: UserById,
    kind: "promise" as const,
    namespace: "wrong",
    options: { ttl: 1, key: (id: number) => [String(id)], schema: User },
  };
  UseCache({
    adapter,
    // @ts-expect-error The key arguments must match the policy token.
    policies: [wrongKey],
  });
  const wrongSchema = {
    token: UserById,
    kind: "promise" as const,
    namespace: "wrong",
    options: { ttl: 1, key: (id: string) => [id], schema: Schema.String },
  };
  UseCache({
    adapter,
    // @ts-expect-error The schema result must match the policy token.
    policies: [wrongSchema],
  });
  UseCache(
    { adapter, policies: [] },
    // @ts-expect-error Defaults are cache defaults, not a policy configuration.
    { ttl: 1 },
  );
  return [Valid, Invalid];
}
void checkCacheableTypes;
