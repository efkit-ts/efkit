# @effex/cache-redis

`redis(connection)` returns an `AdapterDefinition` for `UseCache`. Pass an
Effect `Redis.Redis` service or an owner-visible token for one:

```ts
import { UseCache } from "@effex/cache";
import { redis } from "@effex/cache-redis";
import { Module } from "@effex/core";
import { Redis } from "effect/persistence";

@Module()
@UseCache({ adapter: redis(Redis.Redis), policies: [] })
class UsersModule {}
```

The host can supply `NodeRedis.layer` in its Effect environment. A supplied
Redis service remains host-owned; closing the Effex application does not close
it. A service acquired by a scoped Effex provider is released after dependent
cache policies. The adapter uses Effect's unstable `Persistence.layerRedis`;
the [cache guide](../cache/README.md) describes TTL, invalidation and
cross-process consistency.
