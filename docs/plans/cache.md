# Named cache policies

## Status and objective

This is an implementation plan, not an instruction to implement the feature
while reading it. A new session must be able to implement and verify it without
the preceding discussion. Do not overwrite the unrelated root `task-plan.md`.

Add opt-in, named cache-aside policies for ordinary Effex services. A method
uses `@Cacheable(POLICY_TOKEN)`; the original method supplies the work on a
miss. `@UseCache` registers policy tokens and selects an adapter through
ordinary owner-scoped DI. Applications can create custom decorators by
delegating to `Cacheable`.

Use Effect 4.2.0 `PersistedCache` as the selected cache mechanism, with
in-memory and Redis-backed `Persistence` adapters. The core cache package owns
neither an HTTP server nor process policy. No changes to event dispatch or
HTTP response caching are in scope.

## Read first

Read `AGENTS.md`, `packages/AGENTS.md`, `packages/core/AGENTS.md`,
`docs/ARCHITECTURE.md`, `docs/AGENT-GUIDE.md`, and all of
`node_modules/effect/AGENTS.md`. Follow the Effect guide links relevant to
scopes, schemas and interruption. Check the actual installed Effect source:

- `node_modules/effect/src/persistence/PersistedCache.ts`,
  `Persistable.ts`, `Persistence.ts`, `Redis.ts`, and `Cache.ts`.
- `packages/retry/README.md` and `packages/retry/src/decorators/` for the
  named policy, wrapper and `methodDependency` patterns.
- `packages/core/src/providers/method-bindings.ts`,
  `create-provider-plan.ts` and `plan-providers.ts` for visibility and
  construction. Factory-created instances do not currently receive method
  bindings.
- `packages/logger/src/decorators/use-logger.ts` and
  `packages/core/src/types/adapter.ts` for adapter tokens and definitions.
- `packages/messaging-kafka/src/services/kafka.ts` for a token-or-instance
  adapter shorthand and ownership.

The worktree may contain unrelated edits, including logger changes. Preserve
them; inspect current files before implementation.

## Public design

The following is illustrative TypeScript; new names do not yet exist.
Application-defined `CacheSettings`, `User`, `UserSchema`, `UserRepository` and
`UserService` stand for ordinary application types.

```ts
const UserById = createToken<CachePolicy<[id: string], User, "promise">>("user-by-id");

class UserService {
  constructor(private readonly repository: UserRepository) {}

  @Cacheable(UserById)
  async findById(id: string): Promise<User> {
    return this.repository.findById(id);
  }
}

@Module()
@UseLayer(UserRepository)
@UseCache({
  adapter: memory({ capacity: 1_000 }),
  inject: [CacheSettings],
  useFactory: (settings: CacheSettings) => ({
    localCapacity: settings.localCapacity,
    localTtl: settings.localTtl,
  }),
  policies: [
    {
      token: UserById,
      kind: "promise",
      namespace: "users.by-id.v1",
      inject: [CacheSettings],
      useFactory: (settings: CacheSettings) => ({
        ttl: settings.userTtl,
        key: (id: string) => [id] as const,
        schema: UserSchema,
      }),
    },
  ],
})
@UseLayer(UserService)
class UsersModule {}

const CacheUser = () => Cacheable(UserById);
```

Decisions:

- `@effex/cache` exports `UseCache`, `Cacheable`, `cache`, `memory`,
  `CacheError`, and type-only contracts including `CachePolicy` and
  `CacheAdapter`. `@effex/cache-redis` exports `redis`. The exact internal file
  layout follows `packages/AGENTS.md`.
- `UseCache` requires a static `adapter` token or `AdapterDefinition`, and a
  static `policies` array of `{ token, kind, namespace, inject?, useFactory }`.
  The optional top-level `{ inject, useFactory }` computes runtime defaults.
  Tokens, kinds, namespaces and dependency lists are known before provider
  planning; a factory cannot invent registrations after planning. Both
  `useFactory` callbacks return configuration, not the policy handle.
  They may return a Promise, not an Effect to be interpreted as configuration.
  The scoped provider awaits asynchronous configuration before acquisition;
  thrown errors and rejections become `CacheError` with operation `config`
  and their original cause. Acquire Effectful resources with `useEffect`.
