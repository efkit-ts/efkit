import type { CacheAdapter } from "@efkit/cache";
import type { Token } from "@efkit/core";
import type { AdapterDefinition } from "@efkit/core/extension";
import { createToken } from "@efkit/core";
import { Context, Effect, Layer, Predicate } from "effect";
import { Persistence, Redis } from "effect/persistence";

type RedisService = Redis.Redis["Service"];

function isToken(value: RedisService | Token<RedisService>): value is Token<RedisService> {
  return typeof value === "symbol" || typeof value === "function" || Context.isKey(value);
}

function isRedisService(value: unknown): value is RedisService {
  return (
    Predicate.isObject(value) &&
    typeof value.send === "function" &&
    typeof value.eval === "function" &&
    typeof value.subscribe === "function" &&
    Effect.isEffect(value.reserve)
  );
}

export function redis(
  connection: RedisService | Token<RedisService>,
  token: Token<CacheAdapter> = createToken<CacheAdapter>("cache/redis"),
): AdapterDefinition<CacheAdapter> {
  if (!isToken(connection) && !isRedisService(connection)) {
    throw new TypeError("Redis cache requires a Redis service or injection token");
  }
  const inject = isToken(connection) ? [connection] : [];
  return {
    token,
    provider: {
      token,
      inject,
      useEffect: (provided: RedisService) =>
        Effect.gen(function* () {
          const service = isToken(connection) ? provided : connection;
          if (!isRedisService(service)) {
            return yield* Effect.die(
              new TypeError("Redis cache requires a Redis service or injection token"),
            );
          }
          const services = yield* Layer.build(
            Persistence.layerRedis.pipe(Layer.provide(Layer.succeed(Redis.Redis)(service))),
          );
          return Object.freeze({ persistence: Context.get(services, Persistence.Persistence) });
        }),
    },
  };
}
