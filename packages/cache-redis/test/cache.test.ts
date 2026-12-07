import { NodeRedis } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { cache, CacheError } from "@efkit/cache";
import { Module, UseLayer, type ModuleContext } from "@efkit/core";
import { Context, Effect, Layer, Schema } from "effect";
import { Persistence, Redis } from "effect/persistence";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { redis } from "../src/index.js";
import { redisOptions } from "./support/redis-options.js";

const connection = process.env.EFKIT_CACHE_REDIS_SOCKET || process.env.EFKIT_TEST_REDIS_URL;
const schema = Schema.Struct({ id: Schema.String, value: Schema.Number });

it.skipIf(!connection)(
  "shares cache entries across apps, expires and invalidates with L1 disabled",
  async () => {
    const namespace = `efkit-cache-test-${randomUUID()}`;
    let firstLoads = 0;
    let secondLoads = 0;
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(NodeRedis.layer(redisOptions()));
          const connection = Context.get(services, Redis.Redis);
          const definition = redis(connection);
          let firstApp: ModuleContext | undefined;
          @Module()
          @UseLayer(definition.provider)
          class Root {
            onApplicationExecute(module: ModuleContext) {
              return Effect.gen(function* () {
                if (!firstApp) {
                  firstApp = module;
                  yield* createApplication(Root);
                  return;
                }
                const policy = { namespace, ttl: 5_000, key: (id: string) => [id], schema };
                const first = yield* cache({
                  adapter: firstApp.get(definition.token),
                  policy,
                  load: (id: string) => Effect.sync(() => ({ id, value: ++firstLoads })),
                });
                const second = yield* cache({
                  adapter: module.get(definition.token),
                  policy,
                  load: (id: string) => Effect.sync(() => ({ id, value: ++secondLoads + 10 })),
                });
                expect(yield* first.get("a")).toEqual({ id: "a", value: 1 });
                const shared = yield* second.get("a");
                expect(shared).toEqual({ id: "a", value: 1 });
                Object.assign(shared, { value: 99 });
                expect(yield* second.get("a")).toEqual({ id: "a", value: 1 });
                expect(secondLoads).toBe(0);
                yield* first.invalidate("a");
                expect(yield* second.get("a")).toEqual({ id: "a", value: 11 });
                expect(secondLoads).toBe(1);
                yield* second.invalidate("a");

                const expiring = yield* cache({
                  adapter: firstApp.get(definition.token),
                  policy: { ...policy, namespace: `${namespace}-expiry`, ttl: 25 },
                  load: (id: string) => Effect.sync(() => ({ id, value: ++firstLoads })),
                });
                expect(yield* expiring.get("b")).toEqual({ id: "b", value: 2 });
                yield* Effect.sleep("100 millis");
                expect(yield* expiring.get("b")).toEqual({ id: "b", value: 3 });
                yield* expiring.invalidate("b");
              });
            }
          }
          yield* createApplication(Root);
        }),
      ),
    );
  },
);

it("reports Redis read failures as cache errors", async () => {
  const underlying = new Error("Redis unavailable");
  const failure = new Redis.RedisError({ cause: underlying });
  const definition = redis(
    Redis.Redis.of({
      send: () => Effect.fail(failure),
      subscribe: () => Effect.never,
      eval: () => () => Effect.fail(failure),
      reserve: Effect.never,
    }),
  );
  @Module()
  @UseLayer(definition.provider)
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return Effect.gen(function* () {
        const handle = yield* cache({
          adapter: module.get(definition.token),
          policy: { namespace: `failed-${randomUUID()}`, ttl: 100, key: () => ["x"], schema },
          load: () => Effect.succeed({ id: "x", value: 1 }),
        });
        const error = yield* Effect.flip(handle.get());
        expect(error).toBeInstanceOf(CacheError);
        expect(error).toMatchObject({
          operation: "read",
          cause: expect.any(Persistence.PersistenceError),
        });
        expect((error.cause as Persistence.PersistenceError).cause).toBe(underlying);
      });
    }
  }
  await Effect.runPromise(createApplication(Root));
});