- A policy factory returns a positive integer `ttl` in milliseconds, a
  deterministic synchronous `key(...args): readonly string[]` and an Effect
  success schema. Require at least one key component. The schema must
  encode/decode without additional Effect services. The optional
  `localCapacity` and `localTtl` overrides have the same units as the defaults.
  Defaults are 1,000 local entries and zero local TTL for both adapters.
  Zero local TTL means no retained L1 result; capacities are positive safe
  integers and nonzero TTLs are integer milliseconds. A policy TTL is at least
  one millisecond, including for Redis. `memory({ capacity })` bounds the
  backing entries across all namespaces, not L1: each policy has a separate
  L1 capacity. Total retained entries are bounded by backing capacity plus
  the sum of L1 capacities across live handles, not by backing capacity alone.
  These limits count entries, not bytes.
- `kind` is `"promise"` or `"effect"` on the static registration and is part
  of the typed token. The resolved handle also carries `kind` at runtime:
  the decorator can read it synchronously from its bound policy before
  returning. This is necessary because a hit must not call the original
  method merely to discover its return kind. Tie the registration and factory
  types to the token's arguments, result and kind. Reject sync methods and
  incompatible decorated signatures at type-check. On a miss, validate that
  the runtime result matches `kind` and surface a `TypeError` if not.
- `CachePolicy<Args, A, Kind, E = never, R = never>` is the injected,
  application-scoped policy
  handle, not a second registry. It exposes Effect-returning
  `invalidate(...args): Effect<void, CacheError>` for explicit eviction.
  For Effect methods, `E` and `R` are the original domain error and service
  types; the method's declared error channel must also include `CacheError`.
  Promise methods do not need an Effect error or environment parameter.
  Factory-inject a symbol token where constructor analysis cannot infer it.
  For non-DI or custom decorators, `cache({ adapter, policy, load })` accepts
  the resolved `CacheAdapter`, a **plain policy configuration** containing
  `namespace`, `ttl`, `key`, `schema`, and optional local settings, and a
  fixed Effect-returning `load(...args)`. It returns an Effect requiring
  `Scope` that acquires a reusable handle. Its `get(...args)` returns
  `Effect<A, E | CacheError, R>` and its `invalidate(...args)` returns
  `Effect<void, CacheError>`. The caller provides and owns that Scope; do not
  recreate the cache on each call or resolve tokens in this function. Calls
  outside `UseCache` are responsible for avoiding namespace collisions. Promise
  loaders can be explicitly adapted to Effects by the caller.
- A `CacheError` is a public tagged error with an operation (`config`, `key`,
  `acquire`, `read`, `encode`, `decode`, `write`, or `invalidate`) and
  original cause, where applicable. Infrastructure failures use this error;
  loader failures remain the original error or Cause. Since a standard method
  decorator cannot change the declared method type, an Effect method must
  explicitly include `CacheError` in its declared error union. Preserve its
  existing error and service types; require this union in compile-time tests.
  Promise methods reject with `CacheError` for infrastructure failures.
- A policy identifies a logical query and result schema, not just a generic
  TTL. Reusing the token deliberately shares a namespace and key space; it is
  correct only when all participating methods have identical arguments,
  results, authorization boundaries and loader semantics. Different queries
  use different policies. Keep store IDs stable across processes for a
  compatible schema; bump the namespace for an incompatible schema or key
  change, including during rolling deployments.
- The adapter selection is a token or a static definition following
  `AdapterDefinition`; adapter factories can inject configuration and acquire
  resources in the existing application scope. A direct host-supplied Redis
  service remains host-owned. A scoped service acquired by Effex is released
  once after its dependents. Do not close a supplied client.
- The decorator supports public instance methods of classes constructed by
  Effex's class-provider path, after construction. Manually created instances,
  factory-produced instances, private/static methods, accessors and calls
  from constructors are unsupported. Type-check and reject unsupported
  declarations where possible; give an explicit runtime error otherwise.
  Custom decorators should return `Cacheable(token)` rather than wrapping it
  in an unrelated replacement.

## Registration and execution

Use normal `UseLayer` declarations and the existing module visibility graph.
Each policy token is a normal provider owned by the module declaring
`UseCache`; no process-global policy map, second DI engine, or method-instance
registry. For each `UseCache`, create a private typed defaults token. Register
the adapter definition provider, a defaults provider under that token, and
one scoped `useEffect` policy provider per public policy token. Each policy
provider injects the adapter token, defaults token and its declared
dependencies, evaluates the policy configuration factory, and constructs the
`PersistedCache` handle in the application scope. A factory returns a plain
configuration value; the policy provider returns the handle.

Each static namespace also registers an internal `Symbol.for` token under an
Effex-specific prefix using `UseLayer`; duplicate namespaces in one
application fail normal duplicate-provider validation before acquisition.
The same namespace may be used in separate applications: if they intentionally
share a Redis backend, they share entries and must use compatible policies.
Do not treat shared Redis data as application-isolated.

