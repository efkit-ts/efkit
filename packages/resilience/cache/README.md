# @efkit/cache

[![npm](https://img.shields.io/npm/v/@efkit/cache/alpha)](https://www.npmjs.com/package/@efkit/cache)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/resilience/cache)

Named cache-aside policies for Promise and Effect methods. The original method
loads a value on a miss; the adapter stores encoded data through Effect's
unstable `PersistedCache` and `Persistence` APIs.

```ts
import { Cacheable, memory, UseCache, type CachePolicy } from "@efkit/cache";
import { createToken, Module, UseLayer } from "@efkit/core";
import { methodDependency } from "@efkit/core/extension";
import { Schema } from "effect";

const UserSchema = Schema.Struct({ id: Schema.String, name: Schema.String });
type User = typeof UserSchema.Type;
const UserById = createToken<CachePolicy<[id: string], User, "promise">>("user-by-id");

class UserRepository {
  async findById(id: string): Promise<User> {
    return { id, name: "Ada" };
  }
}

class UserService {
  @Cacheable(UserById)
  async findById(id: string): Promise<User> {
    return readRepository(this).findById(id);
  }
}
const readRepository = methodDependency(
  Object.getOwnPropertyDescriptor(UserService.prototype, "findById")!.value,
  UserRepository,
);

@Module()
@UseLayer(UserRepository)
@UseCache({
  adapter: memory({ capacity: 1000 }),
  policies: [
    {
      token: UserById,
      kind: "promise",
      namespace: "users.by-id.v1",
      options: {
        ttl: 60_000,
        key: (id: string) => [id],
        schema: UserSchema,
      },
    },
  ],
})
@UseLayer(UserService)
class UsersModule {}
```

`UseCache({ adapter, policies }, defaults?)` accepts an adapter token or an
`AdapterDefinition`. Its static policy registrations identify tokens, method
kinds and namespaces before dependency planning. The defaults (`{ localCapacity,
localTtl }`) and each policy's `options` are the value, or a generator that reads
owner-visible services with `yield*` and returns it; an invalid value is a
`CacheError` with operation `config`. Policies are ordinary providers and obey
module visibility, duplicate-token and cycle checks.
Duplicate namespaces in one application fail bootstrap. `memory({ capacity })`
creates a bounded backing store; `@efkit/cache-redis` provides `redis`.

Each policy factory supplies a positive TTL in milliseconds, a synchronous
`key(...args)` returning a nonempty string tuple, and an Effect success schema
whose codec needs no services. Keys must include tenant and every other input
that affects the result. Keys are visible to the backing store: do not put
credentials or sensitive plaintext in them. A policy token represents one
logical query and can be shared only when arguments, result schema,
authorization boundaries and loader semantics match. Keep namespaces stable
across processes and bump them for incompatible schema or key changes.

`@Cacheable` supports public instance methods of Efkit class providers, after
construction. Factory-created and manually constructed instances are not bound.
The token's `"promise"` or `"effect"` kind must match the method. An Effect
method's declared error channel must include `CacheError`; its domain errors
and service requirements are retained. For example:

```ts
import type { Effect } from "effect";
import { Cacheable, type CacheError, type CachePolicy } from "@efkit/cache";
import { createToken } from "@efkit/core";

const ById = createToken<CachePolicy<[string], User, "effect", DomainError, Repository>>("by-id");

class Users {
  @Cacheable(ById)
  find(id: string): Effect.Effect<User, DomainError | CacheError, Repository> {
    return loadUser(id);
  }
}
```

Calls with the same key coalesce while the local pending entry remains present.
The loader uses the first caller's services and runs in a child fiber; later
waiters' services are not used. Its result must depend only on keyed arguments
and stable application services, not per-invocation ambient context, scoped
resources or mutable permissions. The cache child is not registered with the
caller's supervisor. Evicting a pending entry can allow another load for the
same key. Do not recursively load the same policy and key from its own loader.
`@Retry` and `@Cacheable` may be composed in either order; custom decorators
should return `Cacheable(token)`.

The policy handle provides `invalidate(...args): Effect<void, CacheError>`.
It removes the backing entry first, then this handle's L1 entry. It does not
broadcast to other handles or stop an in-flight load from writing stale data.
Invalidation after a database write is best effort, not atomic.

For standalone Effect code, `cache({ adapter, policy, load })` acquires a
reusable handle in the caller's `Scope`; use its Effect-returning `get` and
`invalidate` methods:

```ts
import { cache, type CacheAdapter } from "@efkit/cache";
import { Effect, Schema } from "effect";

declare const adapter: CacheAdapter;
const program = Effect.scoped(
  Effect.gen(function* () {
    const handle = yield* cache({
      adapter,
      policy: {
        namespace: "greeting.v1",
        ttl: 1000,
        key: (name: string) => [name],
        schema: Schema.String,
      },
      load: (name: string) => Effect.succeed(`Hello ${name}`),
    });
    return yield* handle.get("Ada");
  }),
);
```

Configuration and infrastructure errors are tagged
`CacheError` values with an operation and original cause. Loader failures keep
their original error or Cause. Cache successes only; failures are not retained.
The codec must round-trip each value through JSON with Effect structural
equality. Every return, including a miss, decodes a fresh value.

The default per-policy L1 capacity is 1000 and its TTL is zero, meaning no
retained L1 result. `localCapacity` and `localTtl` can be set in defaults or a
policy. Memory backing capacity is shared across namespaces; each live policy
also has its own L1 capacity. These limits count entries, not bytes or
concurrent work. Cache expiry uses the clock active at acquisition.

Redis shares backing entries across applications. A positive local TTL can
serve a stale L1 value after another process invalidates or expires the backing
entry, for up to that local TTL. An entry loaded immediately before backing
expiry can survive up to the backing TTL plus local TTL from its original
write. Distributed misses and stale concurrent writes are still possible.

Shutdown rejects new operations and drains admitted work before releasing the
adapter. Ordinary Promises cannot be cancelled, and a pending Promise or store
mutation may delay shutdown until it settles, even if its caller is interrupted.
