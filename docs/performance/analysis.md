# HTTP performance analysis

> For agents and contributors choosing the next performance change. Kind: reference.

This document reads baseline and current results in [baseline.md](./baseline.md), summarizes CPU
profile evidence, records the optimization pass, and names remaining gaps and next hypotheses. All
throughput and CPU numbers are synthetic loopback measurements from one machine.

## Current position

- **Node.js, Bare:** a tie. Nest/Fastify's median is 0.5% higher (66,566 vs 66,249 ops/s), but Efkit/uWS uses 8.2% less server CPU per operation (27.12 vs 29.54 µs), and one Efkit round dropped to 56,196 ops/s, so the ranges overlap. Treat the Bare difference as unresolved.
- **Node.js, Middleware:** Efkit/uWS leads by 18.6% (61,005 vs 51,454 ops/s) and uses 13.8% less server CPU per operation (33.23 vs 38.57 µs). The ranges do not overlap.
- **Bun, Bare:** Hono leads by 7.6% (127,899 vs 118,169 ops/s) and uses 11.03 vs 13.47 µs server CPU per operation. Efkit improved 15.8% in throughput and 16.6% in server CPU over the baseline, narrowing the gap from -23.0% to -7.6%.
- **Bun, Middleware:** Efkit leads by 5.5% (73,460 vs 69,655 ops/s) at nearly equal server CPU per operation (23.81 vs 23.70 µs), improving 50.4% in throughput and 36.4% in server CPU over the baseline.
- **Route scaling:** Efkit Bare throughput stays flat across 1/32/512 routes on Node.js (68.2k–71.4k ops/s) and Bun (113.9k–118.4k ops/s). Route selection is not the primary gap at these counts.

The cost added by the Middleware workload isolates the per-request lifecycle and body path from the bare server path:

| Runtime |  Efkit Bare → Middleware CPU | Compared Bare → Middleware CPU | Extra Efkit middleware cost |
| ------- | ---------------------------: | -----------------------------: | --------------------------: |
| Node.js |  27.12 → 33.23 µs/op (+6.11) |    29.54 → 38.57 µs/op (+9.03) |                 -2.92 µs/op |
| Bun     | 13.47 → 23.81 µs/op (+10.34) |   11.03 → 23.70 µs/op (+12.67) |                 -2.33 µs/op |

Both Middleware cells parse the same JSON body, so the shared parser cost is included on both sides. Efkit now adds less incremental lifecycle and body cost than the compared stack on both runtimes (-2.92 µs/op on Node.js, -2.33 µs/op on Bun). The remaining Bun gap is therefore in the shared bare request path rather than the 48 hooks or body parsing.

## Profile evidence

