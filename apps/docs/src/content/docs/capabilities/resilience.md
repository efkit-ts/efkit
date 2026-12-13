---
title: Cache, retry, and rate limiting
description: Select policies for cached reads, retries, and quotas.
---

These are separate capabilities. Install only the packages needed by the
application and make their policy providers visible to the consuming module.

## Cache

Choose an adapter for `UseCache`:

- **In memory:** `memory` from [`@efkit/cache`](/api/cache/).
- **Redis:** `redis` from [`@efkit/cache-redis`](/api/cache-redis/).

A policy declares its TTL, key, and Effect success schema. Include every
input that changes the result in the key; do not put credentials in keys.

```ts
import { createApplication } from "@efkit/app";
import { Cacheable, memory, UseCache, type CachePolicy } from "@efkit/cache";
import { createToken, Module, UseLayer, type ModuleContext } from "@efkit/core";
import { Effect, Schema } from "effect";

const ByName = createToken<CachePolicy<[name: string], string, "promise">>("greeting-by-name");

class Greetings {
  @Cacheable(ByName)
  async greet(name: string) {
    return `Hello, ${name}!`;
  }
}

@Module()
@UseCache({
  adapter: memory({ capacity: 100 }),
  policies: [
    {
      token: ByName,
      kind: "promise",
      namespace: "greetings.v1",
      options: { ttl: 60_000, key: (name: string) => [name], schema: Schema.String },
    },
  ],
})
@UseLayer(Greetings)
class GreetingsModule {
  onApplicationExecute(module: ModuleContext) {
    return Effect.gen(function* () {
      const greeting = yield* Effect.promise(() => module.get(Greetings).greet("Ada"));
      yield* module.get(ByName).invalidate("Ada");
      console.log(greeting);
    });
  }
}

await Effect.runPromise(createApplication(GreetingsModule));
```

The execute hook calls the method normally and invalidates a key after the
underlying data changes.

`@Cacheable` also supports Effect-returning methods when the policy kind is
`"effect"`; their error type must include `CacheError`. For standalone Effect
code, acquire a handle in a scope:

```ts
import { cache, type CacheAdapter } from "@efkit/cache";
import { Effect, Schema } from "effect";

declare const adapter: CacheAdapter; // Supply an acquired adapter.
const program = Effect.scoped(
  Effect.gen(function* () {
    const greetings = yield* cache({
      adapter,
      policy: {
        namespace: "greeting.v1",
        ttl: 60_000,
        key: (name: string) => [name],
        schema: Schema.String,
      },
      load: (name: string) => Effect.succeed(`Hello ${name}`),
    });
    const greeting = yield* greetings.get("Ada");
    yield* greetings.invalidate("Ada");
    return greeting;
  }),
);
```

For Redis, replace `memory(...)` with `redis(Redis.Redis)` from
`@efkit/cache-redis` and supply the Effect Redis service. Invalidation is not
atomic with writes and does not broadcast to other local handles; Redis-backed
local entries can remain stale after another process invalidates them.

## A custom adapter

A cache adapter is an Effect persistence service:

```ts
import type { CacheAdapter } from "@efkit/cache";
import type { Persistence } from "effect/persistence";

interface CacheAdapter {
  readonly persistence: Persistence.Persistence["Service"];
}
```

Supply a `persistence` that stores and loads the cached values, then pass it
to `UseCache` or `cache` as the adapter. See
[Write your extension](/extensions/write-your-extension/) for how a module
resolves an adapter.

The [cache guide](https://github.com/efkit-ts/efkit/tree/main/packages/resilience/cache)
details expiry, concurrency and shutdown. Run [cache a read](/guides/cache/)
to observe a hit and invalidation.

## Retry

`@efkit/retry` applies an explicit policy to Promise or Effect work.
`attempts` includes the initial call. The final failure propagates. Retry
writes only when they are idempotent or deduplicated.

Register a policy and apply it to a DI-constructed method:

```ts
import { createToken, Module, serviceKey, UseLayer, type ModuleContext } from "@efkit/core";
import { Retry, RetryPolicy, UseRetry } from "@efkit/retry";

const DirectoryRead = "directory-read";
const MaxAttempts = createToken<number>("max-attempts");

class Directory {
  @Retry(DirectoryRead, { attempts: 2 })
  async lookup(id: string) {
    const response = await fetch(`https://example.com/users/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error(`Directory returned ${response.status}`);
    return response.text();
  }
}

@Module()
@UseLayer(MaxAttempts, 3)
@UseRetry({ name: DirectoryRead }, function* () {
  return {
    attempts: yield* serviceKey(MaxAttempts),
    backoff: (attempt) => 100 * 2 ** (attempt - 1),
    failPolicy: (error) => (error instanceof TypeError ? RetryPolicy.Retry : RetryPolicy.Fail),
  };
})
@UseLayer(Directory)
class DirectoryModule {
  async onApplicationExecute(module: ModuleContext) {
    const user = await module.get(Directory).lookup("42");
    console.log(user);
  }
}
```

The decorator's optional overrides apply to that method only. Here transport
errors are retried, but the explicit HTTP error is not.

For an unmanaged function, pass a function that starts fresh work on each
attempt. `retry` preserves the Promise or Effect return kind:

```ts
import { retry } from "@efkit/retry";
import { Effect } from "effect";

const promise = retry({ attempts: 3 }, () => fetch("https://example.com"));
const effect = retry({ attempts: 3 }, () => Effect.tryPromise(() => fetch("https://example.com")));
```

Cancellation and Effect defects are not ordinary retryable failures, and retry
cannot cancel an in-flight Promise.

See the [retry guide](https://github.com/efkit-ts/efkit/tree/main/packages/resilience/retry)
and [`@efkit/retry` reference](/api/retry/).

## Rate limiting

`@efkit/rate-limit` attaches a quota to a handler. `UseRateLimiter()` uses
Effect's in-memory store by default. For a shared quota, pass
`RateLimiter.layerStoreRedis` from `effect/persistence` with a host-provided
Redis service. `UseRateLimiter` also accepts another Effect rate-limiter
store layer. An exhausted quota reaches the application's error handling;
the package does not choose an HTTP status automatically.

This example shares one quota across calls to `/status`:

```ts
import { Module } from "@efkit/core";
import { Get, HttpRequestLifecycle, UseHttp } from "@efkit/http";
import { RateLimit, UseRateLimiter } from "@efkit/rate-limit";
import { HttpServerResponse } from "effect/http";

@Get("/status")
@RateLimit({
  lifecycle: HttpRequestLifecycle,
  namespace: "status",
  limit: 60,
  windowMs: 60_000,
  key: () => "all",
})
class ReadStatus {
  handle() {
    return HttpServerResponse.text("ok");
  }
}

@Module()
@UseRateLimiter()
@UseHttp({ handlers: [ReadStatus] })
class StatusModule {}
```

See the [rate-limit guide](https://github.com/efkit-ts/efkit/tree/main/packages/resilience/rate-limit)
and [`@efkit/rate-limit` reference](/api/rate-limit/).
