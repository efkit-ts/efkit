# HTTP performance analysis

> For agents and contributors choosing the next performance change. Kind: reference.

This document reads baseline and current results in [baseline.md](./baseline.md), summarizes CPU
profile evidence, records the optimization pass, and names remaining gaps and next hypotheses. All
throughput and CPU numbers are synthetic loopback measurements from one machine.

## Current position

- **Node.js, Bare:** Efkit/uWS leads the median (70,064 vs 66,627 ops/s) with lower server CPU per operation (25.90 vs 29.54 µs), but the throughput ranges overlap because one Efkit round dropped to 61,906 ops/s. Treat the Bare difference as unresolved.
- **Node.js, Middleware:** Efkit/uWS now leads by 16.1% (60,322 vs 51,964 ops/s) and uses 11.0% less server CPU per operation (33.91 vs 38.11 µs). The ranges do not overlap. This reverses the baseline -14.0% gap.
- **Bun, Bare:** Hono still leads by 12.0% (132,914 vs 116,931 ops/s) and uses 10.80 vs 14.03 µs server CPU per operation. Efkit improved 14.5% in throughput and 13.1% in server CPU over the baseline, narrowing the gap from -23.0%.
- **Bun, Middleware:** Hono leads by 6.2% (72,131 vs 67,634 ops/s) and uses 23.06 vs 26.83 µs server CPU per operation. Efkit improved 38.4% in throughput and 28.4% in server CPU, narrowing the gap from -31.2%.
- **Route scaling:** Efkit Bare throughput stays flat across 1/32/512 routes on Node.js (69.9k–72.2k ops/s) and Bun (111.5k–115.7k ops/s). Route selection is not the primary gap at these counts.

The cost added by the Middleware workload isolates the per-request lifecycle and body path from the bare server path:

| Runtime |  Efkit Bare → Middleware CPU | Compared Bare → Middleware CPU | Extra Efkit middleware cost |
| ------- | ---------------------------: | -----------------------------: | --------------------------: |
| Node.js |  25.90 → 33.91 µs/op (+8.01) |    29.54 → 38.11 µs/op (+8.57) |                 -0.56 µs/op |
| Bun     | 14.03 → 26.83 µs/op (+12.80) |   10.80 → 23.06 µs/op (+12.26) |                 +0.54 µs/op |

Both Middleware cells parse the same JSON body, so the shared parser cost is included on both sides. On Node.js Efkit now adds less per-request lifecycle cost than Nest/Fastify; on Bun the incremental Middleware cost is nearly at parity with Hono (+0.54 µs/op). The remaining Bun gap is therefore mostly in the shared bare request path rather than the 48 hooks.

## Profile evidence

