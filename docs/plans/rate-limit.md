# Event-level rate limiting

## Status and objective

Approved direction, executable plan. Phases 0–3 may run unattended; phases 4
and 5 need explicit user approval before starting.

Add `@effex/rate-limit`: Effex middleware that consumes one token from Effect's
`RateLimiter` before a handler's event runs. Rate limits apply only at handler
level, through `@RateLimit`. A policy fixes its lifecycle when it is created;
a module supplies the policy's quota through DI with `UseRateLimit`.

Separately, phase 1 enforces the middleware replacement direction in
`@effex/events`: global, then module, then handler. A more specific level may
replace a less specific one; the reverse throws at bootstrap.

Non-goals: a new counter, store or algorithm; an after-stage hook or refund;
module-wide application; lazy `middleware` lists in capability factories;
transport status mapping (phase 4); removing `UseHttp.rateLimit` (phase 5).

## API

```ts
import type { HttpEventContext } from "@effex/http";
import { Module } from "@effex/core";
import { Get, HttpRequestLifecycle, Post, UseHttp } from "@effex/http";
import { RateLimit, rateLimitPolicy, UseRateLimit, UseRateLimiter } from "@effex/rate-limit";

// The description names the policy and its bucket namespace; the lifecycle is fixed here.
const OrdersPolicy = rateLimitPolicy<HttpEventContext>("orders", HttpRequestLifecycle);
const LongPollingPolicy = rateLimitPolicy<HttpEventContext>("long-polling", HttpRequestLifecycle);

@Module()
@UseRateLimit(OrdersPolicy, {
  inject: [Settings],
  useFactory: (settings: Settings) => ({
    limit: settings.ordersPerMinute,
    windowMs: 60_000,
    key: (context: HttpEventContext) => context.metadata.eventName,
  }),
})
@UseRateLimit(LongPollingPolicy, { useFactory: () => longPolling })
@UseHttp({ handlers: [CreateOrder, Poll, Export] })
class OrdersModule {}

@Module()
@UseRateLimiter() // the limiter service, with the in-memory store by default
@UseModule(OrdersModule)
class AppModule {}

@Post("/orders")
@RateLimit(OrdersPolicy)
class CreateOrder { handle() { ... } }

@Get("/poll")
@RateLimit(LongPollingPolicy)
class Poll { handle() { ... } }

// Static value, no DI: the lifecycle is part of the value.
@Get("/export")
@RateLimit({ lifecycle: HttpRequestLifecycle, namespace: "export", limit: 5, windowMs: 60_000, key })
class Export { handle() { ... } }
```

- `rateLimitPolicy<C>(description, lifecycle, { stage? })` returns a frozen
  `RateLimitPolicy<C>`:
  - `token`: `createToken<RateLimitQuota<C>>(description)`, the DI token for
    the quota;
  - `id`: `rate-limit:<description>`;
  - `middleware`: the policy's middleware class, defined once here because a
    middleware's stage is fixed when its class is defined.

  It validates `description` (nonblank), `lifecycle` and `stage` immediately.
  Create each policy once, at module scope.

- `UseRateLimit(policy, options)` follows the module-shorthand convention:
  `options` is the quota or `{ inject?, useFactory }` (`LazyOptions`); the
  shorthand `() => quota` is written `{ useFactory: () => quota }`. It is
  `UseLayer({ token: policy.token, inject?, useFactory })` with the result
  validated at bootstrap. The quota carries no lifecycle.
- `UseRateLimiter(store?)` is
  `UseLayer(RateLimiter.layer.pipe(Layer.provide(store ?? RateLimiter.layerStoreMemory)))`.
  Put it on the root module, or wherever core's scoped resolution makes the
  limiter visible to the handlers' modules.
- `@RateLimit(policy)` is
  `UseMiddleware(policy.middleware, undefined, { id: policy.id })`.
  `@RateLimit(value)` defines one middleware class per call, with
  `id: "rate-limit:" + namespace`. Both decorate handler classes only;
  `UseMiddleware` already rejects other targets.
- The policy middleware is handler-attached, so it resolves `policy.token`
  and `RateLimiter.RateLimiter` from the handler's owning module under core's
  scoped resolution rules. `UseRateLimit` must therefore be visible from that
  module, by being on it or through core's existing export or global rules.
  Rate limiting adds no scope option.
