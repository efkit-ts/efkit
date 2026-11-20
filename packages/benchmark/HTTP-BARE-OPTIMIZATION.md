# Bare HTTP optimization

The target is to beat the faster NestJS HTTP adapter without changing the
[feature-parity workload](./README.md#feature-parity) or bypassing Effect.
The [matrix report](./REPORT.md) put Effex at 34,143 ops/s and the fastest
Nest stack, Fastify, at 74,795 ops/s. A separate warmed server profile
reproduced the Effex rate at 32,911 ops/s with CPU sampling enabled.

## Route and evidence

The [uWS adapter](../http-uws/src/server/make-handler.ts) snapshots the native
request and starts one Effect fiber. [HTTP Request dispatch](../http/src/events/dispatch-request.ts)
opens the request event and runs the router. A [registered route](../http/src/routing/register-handlers.ts)
dispatches a child through [EventBus](../events/src/services/event-bus.ts).
[Core](../core/src/runtime/compile-lifecycle.ts) runs each event's stages in its
own scope. Route and request finalizers finish before the adapter writes the
response. Bare already skips body decoding and optional middleware.

The baseline V8 profile used the real benchmark fixture (8 lanes, 200 µs CPU
sampling, startup and warm-up excluded from attribution). Of ~2.8 seconds of
non-idle samples, 54% landed in Effect, 10% in the adapter, 9% in events,
8% in core, and 7% in GC. These are exclusive samples, not additive stage
latencies. Child context materialization alone was the largest framework
source location (~8%); Effect context additions, lookups, and overlay flattening
also ranked high. The earlier same-listener comparison (61.7k ops/s manual vs.
34.2k decorated) isolated the whole inner Route lifecycle, not just one allocation.

## Ranked candidates

| Rank | Candidate                                    | What can go away; what must stay                                                                                                                                                               |
| ---: | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|    1 | Build fresh HTTP child contexts directly     | Avoid copying every property descriptor of a known, fresh object. Keep inherited fields, immutable parent/metadata links, and the general caller-supplied context path.                        |
|    2 | Compile only the stages that execute         | Prepare non-empty stages once. Build the empty-stage plan only if debug logging or a configured tracer can observe it. Preserve cancellation between stages and scope ownership.               |
|    3 | Reduce scoped execution and context overhead | Open a fresh Effect scope and register its close directly; allocate the store's backing map on first write. Keep native spans, configured tracers, their redaction, and the original failures. |
|    4 | Bind the HTTP execution plan at startup      | Bind the route handler, parser setup, and error ownership once; hoist optional work off the bare path. Keep application readiness, admission/drain, and final response checks.                 |
|    5 | Reduce native work for buffered replies      | Write a complete reply without the streaming callback on the no-backpressure path. Retain header validation, HEAD/no-body semantics, and the same backpressure and write-error path.           |

## What changed

1. Prepared HTTP dispatch adopts a fresh context instead of cloning descriptors.
   The general event context path still preserves caller-supplied descriptors.
2. The lifecycle runner captures populated stages at setup and builds the
   empty-stage plan only when debug logging or a tracer observes it.
3. Empty stores no longer allocate a `Map`. The runner registers the Effect
   scope close directly. The uWS boundary prepares one immutable base context
   with room for nested overlays, instead of repeatedly rebuilding that base.
4. Route dispatch selects parser/error setup once; decorated-only route tables
   no longer re-provide the host scope for routing. Manual, static, and
   capability routes retain it.
5. uWS snapshots headers in one pass, allocates a Web `AbortController` only
   for responses that need its signal, and tracks only pending fibers. Writes
   register a writable continuation only when the first native write blocks.

## Native routing and the compiler

Registering native uWS methods and flattening dispatch are separate changes.
The [uWS adapter](../http-uws/src/server/layer.ts) currently registers a
catch-all and runs the portable Effect router inside the Request event.
Selecting `.get()` or `.post()` earlier can remove the portable lookup on a
compatible route, but does not by itself remove a lifecycle. In a direct
loopback probe on the pinned uWS build, `.get()` did not handle `HEAD`, and
`getParameter(0)` returned `hello%20world` without decoding it. A native route
table would need to preserve the portable router's configured matching,
parameter decoding, HEAD fallback, and handling of misses.

The next comparison should isolate **one prepared HTTP dispatch plan with the
current router** before switching the router. A single admission can still run
request hooks before routing, route hooks in a child scope, then response hooks
after child cleanup. Combining those into a single _scope_ instead would change
observable context inheritance and resource lifetime. Native matching is most
plausible as an optional second step after this model can be profiled.

The [compiler](../compiler/AGENTS.md) currently emits static constructor facts.
Bare has no injected constructor dependencies; the profile did not show
compiler work in requests. The compiler can emit static declarations, but
startup must still resolve the actual module graph, hook applicability, and
hand the adapter a bound plan. No compiler or routing semantics changed here.

## Measured result

Seven interleaved rounds per variant on Node 24.17.0 / Apple M5, using the
unchanged Bare HTTP parity fixture: eight keep-alive lanes, 750 ms warm-up,
1.5 s sampled per round, and separate client and server processes. Both Effex
builds kept native spans, independent event scopes and validation at the wire
boundary. The fastest median is the throughput baseline for this table.

| Stack            | Median ops/s |   Range ops/s | vs. fastest | p50 ms | p99 ms | Completed requests |
| ---------------- | -----------: | ------------: | ----------: | -----: | -----: | -----------------: |
| NestJS/Fastify   |   **73,090** | 70,746–74,170 |    Baseline |  0.104 |  0.255 |            765,835 |
| NestJS/Express   |       62,683 | 60,617–63,511 |     −14.24% |  0.100 |  0.309 |            655,400 |
| Effex/uWS before |       33,429 | 33,092–34,200 |     −54.26% |  0.194 |  0.899 |            351,738 |
| Effex/uWS after  |       39,845 | 39,487–40,614 |     −45.48% |  0.162 |  0.489 |            419,649 |

Effex improved **19.19%** in throughput and was faster than its prior build
in all seven rounds. Its median per-round p99 fell by **45.56%**. The target
of beating NestJS was not met. The samples measure the changes together; they
do not establish the individual speedup of each candidate. The existing
matrix report remains a separate run.

Verification: `pnpm check` and all 36 benchmark correctness cells passed.

## Follow-up: one HTTP lifecycle

The portable router still matches first. The matched route now runs one
prepared event: `request → guard → validate → handle → result → response`.
There is no HTTP `parse` stage; custom early parsing belongs in `request`.
The stages share one context and Effect scope. Route resources now remain
open through `response` and are released before the wire write. Misses still
run the request policy; WebSocket and messaging lifecycles are unchanged.

Seven interleaved rounds used the same bare HTTP wire workload (8 keep-alive
lanes, 750 ms warm-up, 1.5 s sampled). The archived Effex build ran two
lifecycles; the new Effex build and both Nest fixtures ran one application
scope. The change intentionally compares different Effex lifecycle semantics.

| Stack                        | Median ops/s |   Range ops/s | vs. fastest | p50 ms | p99 ms | Completed requests |
| ---------------------------- | -----------: | ------------: | ----------: | -----: | -----: | -----------------: |
| NestJS/Fastify               |   **74,232** | 60,574–78,680 |    Baseline |  0.103 |  0.254 |            768,417 |
| Effex/uWS, single lifecycle  |       67,009 | 58,480–69,751 |      −9.73% |  0.101 |  0.293 |            694,320 |
| NestJS/Express               |       66,712 | 60,052–68,774 |     −10.13% |  0.094 |  0.289 |            689,364 |
| Effex/uWS, nested lifecycles |       40,543 | 39,851–42,197 |     −45.38% |  0.162 |  0.442 |            427,503 |

The single lifecycle improved median throughput by **65.28%**, winning all
seven comparisons against the old Effex build. Effex and Express were within
0.45% at the median with overlapping ranges; Fastify still led.

Verification: 689 workspace tests passed (3 skipped), and all 36 benchmark
correctness cells passed. Workspace type-check, lint and build passed. Only
the pre-existing formatting of `.vscode/settings.json` blocked the final
workspace formatting gate; changed packages and documentation passed it.

## Suggested changes: specialize the bound lifecycle runner

The useful lesson from [`tseep/lib/ee-safe`](https://unpkg.com/tseep@1.3.1/lib/ee-safe.js)
is to choose the dispatch path when handlers are registered. Its no-eval path
uses indexed listeners and direct calls for common argument counts, but still
loops over listeners. Effex should borrow that specialization, not the emitter
or its synchronous execution model.

| Priority | Suggested change                                                                                                                                                                                                                                                                                                                                                                                            | What would justify keeping it                                                                                                                                                                                                  |
| -------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
|        1 | **Profile the single-lifecycle Bare path again.** Separate the remaining Effect context, scope, and span costs from uWS request/response work. The old profile included a second HTTP lifecycle; do not use it to pick the next hot spot.                                                                                                                                                                   | A repeatable gain over the current Effex build with the same request scopes and tracing behavior. Bare already invokes a single populated stage directly, so unrolling is not the first bet.                                   |
|        2 | **Prototype fixed-length Effect sequences in [core](../core/src/runtime/compile-lifecycle.ts).** At plan preparation, choose a direct two- to four-step sequence for common hook or stage counts. Keep the existing indexed loop for longer sequences. Separately test one representative long middleware chain with a fixed call sequence to find out whether expanding the optimization is worthwhile.    | Compare HTTP Middleware and DI against their unchanged fixtures. Measure the short and long cases separately; a gain on a short chain does not establish a gain on 48 hooks.                                                   |
|        3 | **Add build-time JS emission only if the prototype wins.** Have the [compiler](../compiler/AGENTS.md) emit ordinary JS executor factories for the shapes that benefit. Startup remains responsible for resolving DI, choosing the final hook order, and binding the instances. A route gets one ready-to-run function returning an Effect; plans without a matching specialization use the existing runner. | The generated path must beat the hand-written specialization or make a proven optimization easier to maintain. Do not generate a whole application graph, inline user handler bodies, or use runtime `eval` or `new Function`. |

Keep the existing [invocation normalization](../core/src/runtime/invoke.ts),
including synchronous values, Promises, Effects, and generators. Specialize
which Effects run, not how their results are interpreted. Test both paths for
hook order, short-circuiting, cancellation between hooks, original error
identity, and exactly-once scope cleanup. Debug logs and configured tracing
must still observe the lifecycle.

For each retained change, run the existing HTTP Bare, Middleware, and DI
workloads in interleaved before/after rounds, with the same wire traffic and
correctness audits. Report throughput, p99, and per-round ranges. Judge the
Bare target against Fastify in the same run: the latest median was 67,009
ops/s versus 74,232, so a modest microbenchmark win alone does not close the gap.

## Lessons from Fastify

Fastify 5.12.8 [binds route hooks before serving traffic](https://unpkg.com/fastify@5.12.8/lib/route.js),
leaves absent hooks as `null`, and reuses request/reply classes when plugins
have not decorated them. Its [handler path](https://unpkg.com/fastify@5.12.8/lib/handle-request.js)
calls the bound handler directly and only takes the thenable path when needed.
The lesson is to remove work from the common path, not to generate a single
function for the whole application.

1. **Specialize the bound plan.** Effex already prepares routes and gives Bare
   a direct single-stage path. Test fixed Effect sequences on Middleware and
   DI, where multiple hooks actually run. Reuse plans, not request contexts
   or results, and preserve the same Effect scope, cancellation and errors.
2. **Prepare only configured payload work.** Fastify compiles validators and
   serializers for declared schemas; without a response serializer it
   [uses `JSON.stringify`](https://unpkg.com/fastify@5.12.8/lib/reply.js).
   Schema codegen does not explain its Bare lead. For loaded Effex routes,
   test binding [payload decoders](../http/src/middleware/payload.ts) and
   [body-parser choices](../http/src/payload/read-body.ts) at setup where
   configuration fixes them. Keep per-request content-type checks where needed.
3. **Measure the wire boundary separately.** Profile single-lifecycle Bare
   first. Distinguish Effect context, scope and span work from native request
   snapshotting and [buffered reply preparation](../http-uws/src/server/response-head.ts).
   Eliminate duplicate work only where the profile shows it matters; retain
   header validation, backpressure and cleanup.

Prioritize the third item for Bare and the first for Middleware. The throughput
comparison does not yet isolate which part of Fastify's path accounts for its lead.