Diagnostic CPU profiles were taken with `apps/benchmark/bench/profile.ts` (the worker under the runtime's CPU profiler, 2.5–3 s load, 8 lanes). Profiled throughput is lower than unprofiled results because profiling adds overhead; use profiles for attribution only, not as results.

- **Efkit/Bun Bare (after optimization):** Effect runtime and HTTP files account for roughly 48% of self samples (`effect.js` run loop ~11.8%, Effect HTTP/query/router modules the rest). Built-in/native work is about 28%, led by `Response` (~7.3%), `Headers` (~5.7%), `addEventListener`, `Map`, and `stringify`. `@effect/platform-bun` `BunHttpServer` is about 6.4%. Efkit code is about 15% combined: event bus ~7.9% (`bindEvent` ~3.7%, route dispatch ~1.9%), core ~5.4%, HTTP ~1.6%. Query parsing is ~3.2% and `randomUUID` ~1.3%.
- **Efkit/Bun Middleware (after optimization):** Built-in/native frames are about 44% (22.4% anonymous native continuations/stream work, plus `Headers`, `Response`, `getReader`, `releaseLock`, `addEventListener`) and Effect runtime/HTTP files about 43% (`runLoop` ~3.5%, `HttpServerRequest` body reading ~2.7%, `makeFiberContextCache`, `tryPromise`, Effect evaluation). Efkit core is ~4.8% (`next` hook loop ~2.2%), event bus ~1.6%, HTTP ~2.1%, and `BunHttpServer` ~3.6%. The hook loop is no longer the dominant Efkit-side cost; the remaining Middleware gap sits in the shared Effect HTTP body/request/response path and Bun Web API conversion.
- **Before the optimization pass:** Efkit/Bun Bare profiles put Effect runtime and HTTP around 55–58% and Bun HTTP conversion around 25%; Efkit/Bun Middleware had Efkit core around 9% and event bus ~1.6–2.1%. The optimization pass moved Efkit core down to ~4.8% and the bare event-bus share down to ~7.9%, while Effect runtime and native Bun HTTP conversion became the larger remaining shares.

## Optimization record

All changes are runtime-neutral library code: shared core, event bus and HTTP packages contain no Bun, Node.js or uWebSockets.js branches. The benchmark adapter still selects the server layer per runtime.

### 1. Compile lifecycles and routes at bootstrap

- **Original:** Lifecycle stage plans resolved and compiled observed variants lazily; event-bus routes compiled on first dispatch (`execute ??= ...`); child dispatch compiled a separate lifecycle on first use.
- **Bottleneck:** Runtime resolution and lazy branches in the dispatch hot path, plus duplicate compilation for child routes.
- **Change:** `compileLifecycle` resolves hook getters once and compiles both populated (fast) and observed (full tracing/logging) stage plans at construction. `EventBus` compiles every declared route in its constructor and reuses that compiled route for child dispatch. Hook definitions are read once and never per dispatch.
- **Effect semantics:** Same stage order, hook contexts, tracing/logging behavior when observed, and failure annotations. Hook getters are still read once at bootstrap, not during requests.
- **Result:** Removes lazy checks and duplicate compilation from request dispatch; part of the combined pass measured below.

### 2. Flatten the fast lifecycle runner and fast-path synchronous hooks

- **Original:** Every stage and hook built Effect combinators (`withFiber`, `flatMap`, `map`, `updateContext`, `catchCause`) even when hooks were synchronous no-ops or returned a plain value. A 48-hook request entered nested stage/hook loops and allocated stage context overlays for stages that returned no Effect.
- **Bottleneck:** Effect runtime nodes, fiber entries and context updates dominated Middleware; synchronous handlers still allocated scope/context wrappers.
- **Change:** The populated (unobserved) path compiles stages into one flattened entry list executed by one runner inside the lifecycle fiber. Hooks are invoked directly in a loop: `undefined` and plain values are handled without Effect allocation; only Effect, generator, Promise/thenable, or thrown results are wrapped with the stage's precompiled fast `prepareStage` (stage `CurrentLifecycle` + log annotations and cause annotation) and continued via `Effect.flatMap`. If every stage completes synchronously with no failure, the lifecycle returns `Effect.succeed(context.result)` without allocating a scope or context wrappers; when any Effect hook exists, the lifecycle still creates the scope, provides `Scope.Scope` + `CurrentLifecycleContext`, maps the captured result, and closes the scope on exit with `onExitPrimitive`. The observed path keeps the precompiled full stage wrappers for tracing and debug logging. Cancellation/yield checks (`preventYield`, `maxOpsBeforeYield`, scheduler `shouldYield`, `Effect.yieldNow`) remain per hook.
- **Effect semantics:** Scoped cleanup/finalizers, `CurrentLifecycleContext`, stage `CurrentLifecycle`/log annotations for Effect hooks, thrown-error annotation, mixed sync/Effect/Promise/generator hooks, thenable accessor read-once behavior and cancellation between synchronous hooks are preserved. A sync-only lifecycle has no Effect code that could register a finalizer, so skipping the scope allocation is equivalent.
- **Result (combined pass, 3-round medians):**

| Runtime | Profile    | Efkit throughput vs. baseline | Efkit server CPU vs. baseline | Efkit vs. compared stack |
| ------- | ---------- | ----------------------------: | ----------------------------: | -----------------------: |
| Node.js | Bare       |                         +2.2% |                         -5.2% |                    +5.2% |
| Node.js | Middleware |                        +37.7% |                        -22.9% |                   +16.1% |
| Bun     | Bare       |                        +14.5% |                        -13.1% |                   -12.0% |
| Bun     | Middleware |                        +38.4% |                        -28.4% |                    -6.2% |

- **Trade-offs:** Both fast and observed stage plans are compiled at bootstrap (small startup/memory cost for simpler request dispatch). The fast and observed runners share the same resolved plan and hook normalization; the observed path keeps the full tracing wrappers.

### 3. Reduce context, tracing and dispatch wrappers

- **Original:** Event dispatch always wrapped tracing; `prepareTrace` could add a context overlay even when unobserved and empty; HTTP route dispatch used `Effect.scope` flatMap; payload planning always ran schema decode even for `Schema.Unknown`; event-bus dispatch used an outer `Effect.suspend` and lazy route execution.
- **Bottleneck:** Extra Effect combinators/context overlays per request in the shared HTTP and event path.
- **Change:** `prepareTrace` returns the effect unchanged when unobserved and it provides no services; event dispatch only wraps tracing when debug logging or a non-native tracer observes it; lifecycle combines scope and lifecycle context into one `Effect.updateContext`; HTTP route dispatch obtains the request scope with `Effect.withFiber` + `Context.getUnsafe` and attaches the payload plan directly; payload preparation skips `Schema.decodeUnknownEffect` when the body model is `Schema.Unknown`; event-bus route dispatch no longer has an outer `Effect.suspend` and reads `globalThis.crypto` directly with the existing secure-random fallback; `prepareStage` precompiles fast/full variants.
- **Effect semantics:** Tracing/logging still activate whenever a custom tracer or debug log level is present; scope/finalizer behavior and request-scope services are unchanged; `Schema.Unknown` preserves body identity and all other schema decode/error behavior; event context `event` remains a non-writable own property and invocation IDs remain unique with the browser fallback.
- **Result:** Included in the combined pass table above. Targeted unit tests cover eager compilation, mixed hook kinds, thenable accessors, cancellation/yield, tracing and `Schema.Unknown` identity.

## Startup optimization

The startup pass reduces cold worker startup without trading steady-state request performance. Before/after diagnostic probes (5 fresh workers per cell) and the latest report medians:

| Runtime | Profile    | Before probe ms | Latest report ms |   Compared latest ms |
| ------- | ---------- | --------------: | ---------------: | -------------------: |
| Node.js | Bare       |           216.0 |            165.1 | 249.1 (Nest/Fastify) |
| Node.js | Middleware |           244.6 |            176.9 | 253.2 (Nest/Fastify) |
| Bun     | Bare       |           123.1 |             92.2 |          25.7 (Hono) |
| Bun     | Middleware |           118.7 |             95.7 |          26.2 (Hono) |

Changes kept for startup:

- **Effect subpath imports.** Runtime packages and the benchmark fixtures import `effect/Effect`, `effect/Schema`, `effect/http/HttpServerResponse`, etc. instead of the root `effect` and `effect/http` barrels. The root Effect barrel eagerly loads the full API surface, and the HTTP barrel loads client, server, router, multipart, template and static modules even when only a subset is used.
- **Schema compiler loading is lazy.** `@efkit/schema` enables the lazy JIT compiler for its main `decode`/`Model` entry, while transport subpaths (`@efkit/schema/http`, `/ws`, `/messaging`) keep the compiler out of module load and enable it only when a non-`Unknown` schema is actually decoded; `@efkit/schema/jit` remains available as an explicit eager side-effect import. AOT modules still install first and take precedence. The HTTP benchmark payload is `Schema.Unknown`, so its startup does not load the schema compiler and its steady-state decoding path is unchanged.
- **Optional HTTP feature dependencies load on first use.** `file-type` (uploads), `effect/jose` and `effect/crypto` (JWT bearer), `effect/encoding` (SSE, CSRF, record import/export), `effect/persistence` (rate limiting), and `effect/http/HttpStaticServer` (static files) are imported inside the feature that uses them instead of at package load. Loaded modules and crypto layers are cached, so requests after the first use do not pay an import or promise boundary. The same Effect subpath conversion was applied to the WebSocket, REST, upload, health, rate-limit and messaging runtime packages.
- **Bootstrap work skipped when unused.** Payload preparation loads the schema compiler only when a payload has a non-`Unknown` schema; `HttpModule` starts without loading static-server or rate-limiter modules unless those features are configured. The lifecycle and event-bus eager compilation from the earlier pass remains in place.

Trade-off: the first request that exercises an optional feature pays that feature's module import once; warm request throughput and steady-state latency are unchanged (the latest HTTP run shows Efkit throughput slightly higher than the prior pass). Startup remains higher than Hono on Bun because the Effect runtime and Effect HTTP module graph load before the first request; that is the main remaining startup gap.

## Remaining hypotheses

1. **Bun bare request/response conversion (highest remaining Bun gap).** About 3.4 µs of server CPU per operation separates Efkit from Hono in Bare (14.55 vs 11.16 µs). Profiles attribute about half to Effect runtime/HTTP and about a third to built-in `Headers`/`Response`/native work, with `BunHttpServer` itself at ~6.4%. Inspect the Effect HTTP server boundary and response/header conversion without adding Bun-specific shortcuts to shared library code.
2. **Bun Middleware body/request path.** The incremental Middleware cost is now close to Hono (+0.53 µs/op), while the overall gap is about 3.9 µs of server CPU. Profiles point at Effect HTTP request body reading (`HttpServerRequest` stream reader, `getReader`/`releaseLock`, Promise bridges) plus native/Bun stream and response conversion. Preserve body-size limits, content-type checks, JSON parse errors (400) and oversized-body errors (413).
3. **Event context binding.** `bindEvent` is ~3.7% of the Bun Bare profile because it defines non-writable `event` and `module` properties on each fresh context. Any change must preserve the non-writable `event` descriptor and isolated context semantics; a safe lower-allocation binding strategy would help Bare on both runtimes.
4. **Do not start with route selection.** The 1/32/512 event batches are flat within noise for Efkit on both runtimes; router/trie work is lower priority than the shared request path.
5. **Node.js guardrails.** Node.js now leads both profiles in the median (Bare is unresolved within range overlap). Keep the shared runtime, lifecycle and event-bus changes runtime-neutral and rerun all three platform targets before keeping them.

## Guardrails for the next change

- Keep the [feature parity table](./baseline.md#feature-parity) true: equivalent routing, query, JSON body limits and statuses, request scope/context, hook order, and audits on all four candidates.
- Keep the workload factors: Bare, Middleware, and the 1/32/512 `map`/`pattern` event-count batches. DI lookups remain outside the benchmark.
- Keep BunRuntime, NodeRuntime and uWebSockets.js replaceable: shared code must not import or branch on a specific runtime/server implementation; only the composition/benchmark adapter selects the platform layer.
- Before keeping a shared runtime, middleware, or lifecycle change, run `pnpm benchmark:verify`, affected unit tests, and the platform test targets required by [AGENTS.md](../../AGENTS.md#performance-and-maintainability). Compare identical workloads with warmups and repeated, interleaved samples; use more rounds than the default three for claims.
- Measure Node.js and Bun separately, and report server CPU per operation alongside throughput so client/loopback effects are not mistaken for server improvements.