Use `methodDependency` to bind a method's policy to its DI-created receiver.
Duplicate tokens, missing/invisible dependencies, cycles, and invalid
configurations must fail through provider planning or explicit validation.
Two applications' DI handles and in-process state remain isolated. For
cross-module use, import the owner module through the existing visibility
rules; sibling modules without visibility must fail bootstrap.

For both methods and standalone calls:

1. Validate policy and compute the string-tuple key before starting the
   loader. Encode that tuple using deterministic JSON array encoding; it is
   injective for arrays of strings. Keep the explicit namespace separate as
   the store ID. Do not infer class/function names, concatenate delimiters, or
   serialize arbitrary arguments. Keys must include tenant and every other
   input affecting a result. Document that keys are visible to the backing
   store and must not contain credentials or sensitive plaintext.
2. Resolve a reusable per-policy cache in the owner application's scope.
   Call `PersistedCache.get` with a `Persistable` request whose primary key
   matches the key used for local equality and invalidation. The loader calls
   the original method with its receiver and original arguments. Do not retain
   arguments, request contexts, permissions, or a call closure as cache-entry
   data after the lookup completes.
3. Give each policy a private Effect `Context.Service` for a per-invocation
   loader. Around `persisted.get(request)`, provide a loader closure holding
   this call's receiver and arguments. The fixed `PersistedCache` lookup
   retrieves and invokes that service. `Persistable.Class` uses structural
   equality of enumerable request fields, not just `PrimaryKey`: request
   objects contain only immutable namespace/key identity, never arguments or
   closures. Use `requireServicesAt: "lookup"` to express lookup requirements
   in the types; it is not runtime context enforcement. Effect's L1
   coalescing forks the first caller's context for the pending lookup; later
   callers share it while the entry remains present.
   The loader runs in that child fiber, not literally in the caller's fiber.
   Completed Effect fibers clear their context. Prove no argument retention
   and safe interruption with the tests below; do not cache caller contexts.
4. Effect methods return a lazy Effect and preserve the declared typed errors,
   service requirements and interruption. The loader child inherits the first
   caller's context; later coalesced callers' services are not used. A loader's
   result must depend only on its keyed arguments and stable application
   services, not per-invocation ambient context, scoped resources or mutable
   permissions. Promise methods return a Promise and run the cache Effect at
   that API boundary with the application environment captured during scoped
   acquisition. Adapt expected rejections using `Effect.tryPromise` with
   identity error mapping, not `Effect.promise` (which treats rejection as a
   defect). A Promise already in flight is not cancellable. Never run an
   Effect inside an Effect via `runPromise`.
5. Cache successes only. Set failure TTL to zero **both** in persistent
   `timeToLive` and in `inMemoryTTL`; otherwise Effect's default L1 retains
   failures for ten seconds. Preserve original loader failures and interruption.
   Surface storage, schema encoding, invalid key and acquisition errors; no
   implicit fail-open or broad catches.
6. Cached values are data, not resources or authorization decisions. Encode
   the loader result with the policy's `Schema.toCodecJson` codec, then JSON
   stringify it **inside the loader before any store write**. Parse and decode
   that text, compare the decoded value to the original with Effect `Equal`,
   and reject a non-round-tripping result as `CacheError("encode")`. Reject
   values JSON cannot represent, including top-level `undefined`. This ensures
   a `Schema.UndefinedOr` field that disappears in JSON fails on the miss,
   rather than succeeding once and failing later; applications can provide a
   codec with an explicit lossless representation. The generated
   `Persistable` success schema is `Schema.String` and its error schema is
   `Schema.Unknown`. Failure TTL is zero before persistence encoding, so
   loader failures are never serialized. L1 retains only immutable JSON text,
   never an application object. Parse and decode a
   fresh value from that text on **every** return, including the initial miss.
   The memory backing stores each encoded `Exit` as JSON text and parses a
   fresh object on every read, matching Redis. This costs serialization and
   does not preserve object identity. Encoding or decoding failure is an
   explicit cache error.

`PersistedCache` catches a `SchemaError` on reads and treats it as a miss.
That is incompatible with the required explicit failure policy. Before
passing the `Persistence` service to `PersistedCache`, narrowly wrap its
store's `get` so a decode `SchemaError` becomes a `PersistenceError` with the
original cause. Delegate all other operations unchanged. Convert store
failures into a private, identifiable `PersistenceError` subtype with the
original error as its cause, then convert only that subtype to public
`CacheError` at the handle boundary. This fits the `PersistenceStore` error
type while avoiding accidental conversion of a loader's own
`PersistenceError`. Apply the same rule to read, write and remove. Verify with
a malformed/schema-incompatible persisted entry and with a loader that itself
fails with `PersistenceError`; do not turn connection errors into misses.
Never modify `node_modules`.

