# @efkit/cache-redis

`redis(connection)` returns an `AdapterDefinition` for `UseCache`. Pass an
Effect `Redis.Redis` service or an owner-visible token for one:

```ts
import { UseCache } from "@efkit/cache";
import { redis } from "@efkit/cache-redis";
import { Module } from "@efkit/core";
import { Redis } from "effect/persistence";

@Module()
@UseCache({ adapter: redis(Redis.Redis), policies: [] })
class UsersModule {}
```

The host can supply `NodeRedis.layer` in its Effect environment. A supplied
Redis service remains host-owned; closing the Efkit application does not close
it. A service acquired by a scoped Efkit provider is released after dependent
cache policies. The adapter uses Effect's unstable `Persistence.layerRedis`;
the [cache guide](../cache/README.md) describes TTL, invalidation and
cross-process consistency.

## Integration tests

Set `EFKIT_TEST_REDIS_URL` to a dedicated test Redis, or set
`EFKIT_CACHE_REDIS_SOCKET` to a Unix socket. The socket takes precedence when
both are set. Without either value, the live Redis cases are skipped.

```sh
EFKIT_TEST_REDIS_URL=redis://127.0.0.1:6379 pnpm exec vitest run packages/resilience/cache-redis/test
```
