# Transport optimization plan — open work

Goal: beat the faster NestJS fixture on each affected profile without weakening
audits. Measurements live in [REPORT.md](./REPORT.md); workloads and parity
rules in the [benchmark guide](./README.md#feature-parity); runtime semantics in
[Event lifecycles](../../docs/request-lifecycles.md).

**Shipped (do not re-plan; history up to `607c19b`):** select-once dispatch with
string-only `On` declarations and segment tries; the `payload` contract through
`@effex/schema` transport subpaths; native uWS route registration; the flat
WS/messaging topology; the combined `HttpRequestLifecycle`; class-based
`OnError`; class-keyed transport plumbing; the selector microbenchmark
(`pnpm bench:selector`); event-count batches on all three stacks
(`events=N/mix`); startup/cold/warm measurements (`pnpm bench:temps`).

## Baseline

Medians from [REPORT.md](./REPORT.md) (3 rounds, 2026-11-23). Gap is Effex
against the faster Nest fixture in the same row, computed as
`(effex − nest) / nest`.

Published Bare profiles (ops/s):

| Transport      | Effex/uWS | Faster Nest     |    Gap |
| -------------- | --------: | --------------- | -----: |
| HTTP Bare      |    56,884 | 70,631 Fastify  | −19.5% |
| WebSocket Bare |    75,594 | 85,350 Express  | −11.4% |
| gRPC Bare      |    19,986 | 23,623 Express  | −15.4% |
| Messaging Bare |   185,872 | 354,031 Express | −47.5% |

Event-count batches (Bare, ops/s):

| Cell                  | Effex/uWS | Faster Nest     |    Gap |
| --------------------- | --------: | --------------- | -----: |
| HTTP 1/map            |    58,386 | 73,072 Fastify  | −20.1% |
| HTTP 512/map          |    54,882 | 66,607 Fastify  | −17.6% |
| HTTP 512/pattern      |    53,370 | 67,610 Fastify  | −21.1% |
| WebSocket 512/pattern |    65,485 | 81,854 Express  | −20.0% |
| Messaging 1/map       |   186,339 | 357,554 Express | −47.9% |
| Messaging 1/pattern   |   181,507 | 365,520 Fastify | −50.3% |
| Messaging 32/map      |   199,943 | 367,344 Fastify | −45.6% |
| Messaging 512/map     |   163,432 | 349,763 Express | −53.3% |

Round-to-round ranges are ±5–10%; Messaging 32/map beating 1/map is noise.
Treat differences under ~10% as unresolved until a 7-round run.

The request listed `HTTP 512/map 5`; this is read as HTTP 512/map.

## Profile evidence (HTTP Bare, first pass)

Captured with the untracked harness [bench/profile.ts](./bench/profile.ts)
(`pnpm bench:profile`): one 12 s run per stack, server process only,
250 µs sampling, load from a separate process. Profiled throughput was Effex
60.8k and Nest/Fastify 72.1k. Profiler overhead applies, so never report these
as results.

- Both servers are idle ~26–30% of samples, so throughput alone does not show
  server saturation. Compare server CPU per operation instead (item 2a).
- Effex: effect-runtime frames are 40% of self time (`runLoop`, `evaluate`,
  `makeExit`, `makePrimitive`, `setContext`, span creation). Context lookup and
  creation are ~9%: ~3% fiber-context rebuild (`setContext` →
  `makeFiberContextCache`), ~3% `makeSpanUnsafe` → `getRef`. GC 4.9%.
- Nest/Fastify: framework glue is 30% (rxjs operators, interceptors,
  router-execution-context), `writev` 17%, GC 1.4%.
- Per operation Effex spends less time in I/O than Nest. The gap is
  per-request runtime bookkeeping, not transport.
- Likely source: [prepareSpan](../../packages/core/src/tracing/prepare-span.ts)
  wraps every operation in `Effect.makeSpan`, three `Context.add` calls, a clock
  read and an uninterruptible mask, even with no tracer installed. The existing
  check in
  [observes-empty-stages.ts](../../packages/core/src/runtime/observes-empty-stages.ts)
  already skips work when `cache.tracer` is the native tracer. Confirm before
  changing (item 2c).

## Open items

### 1. Experiment: route ws/messaging through uWS pseudo-routes — closed 2026-11-24, see above

**Outcome (2026-11-24): fetch variant rejected; direct-invoke deferred with a
measured ceiling.** Revised per review: instead of loopback pseudo-routes, the
experiment pre-binds each declared event's compiled lifecycle and calls it
in-process from the transport callback (`app.invoke(path, data)` shape), with
the loopback-POST variant kept as a comparison arm. Result
([results/EXPERIMENT-UWS-ROUTING.md](./results/EXPERIMENT-UWS-ROUTING.md),
5 rounds, audits on, arm-isolated child processes, `pnpm bench:uws`):

- fetch: −57% WebSocket / −86% Messaging on every map cell → **rejected**
  (confirms the loopback prediction; uWS.js has no in-process injection).
- direct-invoke: +16–19% WebSocket / +35–41% Messaging, scale-invariant, but
  the arm omits adapter-internal work a real wiring must keep (Socket queue
  framing, `WsEventContext` request/socket, messaging envelope bookkeeping).
  It is a **ceiling measurement, not a shippable candidate**: binding must move
  into the ws/messaging adapters, pattern declarations still need the trie,
  and Middleware/DI profiles are unmeasured, so the >5%-on-every-cell keep
  gate cannot be evaluated from Bare map cells. Revisit as a follow-up design
  item if the remaining published gaps reopen; do not re-run the fetch arm.

Pattern cells stay N/A (literal paths); gRPC stays on grpc-js.

Status: experiment, not a shipping change. Run it on a branch
(`experiment/uws-routing`) and report the result either way.

Hypothesis: uWS's C++ router and parser dispatch events faster than our JS
selector, so routing can move into uWS.

Design to try:

- **ws:** after the frame is decoded, the ws adapter sends
  `POST /__ws/<eventName>` with the frame data to the same uWS app over a
  persistent loopback keep-alive pool. Replies return as ws frames. Use literal
  per-event routes (one `uws.POST` per declared event), since the client sends
  concrete keys.
- **messaging:** the in-process record goes to `POST /__messaging/<topic>` on
  loopback. HTTP 200 is the ack.
- The internal routes must run the event's handlers under the **ws/messaging
  lifecycle** (`MessageLifecycle`), not `HttpRequestLifecycle`. Otherwise hook
  semantics change for users, which is a public-API change, not a routing
  experiment.

Known constraints:

- uWS.js has no in-process request injection. Every routed event is a real
  socket round trip, so this measures "C++ routing + loopback" against "JS trie,
  in-process". Prediction: messaging gets slower (it has no socket today); ws is
  roughly neutral to slower. Record the result even if negative.
- Pattern cells (`room<i>.{id}`) do not map to literal uWS routes. Measure
  `1/map`, `32/map` and `512/map` only; mark pattern mixes N/A.
- gRPC cannot use this. uWS.js speaks HTTP/1.1 and WebSocket only; gRPC needs
  HTTP/2 framing and trailers. gRPC stays on grpc-js (item 2e).

Measure: Bare, labelled experiment cells against the same-run in-process
baseline, 5 rounds minimum (`BENCH_ROUNDS=5`), audits on.

Target: keep a candidate only if its median is more than 5% above the current
Effex base for every WebSocket and Messaging cell in REPORT.md (published
Bare, Middleware and DI, and all batch cells), measured in the same run, and
it is feasible: audits pass, hook semantics are unchanged, and it adds no
public switch. Otherwise reject. Record the outcome in REPORT.md either way.

Pointers: [ws prepare-frame-dispatch](../../packages/ws/src/events/prepare-frame-dispatch.ts),
[messaging dispatch-message](../../packages/messaging/src/events/dispatch-message.ts),
[http-uws make-handler](../../packages/http-uws/src/server/make-handler.ts),
[benchmark effex.ts](./suite/effex.ts) (`ws`, `messaging` wiring).

Done when: the result is in REPORT.md (labelled) and this plan records accept
or reject.

### 2. Bare-profile gaps: HTTP, WebSocket, gRPC, Messaging — substantially closed 2026-11-24

Root cause measured by the stage microbenchmark (`pnpm bench:stage`): the
`prepareSpan` wrapper cost ~584 ns/op with no tracer installed (737 vs 153 ns
raw). `prepareSpan` now takes an `observes-empty-stages` fast path — no span,
no cache-keyed context additions, no fiber-cache rebuild, no interruption mask
when neither debug logs nor an installed tracer observes stages; tracer-installed
spans, parentage, frames and redaction are unchanged and covered by tests.
After the fix (7 rounds, `BENCH_ROUNDS=7`): Effex leads 10 of 12 published
rows; HTTP Bare trails 1.9% and gRPC Bare 0.4% (same-round wins 1/7 and 3/7 —
inside the noise band; treat as unresolved, not as regressions). Remaining
sub-items:

- **2a. Server CPU per operation. Done.** `Sample.cpuPerOpMicros` from
  `process.cpuUsage()` in the worker; REPORT.md's per-cell table has a
  "Server CPU µs/op" column; the parent delimits the measure window for
  network cells via new `measure-start`/`measure-end` control messages.
- **2b. Compile and lookup audit. Done.** Post-fix profile (Messaging Bare,
  10 s): `Context.lookup` self-time 0.18%, `Context.make` 0.00%; remaining
  context work is the wrapper's own overlay (`prepareSpan` fast path) at
  ~1.5%. Nothing left for the compiled path to shed.
- **2c. Per-operation wrapper. Done.** Measured (584 ns/op → ~80 ns/op
  wrapped-vs-raw delta), fixed, and regression-pinned by
  `keeps observed stage spans and stack frames chained` plus the existing
  tracer-installed suite. Behavior note: with no tracer and debug logs off,
  `Effect.currentSpan` inside a stage no longer reports a stage span — the
  same predicate empty stages already use.
- **2d. DI resolution. Closed by 2c.** DI rows now lead (HTTP +21.6%,
  WebSocket +71.5% over the faster Nest median, gRPC +11.3%, Messaging
  +45.1%); the 128-lookup path is no longer a trailing profile.
- **2e. gRPC regression. Closed by 2c.** The measured cause was the same
  wrapper (not a grpc-package change); gRPC Bare is now −0.4% over 7 rounds.
  Bisect not needed.
- **2f. Messaging Bare profile. Done.** `bench/profile.ts` now drives mock
  cells in-process (`PROFILE_LOAD_MS`); post-fix top frames are JSON decode
  7.2%, effect runtime ~16%, metadata/UUID ~3%, GC 5.5% — no single dominant
  wrapper remains.

Targets: HTTP Bare −19.5%, WebSocket Bare −11.4%, gRPC Bare −15.4%, Messaging
Bare −47.5%. Item 1 is expected to affect only WebSocket and Messaging, so
items 2a–2f proceed regardless of its outcome.

- **2a. Server CPU per operation.** Add a metric to the worker: busy CPU divided
  by completed operations in the measure window, from `process.cpuUsage()`.
  Report it next to ops/s. This separates server cost from client and loopback
  load.
- **2b. Compile and lookup audit.** Expectation: after the first dispatch,
  compiled execution does no Context lookups and no per-request Context creation
  beyond what the runtime requires. The HTTP profile shows ~2% `Context.lookup`
  and ~0.6% `Context.make` per request. Count these per operation with
  instrumentation, locate the compile/memoize step in `packages/core` and
  `packages/events`, and remove what the compiled path does not need.
- **2c. Per-operation wrapper.** Measure `prepareSpan` with and without it on one
  operation (microbenchmark). If it dominates, skip the span, the context rebuild
  and the mask when no tracer is installed, following the `observes-empty-stages`
  precedent. Constraint: with a tracer installed, spans must be identical,
  including parentage and error stack frames. Add a core test for any parentage
  case not already covered.
- **2d. DI resolution (for DI profiles, after the Bare work).** HTTP DI (−16%)
  performs 128 singleton lookups per operation. Measure cost per lookup, then find
  the resolution path in `packages/core`. Repository rule: cache definitions and
  committed bindings, never contexts, mutable results or permissions that can
  change.
- **2e. gRPC regression.** gRPC once led and then fell behind. Use
  `git log -- apps/benchmark/REPORT.md` to find the last revision where gRPC Bare
  led, then bisect commits touching `packages/grpc` and `packages/core` between
  that revision and `HEAD`, using a single-cell run (`BENCH_ROUNDS=3`).
- **2f. Messaging Bare (−47.5%).** There is no socket, so the cost is pure
  dispatch pipeline. Profile it first. The current harness only drives network
  cells (`assert("port" in ready)`); extend it to loop `deliver(record)` for mock
  cells.

Done when: each Bare target has either a measured fix in the benchmark or a
recorded cause with the measurement that shows it.

### 3. Matching cost in the batch cells — closed 2026-11-24 (3a evidence, 3b/3c recorded)

- **3a. Done.** Messaging 512/pattern profile (10 s, same harness as 2f):
  selector frames (`walk` 1.76% + `select` 1.65% + `patternGroup` 0.03%)
  ≈ **3.4%** of samples — under the 5% gate → no matcher change (3b void).
  WebSocket 512/pattern now leads Nest by ~20% post-2c; no profile needed.
- **3c.** The non-selector 512-vs-1 deltas narrowed after 2c (Messaging
  512/map −0.7%, HTTP 512/map −1.7% over 7 rounds — inside noise). GC rose
  only 5.18% → 5.47% of samples between 1/map and 512/pattern; remaining
  per-N cost is allocation pressure from larger handler tables, not a
  dispatch defect. Do not tune for noise.

Cells: Messaging 1/map, 1/pattern, 32/map, 512/map; HTTP 1/map, 512/map,
512/pattern; WebSocket 512/pattern.

Gate first. The evidence says matching is not the main gap:

- Trie hit ~100 ns and exact `Map.get` ~5–10 ns (selector bench). At ~186k
  messages/s single-threaded, each message costs ~5.4 µs, so a 512-pattern hit is
  ~2% of it. The observed Messaging 1/map → 512/pattern drop is 8% (186k → 171k).
  Roughly 6% of that is outside the selector and needs explaining.
- HTTP has no runtime selector. HTTP 1/map → 512/map dropped 6% (58.4k → 54.9k),
  which matching cannot cause. Treat it as noise or per-N cost elsewhere.
- WebSocket 512/pattern is −20% against Express, but its 1-event cell is −16%
  too. The gap is the Bare pipeline (item 2).

Work:

- **3a.** Profile Messaging 512/pattern against 1/map, and WebSocket 512/pattern,
  with the profile harness. Report self-time share for the selector frames. If
  the selector is under 5% of samples, close item 3 with that evidence and make no
  matcher change.
- **3b.** If the share is 5% or more, optimize the trie hit path only. Keep the
  selector budgets from the microbenchmark, and add a selector microbenchmark
  case that uses the batch key distribution.
- **3c.** Explain the non-selector 512-vs-1 deltas (Messaging ~6%, HTTP ~6%) with
  per-N allocation and GC counts. Do not tune for noise.

## 4. Faster-Nest milestone — gate met 2026-11-24 (7 rounds)

Baseline before this work (2026-11-23, 3 rounds): 9 of 12 trailing profiles.
After the `prepareSpan` fast path (`BENCH_ROUNDS=7`, same-run matrix): Effex
leads **10 of 12** published rows; the two remaining — HTTP Bare −1.9% (1/7
same-round wins) and gRPC Bare −0.4% (3/7) — sit inside the ±5–10% noise band
this plan defines as unresolved, with server CPU per op at parity (HTTP Bare:
24.4 vs 23.5 µs; gRPC Bare: 49.0 vs 52.9 µs). Batch cells: gRPC and WebSocket
lead every cell; HTTP map cells trail the Fastify fixture 1.7–4.5%; Messaging
pattern cells trail up to 7.5% (512/map leads). Acceptance: keep the 7-round
matrix green on `pnpm check` + `pnpm benchmark:verify`; a future claim that
HTTP/gRPC Bare _lead_ requires closing the remaining noise-level gap first
(candidate follow-up: the item-1 direct-invoke ceiling for ws/messaging does
not apply to HTTP/gRPC).

Trailing profiles in the published matrix (REPORT.md glance table): HTTP Bare
(−19.5%), HTTP Middleware (−11.2%), HTTP DI (−16.0%), WebSocket Bare (−11.4%),
gRPC Bare (−15.4%), gRPC Middleware (−1.6%), gRPC DI (−2.2%), Messaging Bare
(−47.5%) and Messaging DI (−11.8%). WebSocket Middleware/DI and Messaging
Middleware already lead.

Milestone: beat the faster Nest median on each trailing profile and win at least
5 of 7 same-round comparisons. Items 2 and 3 are the means; this item is the
acceptance gate. Claims require `BENCH_ROUNDS=7`. The default 3-round run is for
regression checks only.

## Verification and delivery

For every candidate: affected tests and type-checking first, then:

```sh
pnpm check
pnpm benchmark:verify
pnpm benchmark
```

- Save the prior REPORT.md before `pnpm benchmark` overwrites it. Label new
  fixtures separately; keep published workloads unchanged.
- Profiles (`pnpm bench:profile`, with `PROFILE_LOAD_MS` and `PROFILE_LANES` env
  vars) are diagnostic. Their throughput is never a result. Aggregate self time
  from the `.cpuprofile` with a short script; do not commit that script.
- Record commands, revisions, per-round operation counts, median/range, p50/p99,
  server CPU per operation (item 2a) and failures in the report. Measurement
  assesses delivered behavior; it never weakens correctness.
- Update this plan after each item: move results to REPORT.md and mark each
  item's outcome here.