- Capability factories (`UseHttp({ inject, useFactory })`) resolve server
  options only. `UseHttp` reads `handlers`, `middleware` and `errorHandlers`
  when the decorator runs
  ([use-http.ts](../../packages/http/src/decorators/use-http.ts)). DI-driven
  quotas go through `UseRateLimit`.
- The limiter logic is written with `yield* RateLimiter.RateLimiter`. The
  hook gets the instance through DI (`methodDependency`) and supplies it with
  `Effect.provideService(RateLimiter.RateLimiter, limiter)`. A bare `yield*`
  without that would fail: `EventBus.dispatch` runs `Effect.runPromise` with
  an empty context
  ([event-bus.ts](../../packages/events/src/services/event-bus.ts)), so module
  layers are not in the fiber. Verified 2026-12-04 with a throwaway events
  test:
  - a bare `yield*` failed with `Service not found: ~effect/persistence/RateLimiter`;
  - DI injection of the `UseLayer`-provided limiter worked;
  - `provideService` plus `yield*` consumed, and the second call over a
    limit of 1 failed with `RateLimiterError`.

A handler has exactly the policies its decorators name. Several policies on
one handler stack: each has its own id and each is charged. Two handlers
naming the same policy share its buckets.

Bootstrap behavior (assert the actual message for each):

| Situation                                                    | Result                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------ |
| `@RateLimit(policy)` with no `UseRateLimit(policy)` in reach | missing provider for the policy token                              |
| No `UseRateLimiter` in reach                                 | missing provider for `RateLimiter`                                 |
| Policy lifecycle differs from the handler's lifecycle        | whatever events reports for a hook on another lifecycle; record it |
| The same policy twice on one handler                         | `Duplicate middleware id`                                          |
| Factory quota invalid                                        | `TypeError` from the `UseLayer` factory                            |

If a missing provider surfaces at first dispatch rather than at bootstrap,
record it in the report; do not change core.

Exports (one value export per implementation file):

| Export                          | File                                 | Meaning                                                                       |
| ------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------- |
| `rateLimitPolicy(...)`          | `src/policy/rate-limit-policy.ts`    | Policy factory described above.                                               |
| `UseRateLimit(policy, options)` | `src/decorators/use-rate-limit.ts`   | Module decorator providing the policy's quota.                                |
| `UseRateLimiter(store?)`        | `src/decorators/use-rate-limiter.ts` | Module decorator providing `RateLimiter.RateLimiter`.                         |
| `RateLimit(source)`             | `src/decorators/rate-limit.ts`       | Handler decorator for a policy or a static value.                             |
| Types                           | `src/types/rate-limit.ts`            | `RateLimitQuota<C>`, `RateLimitOptions<C>`, `RateLimitPolicy<C>` (see below). |

- `RateLimitQuota<C> = { limit; windowMs; key(context: C): string }`.
- `RateLimitOptions<C> = RateLimitQuota<C> & { namespace; lifecycle; stage? }`,
  the static value.
- `RateLimitPolicy<C> = { token; id; middleware }`, readonly.

The lifecycle constant per capability:

| Capability                    | Lifecycle                                 | Default stage (`before[0]`) |
| ----------------------------- | ----------------------------------------- | --------------------------- |
| HTTP                          | `HttpRequestLifecycle` from `@effex/http` | `request`                   |
| RPC (gRPC, tRPC)              | `RpcLifecycle` from `@effex/rpc`          | `guard`                     |
| Messaging (broker and socket) | `MessageLifecycle` from `@effex/events`   | `validate`                  |
| Tasks                         | `TaskLifecycle` from `@effex/tasks`       | `validate`                  |

The hook runs at `stage ?? lifecycle.before[0]` with `EventPriority.FIRST`, so
with the default stage it is the event's first hook. `stage` may name a later
before stage, for example HTTP `validate`, when the key needs data from
`guard`.

## Read first

1. Root [AGENTS.md](../../AGENTS.md), [packages/AGENTS.md](../../packages/AGENTS.md),
   [events AGENTS](../../packages/events/AGENTS.md), [core AGENTS](../../packages/core/AGENTS.md).
2. `node_modules/effect/AGENTS.md`, and `RateLimiter` in
   `node_modules/effect/src/persistence/RateLimiter.ts`.