Diagnostic CPU profiles were taken with `apps/benchmark/bench/profile.ts` (the worker under the runtime's CPU profiler, 2.5–3 s load, 8 lanes). Profiled throughput is lower than unprofiled results because profiling adds overhead; use profiles for attribution only, not as results.

- **Efkit/Bun Bare (latest profile):** Bun Web API and response conversion dominate (`Headers` ~14.2%, `Response` ~8.6%, `addEventListener` ~6.8%, `stringify` ~5.1%, `@effect/platform-bun` response construction ~1.9%, `BunHttpServer` handler ~6.3%). Effect runtime and HTTP files are roughly a third (`effect.js` run loop ~6.6%, Effect HTTP/query/router/context and fiber continuations the rest). Efkit code is about 12%: the compiled hook loop (`next` ~2.6%), event-bus `bindEvent` ~2.4%, route dispatch ~2.0%, unread-body check ~1.5%, lifecycle ~0.9%, context projection ~0.8%. Query parsing is ~2.5% and `randomUUID` ~2.2%.
- **Efkit/Bun Middleware (latest profile):** Built-in/native frames are about 48% (28.1% anonymous native async/stream continuations, `getReader`/`next`/`onRSDefaultControllerStartFulfilled`/`releaseLock` ~9.4%, `Response`/`Headers`/`addEventListener` ~6.3%). Effect runtime and HTTP files are about a third (`runLoop` ~3.7%, Effect evaluation/continuations, `HttpServerRequest` headers ~1.8%). Efkit code is ~12%: the 48-hook loop (`next` ~4.6%), Web Request body reader `readLimited` ~1.9%, unread-body check ~1.8%, event bus ~1.5%, lifecycle ~0.8%. The hook loop and body path are cheaper than Hono's 48 async middleware chain and body handling, which is why Efkit now leads Middleware.
- **Before the optimization passes:** Efkit/Bun Bare profiles put Effect runtime and HTTP around 55–58% and Bun HTTP conversion around 25%; Efkit/Bun Middleware had Efkit core around 9% and event bus ~1.6–2.1%. The request-path pass moved the Middleware workload ahead of Hono and reduced the Bare gap, while Effect runtime and native Bun HTTP conversion remain the largest shares in both profiles.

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
- **Change:** The populated (unobserved) path compiles stages into one flattened entry list executed by one runner inside the lifecycle fiber. Hooks are invoked directly in a loop: `undefined` and plain values are handled without Effect allocation; only Effect, generator, Promise/thenable, or thrown results are wrapped with the stage's precompiled fast `prepareStage` (stage `CurrentLifecycle` + log annotations and cause annotation) and continued via `Effect.flatMap`. If every stage completes synchronously with no failure, the lifecycle returns an `Exit` success without allocating a scope or context wrappers; when any Effect hook exists, the lifecycle still creates the scope, sets `Scope.Scope` + `CurrentLifecycleContext` on the fiber, maps the captured result, and restores the context and closes the scope on exit with `onExitPrimitive`. The compiled execution runs inside the event-dispatch fiber when the owner needs no context projection and no operation scope is enabled; otherwise it falls back to the regular Effect execution. The observed path keeps the precompiled full stage wrappers for tracing and debug logging. Cancellation/yield checks (`preventYield`, `maxOpsBeforeYield`, scheduler `shouldYield`, `Effect.yieldNow`) remain per hook.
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
- **Change:** `prepareTrace` returns the effect unchanged when unobserved and it provides no services; event dispatch only wraps tracing when debug logging or a non-native tracer observes it; lifecycle sets scope and lifecycle context on the existing fiber and restores them with the scope close in one `Effect.onExitPrimitive`; HTTP route registration passes an Effect handler so request lookup, scope access and dispatch run in one `Effect.withFiber`; payload preparation skips `Schema.decodeUnknownEffect` when the body model is `Schema.Unknown`; event-bus route dispatch no longer has an outer `Effect.suspend` and reads `globalThis.crypto` directly with the existing secure-random fallback; `prepareStage` precompiles fast/full variants.
- **Effect semantics:** Tracing/logging still activate whenever a custom tracer or debug log level is present; scope/finalizer behavior and `FetchHandler` request-scope access are unchanged; `Schema.Unknown` preserves body identity and all other schema decode/error behavior; event context `event` remains a non-writable own property and invocation IDs remain unique with the browser fallback.
- **Result:** Included in the combined pass table above. Targeted unit tests cover eager compilation, mixed hook kinds, thenable accessors, cancellation/yield, tracing and `Schema.Unknown` identity.

### 4. Trim the HTTP and event request path around Effect

- **Original:** The HTTP server captured an overlay context that copied its service map on the first request-scoped context addition. Every route installed a pre-response handler even for bodyless requests, stored the transport request scope in a Context service overlay, and dispatched through an extra `HttpRouter` service lookup plus `withFiber`. Payload JSON parsing used the platform request's cached `arrayBuffer` effect, which created an extra cached fiber and wrapped a second `ServerRequest`. Event dispatch allocated a pending object and Set entry for every dispatch, and the lifecycle added its own fiber wrapper.
- **Bottleneck:** Unnecessary Effect runtime nodes, context map copies and overlays, platform body-reader caching, and per-dispatch drain bookkeeping in the shared request path.
- **Change:** `serveHttp` flattens the captured server context once before serving so request-scoped additions stay as overlays. Unread-body connection closing registers a pre-response handler only when the request carries a body, from existing request entry fibers instead of an extra wrapper (feature wrappers still install it when CORS or rate limiting can short-circuit). The transport request scope is stored on the request under a private symbol and read by `FetchHandler`, removing the per-request Context service overlay. `prepareRoute` registers an Effect handler that reads the request and scope in one `Effect.withFiber`. Payload JSON parsing reads Web Request bodies directly with the existing `MaxBodySize` streaming limit and error mapping, caches the shared byte promise, and populates the platform request's `arrayBufferEffect` slot so later `arrayBuffer`/`text`/`json` reads reuse the bytes; non-Web Request sources and already-initialized requests fall back to `request.json`. Event drain tracking uses an active counter plus sequence-numbered drain waiters instead of a pending object and Set per dispatch. Lifecycle compilation exposes its fiber-based runner internally; event dispatch invokes it directly when safe and otherwise keeps the standard path.
- **Effect semantics:** Request context, scope cleanup, payload body-size and parse error responses (400/413), request body reuse, connection close for unread bodies, tracing/logging observation, operation-scope context for request providers, owner context projection, and drain wait/failure aggregation order are preserved. Shared packages remain runtime-neutral and branch only on the request source being a Web `Request`.
- **Result (final three-round medians):**

| Runtime | Profile    | Efkit throughput vs. baseline | Efkit server CPU vs. baseline | Efkit vs. compared stack |
| ------- | ---------- | ----------------------------: | ----------------------------: | -----------------------: |
| Node.js | Bare       |                         +0.3% |                         -2.3% |                    +4.5% |
| Node.js | Middleware |                        +35.7% |                        -22.3% |                   +16.0% |
| Bun     | Bare       |                        +19.5% |                        -17.8% |                    -9.3% |
| Bun     | Middleware |                        +56.0% |                        -38.3% |                    +9.3% |

## Startup optimization

The startup pass reduces cold worker startup without trading steady-state request performance. Before/after diagnostic probes (5 fresh workers per cell) and the latest report medians:

| Runtime | Profile    | Before probe ms | Latest report ms |   Compared latest ms |
| ------- | ---------- | --------------: | ---------------: | -------------------: |
| Node.js | Bare       |           216.0 |            176.9 | 268.5 (Nest/Fastify) |
| Node.js | Middleware |           244.6 |            171.7 | 267.7 (Nest/Fastify) |
| Bun     | Bare       |           123.1 |             92.4 |          24.0 (Hono) |
| Bun     | Middleware |           118.7 |             96.6 |          24.0 (Hono) |

Changes kept for startup:

- **Effect subpath imports.** Runtime packages and the benchmark fixtures import `effect/Effect`, `effect/Schema`, `effect/http/HttpServerResponse`, etc. instead of the root `effect` and `effect/http` barrels. The root Effect barrel eagerly loads the full API surface, and the HTTP barrel loads client, server, router, multipart, template and static modules even when only a subset is used.
- **Schema compiler loading is lazy.** `@efkit/schema` enables the lazy JIT compiler for its main `decode`/`Model` entry, while transport subpaths (`@efkit/schema/http`, `/ws`, `/messaging`) keep the compiler out of module load and enable it only when a non-`Unknown` schema is actually decoded; `@efkit/schema/jit` remains available as an explicit eager side-effect import. AOT modules still install first and take precedence. The HTTP benchmark payload is `Schema.Unknown`, so its startup does not load the schema compiler and its steady-state decoding path is unchanged.
- **Optional HTTP feature dependencies load on first use.** `file-type` (uploads), `effect/jose` and `effect/crypto` (JWT bearer), `effect/encoding` (SSE, CSRF, record import/export), `effect/persistence` (rate limiting), and `effect/http/HttpStaticServer` (static files) are imported inside the feature that uses them instead of at package load. Loaded modules and crypto layers are cached, so requests after the first use do not pay an import or promise boundary. The same Effect subpath conversion was applied to the WebSocket, REST, upload, health, rate-limit and messaging runtime packages.
- **Bootstrap work skipped when unused.** Payload preparation loads the schema compiler only when a payload has a non-`Unknown` schema; `HttpModule` starts without loading static-server or rate-limiter modules unless those features are configured. The lifecycle and event-bus eager compilation from the earlier pass remains in place.

Trade-off: the first request that exercises an optional feature pays that feature's module import once; warm request throughput and steady-state latency are unchanged (the latest HTTP run shows Efkit throughput slightly higher than the prior pass). Startup remains higher than Hono on Bun because the Effect runtime and Effect HTTP module graph load before the first request; that is the main remaining startup gap.

## Remaining hypotheses

1. **Bun bare request/response conversion (highest remaining Bun gap).** About 2.44 µs of server CPU per operation separates Efkit from Hono in Bare (13.47 vs 11.03 µs), and throughput trails by 7.6%. Profiles put most of the remaining cost in Effect runtime/HTTP and native Bun Web API conversion (`Headers`, `Response`, `addEventListener`, `stringify`, `@effect/platform-bun` response construction and handler). Shared Efkit code is about 12%. Further gains require Effect HTTP/server boundary changes; keep shared code runtime-neutral and do not add Bun-specific shortcuts.
2. **Bun Middleware is ahead.** Efkit leads by 9.3% throughput and 0.48 µs/op server CPU, with lower incremental lifecycle/body cost than Hono (-3.04 µs/op). Keep the Web Request body fast path's size limit, content-type checks, JSON parse errors (400), oversized-body errors (413), and body reuse behavior.
3. **Event context binding and IDs.** In the Bun Bare profile, `bindEvent` (~2.4%) and `randomUUID` (~2.2%) remain visible Efkit-side costs. Any lower-allocation binding must preserve the non-writable `event` descriptor, event metadata and unique invocation IDs.
4. **Do not start with route selection.** The 1/32/512 event batches are flat within noise for Efkit on both runtimes; router/trie work is lower priority than the shared request path.
5. **Node.js guardrails.** Node.js leads both profiles in the median (Bare is unresolved within range overlap). Keep the shared runtime, lifecycle and event-bus changes runtime-neutral and rerun all three platform targets before keeping them.

## Guardrails for the next change

- Keep the [feature parity table](./baseline.md#feature-parity) true: equivalent routing, query, JSON body limits and statuses, request scope/context, hook order, and audits on all four candidates.
- Keep the workload factors: Bare, Middleware, and the 1/32/512 `map`/`pattern` event-count batches. DI lookups remain outside the benchmark.
- Keep BunRuntime, NodeRuntime and uWebSockets.js replaceable: shared code must not import or branch on a specific runtime/server implementation; only the composition/benchmark adapter selects the platform layer.
- Before keeping a shared runtime, middleware, or lifecycle change, run `pnpm benchmark:verify`, affected unit tests, and the platform test targets required by [AGENTS.md](../../AGENTS.md#performance-and-maintainability). Compare identical workloads with warmups and repeated, interleaved samples; use more rounds than the default three for claims.
- Measure Node.js and Bun separately, and report server CPU per operation alongside throughput so client/loopback effects are not mistaken for server improvements.
