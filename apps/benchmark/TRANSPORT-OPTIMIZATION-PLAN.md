# Transport optimization plan — open work

Goal: beat the faster NestJS fixture on each affected profile without weakening
audits. Measurements live in [REPORT.md](./REPORT.md); workloads and parity
rules in the [benchmark guide](./README.md#feature-parity); runtime semantics in
[Event lifecycles](../../docs/request-lifecycles.md).

**State 2026-11-24:** items 1 and 2 are closed (1.0 cells shipped, 1a merged
`95b1356`, 1b dropped; item 2 measured, below gate, dropped). No open items.

This document is written to be picked up cold by a new session: read
[Standing context](#standing-context-for-a-new-session) first, then the open
items. Update it after every item: move results to REPORT.md
(or `results/`) and record the outcome inline.

## Baseline — current state (2026-11-24, 7 rounds, post item-1 wave)

The 2026-11-24 wave (unobserved-span fast path, see
[Closed](#closed-do-not-re-open)) moved Effex to leading **10 of 12** published
rows; the item-1 wave (1a: cached committed-binding views, memoized container
resolves) kept the published matrix inside the noise band and moved the
DI-only cells to ~118 ns/resolve (was 176; Nest 37). Remaining trailing cells, gap against the faster Nest fixture in the same
row:

| Cell                      | Effex/uWS | Faster Nest     |        Gap | Notes                      |
| ------------------------- | --------: | --------------- | ---------: | -------------------------- |
| HTTP Bare                 |    72,116 | 73,504 Fastify  |      −1.9% | 1/7 same-round wins, noise |
| gRPC Bare                 |    24,337 | 24,423 Fastify  |      −0.4% | 3/7 same-round wins, noise |
| HTTP batch, map           |   68–73 k | 70–75 k Fastify | −1.7…−4.5% |                            |
| Messaging pattern batches | 308–343 k | 357–369 k       | −5.7…−7.5% | 512/map leads              |

Server CPU per operation is at parity or better on the trailing rows (HTTP Bare
24.4 vs 23.5 µs; gRPC Bare 49.0 vs 52.9 µs). Round-to-round spread is ±3–10%;
**treat differences under ~10% as unresolved until a 7-round run**, and only
compare same-run numbers. The default 3-round `pnpm benchmark` is for
regression checks; claims require `BENCH_ROUNDS=7`.

## Standing context for a new session

- Before changing runtime code, read the repo [AGENTS.md](../../AGENTS.md), the
  [package guidelines](../../packages/AGENTS.md), the scoped guides for
  [core](../../packages/core/AGENTS.md) / [events](../../packages/events/AGENTS.md)
  / [app](../../packages/app/AGENTS.md), and `node_modules/effect/AGENTS.md`
  in full. Node 24.11+ (24.x) or 26+, pnpm 10.30.3.
- Commands (from the workspace root): `pnpm check` (typecheck, lint, tests,
  build, format), `pnpm benchmark:verify` (all cells, audits, no timings),
  `pnpm benchmark` (writes REPORT.md — save the previous copy first),
  `pnpm bench:selector`, `pnpm bench:stage` (lifecycle wrapper µbench),
  `pnpm bench:uws` (three-arm routing experiment), `pnpm bench:temps`.
  Profiles: `pnpm bench:profile` with `PROFILE_LOAD_MS` / `PROFILE_LANES`;
  throughputs from profiles are diagnostics, never results.
- Facts that constrain every design below:
  - `Application.provide` (→ `contextFor` in
    [effect-runtime-session.ts](../../packages/core/src/services/effect-runtime-session.ts))
    rebuilds the merged Context per call — O(services). Measured dominating a
    512-handler per-op path (29.7% + 28% self time). Anything per-operation
    must snapshot the context once at bind time.
  - [prepareSpan](../../packages/core/src/tracing/prepare-span.ts) has an
    `observes-empty-stages` fast path: with no tracer installed and debug logs
    off, stages get services only — no span, cache-keyed context adds, fiber
    cache rebuild or interruption mask. With a tracer installed, spans,
    parentage and redaction are identical (test-pinned). Do not regress either
    side.
  - DI repository rules: one Effect-backed binding store with eager application
    singletons; no per-module token overrides or parallel resolver backend;
    host reads application-wide, hook lookups enforce owning-module
    permissions; cache definitions and committed bindings, never contexts,
    mutable results or permissions that can change.
  - The published DI profile is 6 hooks + 128 distinct singleton token lookups
    per operation — it times runtime lookup inside a full request, not
    registration or constructor injection. That is why item 1 exists.
  - uWS.js has no in-process request injection; its C++ router is reachable
    only through real sockets (the rejected fetch arm of the closed
    experiment).
- **Decision vocabulary used by the open items:** for each worktree experiment,
  decide **skip** (accept: merge the branch to main, remove the worktree) or
  **drop** (reject: discard the worktree and branch). Record the decision and
  the numbers either way. Never leave an experiment worktree undecided.

## Closed (do not re-open)

History up to `607c19b`: select-once dispatch with string-only `On`
declarations and segment tries; the `payload` contract through `@effex/schema`
transport subpaths; native uWS route registration; the flat WS/messaging
topology; the combined `HttpRequestLifecycle`; class-based `OnError`;
class-keyed transport plumbing; the selector microbenchmark; event-count
batches on all three stacks; startup/cold/warm measurements.

2026-11-24 wave (commits `7a80b0d`, `85c2825`; full data in
[REPORT.md](./REPORT.md) and
[results/EXPERIMENT-UWS-ROUTING.md](./results/EXPERIMENT-UWS-ROUTING.md)):

- **Unobserved-span fast path** (was item 2c): `prepareSpan` cost ~584 ns/op
  with no tracer installed (`pnpm bench:stage`: 737 vs 153 ns raw); now ~80 ns.
  Behavior note: on unobserved paths `Effect.currentSpan` in stages no longer
  reports a stage span — same predicate empty stages already use.
- **Server CPU per operation** (was 2a): `cpuPerOpMicros` in every sample;
  REPORT.md per-cell column; network cells delimited by
  `measure-start`/`measure-end` control messages.
- **Compile/lookup audit** (was 2b): post-fix profile — `Context.lookup`
  0.18%, `Context.make` 0.00% self time; nothing left to shed.
- **DI rows and gRPC regression** (was 2d/2e): closed by the same fix; DI rows
  lead (HTTP +21.6%, WebSocket +71.5%, gRPC +11.3%, Messaging +45.1%); gRPC
  Bare −0.4%. No bisect was needed — the cause was measured, not historical.
- **Messaging mock-cell profiling** (was 2f): `bench/profile.ts` loops
  in-process delivery under `PROFILE_LOAD_MS`; post-fix profile is JSON decode
  7.2%, effect runtime ~16%, metadata/UUID ~3%, GC 5.5%.
- **Batch-cell matching gate** (was item 3): selector frames ≈ 3.4% of samples
  on Messaging 512/pattern — under the 5% gate, no matcher change. Residual
  512-vs-1 deltas are inside noise with GC flat.
- **Faster-Nest milestone** (was item 4): gate met, 10/12 rows lead.
- **uWS routing experiment** (was item 1): loopback-POST arm **rejected**
  (−57% ws / −86% messaging); direct-invoke arm measured a scale-invariant
  ceiling of **+16–19% ws / +35–41% messaging** on Bare map cells but was
  fixture-only wiring that omits adapter internals. That ceiling is the input
  to open item 2. Do not re-run the fetch arm.

## Open items

Both items follow the [worktree workflow](#worktree-workflow-every-open-item):
run in a worktree, compare to base, then **skip** (merge to main) or **drop**
(discard worktree).

### 1. DI-only speed: measure, then pick a container architecture

Goal: maximize DI resolving speed in isolation — registration and scoped
resolution with **no handlers and no transport**, compared against NestJS's
real DI. The published DI profile cannot show this: it wraps 128 lookups inside
a full request pipeline.

**1.0. DI-only benchmark cells — DONE (2026-11-24)**

- New labelled cell family in `apps/benchmark` (like `events=N/mix` cells;
  keep the published matrix unchanged until the family is stable). One
  operation = create scope → resolve K tokens (mix of N registered singletons
  and M scoped providers) → dispose scope. Registration cost is startup-time,
  reported separately from per-op numbers.
- Effex side: resolve through the real public surfaces — the
  [DIContainer contract](../../packages/core/src/contracts/abstracts/di-container.ts),
  [effect-di-container.ts](../../packages/core/src/services/effect-di-container.ts)
  and the module runtime. If a bare scoped resolve is not expressible without a
  lifecycle, drive it with a minimal compiled lifecycle and record that as a
  finding (do not add public API for the benchmark).
- Nest side: providers with `scope: Scope.REQUEST`, resolved through
  `ModuleRef.resolve(token, ContextIdFactory.create())`. Real containers on
  both stacks, no fakes.
- Audits stay on: token identity per resolution, scope isolation across two
  overlapping operations, scoped-instance disposal before completion.
- Report ops/s, server CPU/op and per-resolve ns; profile the hot path and
  record self-time shares.
- Done when: baseline numbers and profile shares are recorded in `results/`
  and this plan, for both stacks, `BENCH_ROUNDS=7`.

**Outcome** ([results/DI-ONLY-BASELINE.md](./results/DI-ONLY-BASELINE.md),
per-round data and `.cpuprofile`s in `results/baseline/`): the labelled
`di=N/M` family ships (`suite/di-batch.ts`, `BENCH_DI_MIXES`, default
`128/0,0/32,128/32`), audits on, `BENCH_ROUNDS=7`. 7-round baseline:

| Mix    | Effex/uWS             | Nest/Fastify          | Effex ns/resolve | Nest ns/resolve |
| ------ | --------------------- | --------------------- | ---------------: | --------------: |
| 128/0  | 44,270 ops/s, 35.9 µs | 210,874 ops/s, 7.4 µs |              176 |              37 |
| 0/32   | 489,991 ops/s, 3.4 µs | 27,740 ops/s, 72.6 µs |                — |           1,127 |
| 128/32 | 43,993 ops/s, 36.3 µs | 24,095 ops/s, 80.9 µs |              178 |             259 |

Findings recorded: a bare scoped resolve is **not** expressible in Effex
without a lifecycle — the cells drive a minimal compiled `MessageLifecycle`
dispatch through the real `DIContainer` view; Effex registers no
request-scoped providers, so the M scoped tokens resolve on the Nest side only
(the report keeps the asymmetry visible); the Effex hot path pays scope math
per token (`canAccessProvider` 5.0%, `resolveProvider` 5.4% self, ~16% Effect
runtime from the per-resolve Effect chain). That per-token cost is 1a's target.

**1a — DONE, SKIP (merged to main as `95b1356`, 2026-11-24).**
Implemented the per-owner accessible-token index at commit, memoized
per-owner context views (committed bindings only), and memoized per-container
resolve effects (success `Effect.succeed` per token, view tokens excluded).
All caches clear on every dynamic registration and on close, so permissions
never serve stale results (regression test in
[use-layer.test.ts](../../packages/core/test/use-layer.test.ts)).
Measurement, same day, `BENCH_ROUNDS=7`, audits on:

| Cell (di=N/M) |                  Base |                    1a |          Δ | ns/resolve |
| ------------- | --------------------: | --------------------: | ---------: | ---------: |
| Effex 128/0   | 44,270 ops/s, 35.9 µs | 66,469 ops/s, 23.9 µs | **+50.1%** |  176 → 118 |
| Effex 128/32  | 43,993 ops/s, 36.3 µs | 67,320 ops/s, 23.7 µs | **+53.0%** |  178 → 116 |
| Effex 0/32    | 489,991 ops/s, 3.4 µs | 492,274 ops/s, 3.4 µs |      +0.5% |          — |

Nest control cells moved −1.0%…+2.5% (noise). Published matrix: no Effex
cell beyond the ±10% noise band (worst −6.5% on WebSocket/Middleware; Nest
control cells wobbled −2.6%…+1.6% in the same runs); `pnpm check`,
`pnpm benchmark:verify` and the 716 workspace tests green, plus the new
invalidation regression. Run artifacts:
`results/experiments/REPORT-2026-11-24-di-1a.md` and
`results/baseline/di-only-2026-11-24-1a.jsonl` (gitignored, local only).
1b now builds on this merged state.

Then evaluate the two architecture paths below. They answer the same question
— where does the resolving-scope cost go — in opposite ways. Prefer 1a first
(smaller diff, no architecture change); run 1b only if 1a misses its target or
the DI-only profile shows scope checks dominating.

**1a. Single container (current architecture) — cheaper resolving-scope
calculation.** Worktree `experiment/di-single-container`.

- Keep one binding store; optimize what each resolution pays for scoping: the
  per-resolution binding scan and visibility checks
  (`canAccessProvider`, `contextFor` owner filtering), and per-lookup
  permission re-evaluation.
- Shape to try: precomputed per-owner accessible-token index built when
  bindings commit (indexed lookups instead of repeated scans), memoized
  per-owner context views holding only committed bindings — allowed by the
  repository rule because they are immutable after commit — and hoisting scope
  math out of per-token loops so K resolves pay it once.
- Constraints: missing/duplicate/cycle/ownership validation must keep firing
  on dynamic registration; permissions must never serve stale results after a
  registration; `pnpm check` and all core DI tests stay green.
- Judge with the DI-only cells (1.0) plus the published matrix as regression:
  no cell may fall beyond the noise band. Decide skip/drop.

**1b. One container per scope — naturally scoped.** Worktree
`experiment/di-per-scope-container`.

- Each scope resolves from its own container, so resolution does no cross-scope
  checks at all; the store commits once and scopes derive from it.
- Constraints: the repository rule bans a parallel resolver backend — either
  implement scopes as cheap per-scope views over the one committed store, or
  treat this worktree as the place to record an explicit architecture decision
  (which makes it heavier than 1a). Watch per-scope allocation/GC at ~100 k+
  ops/s and memory growth with concurrent scopes; keep rollback trivial.
- Judge identically to 1a, then pick the winner between 1a and 1b on measured
  numbers; do not merge both.

**1b — DONE, DROP (2026-11-24).** Implemented per-scope containers on top of
the merged 1a (epoch-lazy bulk token tables per attached owners view, rebuilt
on every invalidation; view tokens/aliases keep the general path; core tests
green). `BENCH_ROUNDS=7`, same day, audits on: di=128/0 66,469 → 67,203 ops/s
(+1.1%), di=128/32 67,320 → 68,953 (+2.4%), di=0/32 +0.2%; Nest control cells
−3.2%…0.0% (noise). All inside the noise band, while the shape adds per-view
epoch/fill state and eager table memory that grows with scopes — the exact
risk 1b's constraints flagged. Decision: 1a (merged, `95b1356`) is the
winner; 1b discarded (worktree removed, branch deleted; per-round data kept
locally in `results/baseline/di-only-2026-11-24-1b.jsonl`). The open DI item
is closed without an architecture split — one container, cached committed
views.

### 2. Apply uWS direct routing in the adapters — shipping candidate

Worktree `experiment/uws-direct`. This turns the closed experiment's
direct-invoke arm (ceiling +16–19% ws / +35–41% messaging, Bare map cells,
[results/EXPERIMENT-UWS-ROUTING.md](./results/EXPERIMENT-UWS-ROUTING.md)) into
a real wiring: each declared event's compiled lifecycle is pre-bound at
bootstrap in the transport adapter and invoked **in-process straight from the
uWS callback** — the `app.invoke(path, data)` shape, no socket round trip, no
fetch, no per-frame selector walk.

- Binding moves into [packages/ws](../../packages/ws/src/events/prepare-frame-dispatch.ts)
  and [packages/messaging](../../packages/messaging/src/events/dispatch-message.ts):
  literal event names pre-bind at declaration time; pattern declarations keep
  the trie; both paths coexist with **no public switch** and unchanged
  module/handler declarations. Snapshot the application context once at bind
  time (`app.provide` is O(services) per call — never in the per-op path).
- Everything the fixture arm omitted must survive: `MessageLifecycle` hook
  order and audits; `WsEventContext.request`/`socket` fields; the Socket
  queue/reader framing and close/error semantics
  ([dispatch-connection.ts](../../packages/ws/src/events/dispatch-connection.ts):
  `closeOnFailure`, `isClose`, interruption); sequential per-connection frame
  processing; messaging envelope normalization, `ProcessingState` steps and
  `bus.reportError` paths; backpressure; `prepareSpan` tracer-installed
  behavior identical.
- Measure: `BENCH_ROUNDS=7`, same-run base on main, audits on.
- Keep gate: median >5% above the current base on **every** WebSocket and
  Messaging cell — published Bare, Middleware and DI, plus all batch map cells
  — and no pattern-cell regression; `pnpm check` and `pnpm benchmark:verify`
  green. The experiment's Bare map ceiling suggests ws is the marginal case:
  if ws cannot clear +5% everywhere after paying the real adapter costs,
  drop the ws half and evaluate messaging alone.
- Done when: skip (merge) or drop is recorded here with per-cell numbers.

**Item 2 — DONE, DROP (2026-11-24, worktree `experiment/uws-direct`).**
Implementation: literal event names pre-bind in
[prepareMessageDispatch](../../packages/events/src/services/event-bus.ts) at
bind time (pinned selector plan, one keyed action call per literal frame;
unambiguous literals only — duplicates and thrown selections keep the
per-dispatch path and error identity), wired through the ws and messaging
adapters so the context factory, `MessageLifecycle` hooks, audits, envelope,
processing steps, `reportError` paths and close/error semantics are unchanged
(`pnpm benchmark:verify` green, all workspace tests green).

Measurement vs the same-day post-1a base (`BENCH_ROUNDS=7`, audits on;
Nest cells moved +0.4…+3.2% in the same runs, so part of the movement is
drift):

| Cell                         |                            Base → candidate |               Δ |
| ---------------------------- | ------------------------------------------: | --------------: |
| WS published Bare/MW/DI      |     110.8k/69.7k/90.1k → 113.5k/72.8k/89.7k | +2.4/+4.5/−0.4% |
| Messaging publ. B/MW/DI      | 366.8k/140.9k/207.0k → 380.2k/144.6k/215.6k | +3.7/+2.6/+4.1% |
| WS batch map 1/32/512        |                             +4.9/+2.9/+0.9% |      under gate |
| Messaging batch map 1/32/512 |                             +8.3/+8.2/+6.7% |       over gate |
| Pattern cells                |                                 −0.2%…+3.4% |   no regression |

Decision: the keep gate (median >5% on **every** WS and Messaging cell) is
not met by the ws half (and dropping ws leaves messaging published cells at
+2.6…+4.1%, still under). The pre-bound selector is a ~tens-of-ns slice; the
adapter machinery the fixture arm bypassed (Socket queue/reader framing,
readiness/reportError wrappers, envelope/decode effect chain) is what the
direct-invoke ceiling measured, and it must survive in a real wiring. Both
halves below gate → **drop**; worktree removed, branch deleted. Do not re-run
the fetch arm (closed). Run artifact:
`results/experiments/REPORT-2026-11-24-uws-direct.md` (gitignored, local).

## Worktree workflow (every open item)

```sh
# create (from main)
git worktree add ../effex-<slug> -b experiment/<slug>
cd ../effex-<slug> && pnpm install --frozen-lockfile

# build, verify, measure inside the worktree
pnpm check && pnpm benchmark:verify && BENCH_ROUNDS=7 pnpm benchmark

# base: same cells, same day, same rounds, on main (or a clean main worktree)
```

- Compare only same-day, same-machine, same-rounds runs; never compare against
  numbers from a previous matrix generation.
- Decide **skip** (merge to main, then `git worktree remove ../effex-<slug>`
  and delete the merged branch) or **drop** (`git worktree remove --force`
  plus `git branch -D`). Keep the winning REPORT.md/`results/` data.
- Record the decision, revision and numbers in this plan either way.

## Verification and delivery

For every candidate: affected tests and type-checking first, then:

```sh
pnpm check
pnpm benchmark:verify
pnpm benchmark
```

- Save the prior REPORT.md before `pnpm benchmark` overwrites it. Label new
  fixtures separately; keep published workloads unchanged.
- Profiles are diagnostic; aggregate `.cpuprofile` self time with a short
  script and do not commit that script.
- Record commands, revisions, per-round operation counts, median/range, p50/p99
  and server CPU per operation. Measurement assesses delivered behavior; it
  never weakens correctness or audits.