3. The pattern sources: [retry decorator](../../packages/retry/src/decorators/retry.ts)
   (`methodDependency`), [UseMiddleware](../../packages/events/src/decorators/use-middleware.ts),
   [OnStage](../../packages/events/src/decorators/on-stage.ts),
   [EventPriority](../../packages/events/src/events/event-priority.ts),
   [middleware parameters test](../../packages/events/test/middleware-parameters.test.ts),
   [replacement test](../../packages/events/test/middleware-replacements.test.ts).
4. The legacy limiter: [rate-limit.ts](../../packages/http/src/middleware/rate-limit.ts)
   and its use in [serve-http.ts](../../packages/http/src/features/serve-http.ts).

## Phase 0: preflight (stop if any check fails)

1. Work in an isolated git worktree from a clean base.
2. `packages/tasks` must be committed in the base. If it is not, skip every
   task step and report it as skipped; do not copy uncommitted work.
3. Confirm each capability registers its handler classes through
   `EventModule` with its lifecycle, so handler-attached `UseMiddleware`
   applies. Check `UseHttp`
   ([use-http.ts](../../packages/http/src/decorators/use-http.ts)), RPC
   ([types](../../packages/rpc/src/types/rpc.ts)), messaging
   ([adapter definition](../../packages/messaging/src/types/adapter-definition.ts))
   and tasks ([types](../../packages/tasks/src/types/tasks.ts)).
4. Service binding was verified on 2026-12-04 (see API). The Phase 3
   policy tests re-prove it, including an async `useFactory`. If either fails, stop and report;
   do not work around it in events or core.

## Phase 1: events replacement direction

Scope levels, from least to most specific: global (0), module-local (1),
handler-attached (2). In
[middleware-replacements.ts](../../packages/events/src/events/middleware-replacements.ts),
`resolve` matches each declaration source (global, local, attached) against
every group's slots. Change it so a declaration from source level `s` that
matches a slot in group `g` with `s < g` throws:

```text
Middleware replacement "<id>" from <global|module> scope cannot replace <module|handler> middleware on <Handler>
```

- Same-level and more-specific replacements keep working: handler replaces
  module or global, module replaces global, global replaces global.
- Throw before recording the replacement, so the existing "has no target" and
  "Conflicting middleware replacements" checks are unchanged.
- Keep the function within the Sonar complexity limit; pass the source level
  into the `replace` callback rather than nesting more loops.

Tests in
[middleware-replacements.test.ts](../../packages/events/test/middleware-replacements.test.ts):

- Rewrite the case that replaces handler slots from a module-local
  declaration (around line 160, "custom"/"original"): it must now fail
  bootstrap with the message above.
- Add: a global declaration matching a module-local slot throws; a global
  declaration matching a handler slot throws.
- Keep or add: handler replaces a module slot, handler replaces a global slot,
  module replaces a global slot.

Then run `pnpm vitest run packages` to find other uses of the reverse
direction. The known uses are compatible: the HTTP CSRF and CLI payload
replacements are handler-attached. If another test or app fails because it
relies on the reverse direction, stop and report it; do not rewrite it.

Docs: describe the rule where replacement is documented (search
`replace: true` and "replace" in `packages/*/README.md`, `docs/`), including
the CSRF paragraph in [the HTTP README](../../packages/http/README.md).

## Phase 2: package

Copy [@effex/retry](../../packages/retry) for the scaffolding:

- `packages/rate-limit/package.json`:
  - `name: "@effex/rate-limit"`.
  - `peerDependencies`: `@effex/core`, `@effex/events`, `effect` (`^4.2.0`).
  - `devDependencies`: `@effex/app`, `@effex/core`, `@effex/events`,
    `@effex/http`, `@effex/rpc`, `@effex/rpc-trpc`, `@effex/messaging`,
    `@effex/tasks` (all `workspace:*`; omit tasks per Phase 0 if needed),
    and `effect: "4.2.0"`.
  - No capability package may depend on rate-limit.
- `packages/rate-limit/tsconfig.build.json` and the `build:types` script.
- Root registrations: the `tsconfig.json` paths entry (next to
  `@effex/retry`), the `tsdown.config.ts` build entry, the `vitest.config.ts`
  alias, then `pnpm install`.
