import { NodeRedis } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { createToken, Module, UseLayer, type ModuleContext } from "@efkit/core";
import { Context, Duration, Effect, Exit, Layer, Schema } from "effect";
import { Persistable, Persistence, Redis } from "effect/persistence";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { redis } from "../src/index.js";
import { redisOptions } from "./support/redis-options.js";

const connection = process.env.EFKIT_CACHE_REDIS_SOCKET || process.env.EFKIT_TEST_REDIS_URL;

it("rejects malformed Redis services", () => {
  expect(() => redis(null as never)).toThrow(
    "Redis cache requires a Redis service or injection token",
  );
});

it("rejects an invalid injected Redis service during startup", async () => {
  const token = createToken<Redis.Redis["Service"]>("invalid-redis");
  const adapter = redis(token);
  @Module()
  @UseLayer(token, {} as never)
  @UseLayer(adapter.provider)
  class Root {}
  await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
    "Redis cache requires a Redis service or injection token",
  );
});

class Query extends Persistable.Class<{ payload: { key: string } }>()("cache-redis-test", {
  primaryKey: ({ key }) => key,
  success: Schema.String,
  error: Schema.Never,
}) {}

it("surfaces Redis store errors without a success-shaped fallback", async () => {
  const cause = new Error("Redis unavailable");
  const failure = new Redis.RedisError({ cause });
  const adapter = redis(
    Redis.Redis.of({
      send: () => Effect.fail(failure),
      subscribe: () => Effect.never,
      eval: () => () => Effect.fail(failure),
      reserve: Effect.never,
    }),
  );
  let error: unknown;
  @Module()
  @UseLayer(adapter.provider)
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return Effect.gen(function* () {
        const store = yield* module.get(adapter.token).persistence.make({ storeId: "failure" });
        error = yield* Effect.flip(store.get(new Query({ key: "key" })));
      });
    }
  }
  await Effect.runPromise(createApplication(Root));
  expect(error).toBeInstanceOf(Persistence.PersistenceError);
  expect((error as Persistence.PersistenceError).cause).toBe(cause);
});

it.skipIf(!connection)(
  "shares Redis entries across adapters without closing the host service",
  async () => {
    let client: NodeRedis.NodeRedis["Service"]["client"] | undefined;
    const namespace = `efkit-test-${randomUUID()}`;
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(NodeRedis.layer(redisOptions()));
          const connection = Context.get(services, Redis.Redis);
          client = Context.get(services, NodeRedis.NodeRedis).client;
          const direct = redis(connection);
          const injected = redis(Redis.Redis);
          let first: ModuleContext;
          @Module()
          @UseLayer(Redis.Redis, connection)
          @UseLayer(injected.provider)
          class Injected {
            onApplicationExecute(second: ModuleContext) {
              return Effect.gen(function* () {
                const a = yield* first.get(direct.token).persistence.make({
                  storeId: namespace,
                  timeToLive: () => Duration.minutes(1),
                });
                const b = yield* second.get(injected.token).persistence.make({
                  storeId: namespace,
                  timeToLive: () => Duration.minutes(1),
                });
                const query = new Query({ key: "shared" });
                yield* a.set(query, Exit.succeed("value"));
                const read = yield* b.get(query);
                expect(read && Exit.isSuccess(read) && read.value).toBe("value");
                yield* b.remove(query);
                expect(yield* a.get(query)).toBeUndefined();
                const expiring = yield* first.get(direct.token).persistence.make({
                  storeId: `${namespace}-expiry`,
                  timeToLive: () => Duration.millis(25),
                });
                yield* expiring.set(query, Exit.succeed("temporary"));
                yield* Effect.sleep("100 millis");
                expect(yield* expiring.get(query)).toBeUndefined();
              });
            }
          }
          @Module()
          @UseLayer(direct.provider)
          class Direct {
            onApplicationExecute(module: ModuleContext) {
              first = module;
              return createApplication(Injected);
            }
          }
          yield* createApplication(Direct);
          expect(yield* connection.send("PING")).toBe("PONG");
          expect(client.isOpen).toBe(true);
        }),
      ),
    );
    expect(client?.isOpen).toBe(false);
  },
);