`PersistedCache.invalidate` removes L2 and this instance's L1 only. Expose that
exact behavior; L2 removal happens first and if it fails, L1 remains intact
and the error is surfaced. Do not promise a broadcast, transactional invalidation, or
protection against a concurrent in-flight loader repopulating stale data.
On Redis, default L1 TTL to zero to avoid retained cross-process L1 staleness;
an explicit positive L1 TTL accepts stale reads for up to that local TTL
after a remote invalidation or backing expiry. An L1 entry read immediately
before L2 expires can therefore survive for up to the backing TTL plus the
local TTL from its original write. Even with L1 disabled,
stale writes and concurrent distributed misses remain possible. Document that
invalidating after a successful database write is best effort, not atomic.

## Adapters and lifecycle

- **Memory:** provide a bounded `BackingPersistence` using Effect's `Cache`
  and Effect clock, with a configurable positive capacity and the supplied
  per-entry TTL. The stock `Persistence.layerMemory` is not sufficient: its
  backing map is unbounded, independent of L1 capacity. Use one bounded
  backing Cache **per adapter**, not one per namespace. Its key is the
  JSON-encoded pair `[storeId, primaryKey]`, so stores share only when both
  parts agree. `clear` must remove only the requested store's entries; never
  clear another namespace. This makes `memory({ capacity })` a total backing
  entry limit even if many namespaces are used. Test both L1 and backing
  limits. Expiry must not require a background task. Store `{ value, ttl }`
  as the Effect Cache value; use `Cache.makeWith` and compute TTL from the
  successful Exit's value, mapping an undefined backing TTL to
  `Duration.infinity`. This supports `Cache.set` with a different TTL for each
  entry. Read using `Cache.getOption`, not the lookup. Implement
  multi-get/set, removal, and namespaced clear using the corresponding Effect
  Cache operations. Use Effect's `Persistence.layer` above this backing.
- Capacity bounds retained entries, not bytes or concurrent work. Effect's
  L1 capacity eviction can evict an in-flight key; another caller can then
  start the same loader again. Coalescing is process-local and conditional on
  that pending entry remaining present. Do not promise exactly-once loads,
  impose an undocumented concurrency limit, or count ongoing loaders as
  bounded cached entries.
- **Redis:** adapt a host-supplied `effect/persistence/Redis.Redis` service or
  owner-visible DI token to `Persistence.layerRedis`; no Redis driver type
  appears in the cache contract. Follow the existing `AdapterDefinition`
  pattern and do not close externally owned services. The host may supply an
  Effect `NodeRedis.layer` with its own scoped connection. No SQL adapter or
  distributed lock is included.
- The adapter token resolves to an immutable `CacheAdapter` holding the
  acquired `Persistence.Persistence` service. Its `memory` and `redis`
  definitions each register an Effect-scoped provider. Build the appropriate
  persistence Layer once in that provider's application scope with the
  supplied backing/Redis service, not once per call or policy; policy
  providers inject and use the resulting service. The Redis connection token
  is static and owner-visible. An adapter may be shared deliberately by
  passing the same provided token. Do not expose a cache-wide Redis `clear`;
  Effect's Redis implementation uses `KEYS` and a non-atomic bulk delete.
- A cache's local state, transient work, and adapter resources belong to the
  application scope, not globals. Startup failures roll back acquired
  resources. Each policy handle has a scope-owned gate: atomically reject new
  operations once closed, count admitted calls, and signal a `Deferred` when
  all admitted work has settled. Its finalizer closes the gate and drains it
  before releasing the adapter. Track a started ordinary Promise until the
  underlying Promise actually settles even if its Effect waiter is
  interrupted; the Promise cannot be cancelled, so shutdown can wait for it.
  Document that behavior. Preserve Effect interruption and release owned
  resources after dependents.

## Decorator composition

Current `methodBindings` inspects metadata on the final prototype method only.
Stacking two replacement decorators such as `@Retry` and `@Cacheable` can hide
the inner wrapper's method dependency. Fix this narrowly in the core
extension/retry/cache seam by preserving method dependencies when a supported
decorator replaces a method: copy declared inner method dependencies to the
replacement using the existing metadata store, preserving the original
binding callbacks. Update `Retry` to use the same mechanism. Retain inheritance/shadowing, metadata snapshot
isolation, duplicate validation and existing `Retry` behavior. Verify both
decorator orders and the custom-decorator alias. Do not claim arbitrary
third-party replacement decorators propagate Effex metadata.