- Docs: a `docs/PACKAGES.md` section, the capability row in
  `docs/ARCHITECTURE.md`, and `packages/rate-limit/README.md`.

Source:

- `src/types/rate-limit.ts`: the types listed above.
- `src/lib/validate-quota.ts`: throws `TypeError` unless `limit` is a
  positive safe integer, `windowMs` is finite and `>= 1`, and `key` is a
  function.
- `src/lib/validate-options.ts`: `validateQuota`, plus a nonblank
  `namespace`, a lifecycle with `before`/`after` arrays, and a `stage`
  accepted by `resolve-stage`.
- `src/lib/resolve-stage.ts`: `stage ?? lifecycle.before[0]`; throws
  `TypeError` on an empty `before` list or a non-before stage.
- `src/lib/bucket-key.ts`: collision-safe composition, `JSON.stringify([namespace, key])`.
- `src/lib/consume.ts`: `(namespace, quota, context) => Effect<void, RateLimiterError | TypeError, RateLimiter.RateLimiter>`,
  reading the limiter with `yield* RateLimiter.RateLimiter`.
  1. Compute `quota.key(context)` inside `Effect.try`. An exception or a
     non-string or empty result fails with `TypeError`.
  2. `limiter.consume({ key: bucketKey, limit, window: Duration.millis(windowMs), onExceeded: "fail" })`.
  3. Map success to `void`. Let `RateLimiterError` propagate unchanged.
- `src/middleware/limit-middleware.ts`: `limitMiddleware(name, lifecycle, stage, read)`
  defines one `@Middleware()` class named `name` (through
  `Object.defineProperty`) with one method,
  `@OnStage(lifecycle, stage, { priority: EventPriority.FIRST }) limit(context)`,
  and calls `methodDependency(prototype.limit, RateLimiter.RateLimiter)`
  after the class definition. `limit` returns
  `consume(...).pipe(Effect.provideService(RateLimiter.RateLimiter, limiter(this)))`. Shared by the two callers below.
- `src/policy/rate-limit-policy.ts`: validates, creates the token, then the
  class `RateLimit(<description>)` whose method also has
  `methodDependency(prototype.limit, token)` and consumes with namespace
  `description` and the injected quota, which the `UseLayer` factory already
  validated. Returns `Object.freeze({ token, id, middleware })`.
- `src/decorators/use-rate-limit.ts`:
  `UseLayer({ token: policy.token, inject?, useFactory: async (...deps) => validateQuota(await useFactory(...deps)) })`.
  A static quota becomes `useFactory: () => quota`, validated when the
  decorator runs. Throws `TypeError` for a non-policy first argument.
- `src/decorators/use-rate-limiter.ts`: as described in the API section.
- `src/decorators/rate-limit.ts`:
  - For a policy (an object with `token`, `id` and `middleware`),
    `UseMiddleware(policy.middleware, undefined, { id: policy.id })`.
  - For a value, validate it and
    `UseMiddleware(limitMiddleware("RateLimit(<namespace>)", ...), undefined, { id: "rate-limit:" + namespace })`.
  - Anything else throws `TypeError`.
- `src/index.ts`: re-export barrel.
- No `runPromise`, no caching of contexts or results.

Lint rules: one value export per implementation file, public imports only
(`@effex/core`, `@effex/core/extension`, `@effex/events`, `effect`,
`effect/persistence`).

Adoption tracker: run the `effect-api-table` skill's new-package steps
(re-evaluate `unhelpful` rows, refresh). Propose decisions; do not set
`approved`, `planned` or `rejected`.

## Phase 3: tests (all in `packages/rate-limit/test`)

Provide the limiter with `UseRateLimiter()` on the test root. Use `TestClock` for windows, not sleeps.

Generic (`events.test.ts`, events only):

- Limit 3, ten concurrent dispatches on one bucket: 3 pass, 7 fail with
  `RateLimiterError` whose reason is `RateLimitExceeded`; the handler runs 3 times.
- Different keys and namespaces are isolated. The same namespace and key
  across two handlers shares a bucket.
- Advancing the clock by `windowMs` admits again.
- Ordering: a global middleware without priority on the same stage records
  after the limiter. A rejected event runs no later stage.
- `stage: "validate"` on a lifecycle with an earlier stage runs after that
  stage's hooks.
- Policies:
  - `UseRateLimit(policy, { inject, useFactory })` supplies the quota from
    DI, once with a sync and once with an async `useFactory`;
    `@RateLimit(policy)` handlers are limited, while handlers without it in
    the same module are not.
  - Two handlers using one policy share its bucket. Two policies on one
    handler are both charged.
  - A policy provided on a parent module reaches a handler only as core's
    scoped resolution allows; assert one visible and one not-visible case.
  - Every row of the bootstrap-behavior table in this plan has a test
    asserting its message.
  - `UseRateLimiter(store)` uses the given store layer.
- Failures:
  - A key exception or empty key fails the event; the handler does not run.
  - An invalid static value throws from `@RateLimit`; an invalid static
    quota throws from `UseRateLimit`, both when the decorator runs.
  - A blank description, an empty-before lifecycle or a non-before `stage`
    throws from `rateLimitPolicy` and from a static `@RateLimit`.
  - A store failure (a custom store layer that fails) yields reason
    `RateLimitStoreError`, not exhaustion.
  - Interrupting a pending dispatch whose store effect never completes
    interrupts cleanly.

Transport integration tests assert current behavior and change no transport
code:

- `http.test.ts`:
  - A routed `@RateLimit` handler is charged once per request. Routed
    handlers dispatch directly
    ([register-handlers.ts](../../packages/http/src/routing/register-handlers.ts)),
    not inside the request envelope.
  - Router misses, static files and manual routes run the request-envelope
    event
    ([dispatch-request.ts](../../packages/http/src/events/dispatch-request.ts)),
    whose handler `UseHttp` creates internally. They are never charged;
    assert it.
  - Exhaustion with no error handler yields 500. With an app-registered
    `@OnError(RateLimiter.RateLimiterError)` handler returning an
    `HttpServerResponse` with 429 and `Retry-After`, the client receives 429.
    Assert and document that CORS headers are missing on that response
    (handled errors bypass CORS in `requestWrapper`).
- `trpc.test.ts`: follow the `rpc-trpc/test/live.test.ts` harness. An
  exhausted procedure returns tRPC `INTERNAL_SERVER_ERROR` (resolvers reject
  with a non-`TRPCError`). Its payload decode runs before the limiter, so an
  invalid payload is not charged.
- gRPC: [unary-call.ts](../../packages/rpc-grpc/src/services/unary-call.ts)
  maps every non-payload failure to `status.INTERNAL`. Add a test only if a
  gRPC client harness already exists; otherwise note it as untested.
- `messaging.test.ts`: exhaustion reports the error through the failure path
  and the delivery fails. With an in-memory adapter, assert no success
  acknowledgement.
- `tasks.test.ts`: an exhausted in-process task fails through the task error
  path without invoking the handler. Test only the in-process adapter; record
  BullMQ and Agenda settlement as unverified.

## Phase 4 (approval required): transport status mapping

Not started without user approval. Candidate changes:

- gRPC `unary-call.ts`: map `RateLimiterError` exhaustion to
  `RESOURCE_EXHAUSTED`.
- tRPC `trpc-call.ts` / `trpc-adapter.ts`: convert it to `TRPCError({ code: "TOO_MANY_REQUESTS" })`.
- HTTP: 429 with CORS on handled errors.

Each requires deciding whether a capability may recognize `RateLimiterError`.
It lives in `effect/persistence`, so no rate-limit dependency is needed.

## Phase 5 (approval required): retire `UseHttp.rateLimit`

Keep `rateLimit`, `HttpRateLimitOptions`, `validateRateLimit` and their
tests untouched until approved. The legacy limiter runs before routing and
also covers CORS preflight; the event policy does not. Migration must accept
that coverage change explicitly, then remove the counter enforcement and
update the HTTP README with a migration note.

## Stop condition and report

Unattended work stops after phase 3 when:

- `pnpm vitest run packages/rate-limit packages/events` passes.
- `pnpm typecheck` and `pnpm lint` pass.
- `pnpm check` passes.
- No file outside `packages/rate-limit`, the phase 1 events files and docs,
  the root registrations, the docs listed in phase 2 and the adoption
  tracker changed.

Report:

- Changed files.
- Nonblank, noncomment source line counts.
- Skipped items (tasks, gRPC, BullMQ and Agenda).
- Observed transport outcomes, as input for phase 4.