## Implementation sequence

1. Add package manifests, build profiles and explicit exports for
   `@effex/cache` and `@effex/cache-redis`, matching `@effex/retry` and the
   repository's package/build rules. Update `tsconfig.json` aliases, the
   tsdown entries and only the necessary unstable Effect API allowlist:
   the specific used exports of `effect/persistence/PersistedCache`,
   `Persistable`, `Persistence`, and `Redis`, plus
   `@effect/platform-node/NodeRedis` in integration tests. Determine exact
   exported symbol identifiers from compiler diagnostics; do not blanket
   suppress diagnostics.
   Add pinned Redis test dependencies only after specifying manifests; use
   the existing package manager and regenerate the lockfile.
2. Implement the bounded memory backing, adapter contracts, strict
   `Persistence` wrapper, and scoped `cache` handle. Prototype the transient
   request/loader bridge first and stop if the concurrency and cleanup
   requirements cannot be satisfied with `PersistedCache`; do not silently
   substitute a different engine or weaken the contract.
3. Implement `UseCache` registration and `Cacheable` binding; preserve
   replacement-decorator dependencies as specified. Implement the Redis
   adapter using a supplied Effect Redis service.
4. Add focused tests and package README examples, then update relevant
   `docs/PACKAGES.md` entries. Document unstable Effect APIs, policy naming,
   schema/versioning, method kinds, key safety, memory limits, ownership and
   cross-process consistency. Do not modify the unrelated task plan.

## Acceptance and verification

Add tests that fail without the implementation; cover the following:

- Static adapter and injected top-level/policy factories; missing, invisible,
  duplicate-token, duplicate-namespace and cyclic dependencies; same token
  in isolated application scopes and intentional Redis sharing across
  applications; supported and unsupported method/provider shapes.
- Custom decorator delegation; compile-time argument/result/kind checks;
  `@Retry` and `@Cacheable` in both orders; inherited/shadowed methods and
  metadata snapshot behavior. Verify a hit never calls the original method.
- Memory and Redis: miss, hit, key isolation, explicit invalidation, TTL
  expiry, schema round-trip including a nontrivial value, and mutation
  isolation. Keys with ambiguous delimiters must not collide. Verify
  different schemas/namespaces and tenant keys remain isolated. Test optional
  fields, undefined-valued fields, pass-through unknown objects and an
  incompatible schema rollout with a new namespace. An undefined field must
  either round-trip with an explicit lossless codec or fail on the initial
  miss without writing; never succeed on the miss and fail on a later hit.
- Default failure TTL zero at **both** layers, original Promise rejection and
  Effect error identity, schema encode/decode failures, malformed backing
  value, adapter get/set/delete failures, and explicit error reporting.
- Concurrent same-key and different-key calls; two callers with equal computed
  keys but different irrelevant argument objects; loader invocation count;
  interruption of one/all Effect waiters; Promise failure and shutdown; no
  retained transient arguments after completion. Set L1 capacity above the
  number of simultaneous keys for the single-loader assertion; separately
  exercise eviction of a pending entry and document that a later lookup may
  invoke the loader again. Verify retention by exposing
  a test-only weak reference to an otherwise unreferenced argument and
  collecting it in a subprocess started with `--expose-gc`; use bounded
  retries and also assert the loader service is absent from completed
  operations. Effect methods are lazy and execute their loader in the first
  caller's child fiber; demonstrate that a second waiter's different
  caller-specific service is not used.
- Capacity and lazy expiration of **both** memory backing and L1. TestClock
  advances deterministic TTL tests. Two cache instances sharing a store
  demonstrate the documented L1 stale behavior and default zero-L1 Redis
  behavior; test invalidation during a running load without claiming
  stronger consistency.
- Scoped acquisition failure, cleanup ordering, exactly-once owned cleanup,
  rejection of new work during shutdown, drain with an in-flight Effect and
  Promise loader, no write after adapter release, no closure of externally
  owned Redis, and no global state across apps.

Run the smallest affected Vitest selections and workspace typecheck first;
then `pnpm check` because this changes runtime, core decorator binding and
package policy boundaries. Check documentation formatting and links. Verify
published builds resolve public exports without workspace aliases.

Run an actual Redis integration test with unique namespaced keys against a
dedicated test instance, using Effect's pinned `@effect/platform-node`
`NodeRedis` layer and the compatible pinned `redis` test dependency. Verify
shared hits across independent applications, TTL, invalidation with L1
disabled, errors and resource closure. Never flush a shared Redis database.
If Redis is unavailable, report the live integration as unverified, not
passed. Do not claim completion until the live and required workspace gates
pass.
