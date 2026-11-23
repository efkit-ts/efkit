# Transport optimization plan — remaining work

Goal: beat the faster NestJS fixture on each affected profile. Measurements are in
[REPORT.md](./REPORT.md); workloads and parity rules are in the
[benchmark guide](./README.md#feature-parity). Runtime semantics are documented in
[Event lifecycles](../../docs/request-lifecycles.md).

**Status (2026-11-23): all structural work shipped on `main`.** Select-once
dispatch with string-only declarations and pattern tries, the common `payload`
contract through `@effex/schema` transport subpaths, native uWS route
registration, the flat WS/messaging topology, the single combined HTTP
lifecycle, class-based `OnError` matching and class-keyed transport plumbing
are delivered, tested and verified (`pnpm check`, 36/36 benchmark cells).
This file now tracks only the remaining measurement and performance work.
Prior decisions and measurements live in git history and earlier REPORT
revisions.

## Settled decisions (do not revisit)

- Predicate/object `@On` forms, `{ method, path }` identities and context
  renames (`input` removal, `wsclient`, `route`) — dropped; no dispatch win.
- Lazy HTTP query URL assembly — not buildable; Effect routing needs the
  full URL per request.
- Structured equality maps / topic trie prototypes — superseded by string
  pattern tries in the selector.
- Flat-scan pattern matcher — superseded; the segment trie shipped.
- `error:` namespace, error-name derivation and priority tiers — replaced by
  `OnError(ErrorClass)` matching (`instanceof` or `_tag === class name`),
  first registered match wins, `defaultErrorHandler` as the only fallback.
- Separate route/request lifecycles — combined into one
  `HttpRequestLifecycle` (`request, guard, validate | result, response`);
  request-wide policies attach by scope, not by envelope merging.
- `declareTransportEvent` — deleted; transport envelope handlers are
  class-keyed plumbing with no public declaration. `On` is the only
  declaration.
- Compiler-generated handler runners — outside this plan.

## 1. Selector microbenchmark

The selector is a hot path; its budgets are acceptance criteria, not
byproducts. Build a standalone microbenchmark fixture (separate from the
transport benchmark) and record operation counts:

- [x] Exact tier stays a monomorphic `Map.get` with zero per-dispatch
      allocations, including misses. Groups without patterns never touch
      pattern code.
- [x] Pattern tier (segment trie): hit ≤ ~200 ns and miss ≤ ~100 ns at 512
      patterns, warmed medians on delivery hardware; no per-dispatch garbage
      (no key splitting, no closures, no `try/catch` on the walk; frozen
      `params` allocated only on a hit).
- [x] Report the measured numbers here; resolve budget misses in the
      selector, not by loosening the budgets.

      Measured 2026-11-23 (`pnpm bench:selector`, M-series host, warmed
      medians over 200×1000 ops): **map hit ≈ 5–10 ns and miss ≈ 4–7 ns at
      every count; trie hit ≈ 100 ns and miss ≈ 29 ns at 512 patterns,
      flat from 1 to 2048** — both budgets pass with margin. Delivery note:
      the first run exposed the static-edge scan being O(children); edges
      now live in djb2 hash buckets (zero-allocation lookup), and the walk
      uses absolute key positions, which also fixed namespaced pattern
      params capturing body-relative offsets (`chat:room.5.join` captured
      `"r"` instead of `"5"` — regression test added).

## 2. Event-count batches: map and pattern tiers at scale — delivered

Labeled batches ship in the protocol benchmark (the published 36-cell matrix
is unchanged; batch cells are Bare profile, labeled `events=N/mix`). **Every
stack runs every batch cell** — one class/controller with one handler per
event on Nest, one declared handler per event on Effex. HTTP mixes literal
and parameterized routes, ws/messaging mix literal events and trie patterns,
gRPC generates an N-method proto on both sides. Nest matches ws/messaging
events exactly, so its pattern rows register the concrete event names; the
map-vs-pattern delta is the measurement. `BENCH_EVENT_COUNTS` overrides the
default `1,32,512` (2048 not run — see item 1's flat microbenchmark
numbers).

Measured 2026-11-23 (3 rounds, 108/108 verify cells, REPORT.md
"Event-count batches"): Effex dispatch throughput is essentially flat from 1
to 512 events on every transport — HTTP 58.5k → 53.4k ops/s (−8%), WebSocket
74.9k → 69.3k (−7%), gRPC 22.2k → 21.8k (flat), Messaging 192k → 166k at
512/pattern (−13% from 1/map). The map-vs-pattern gap per transport is
within round noise at N ≤ 32 and small at 512: the trie holds under real
protocol traffic. Cross-stack: the batch rows reproduce the published-matrix
ordering — the faster Nest fixture leads every Bare transport (HTTP −18 to
−21%, WebSocket −7 to −20%, gRPC −2 to −11%, Messaging −51 to −53% at 512),
so handler-count scaling does not change the item-4 gaps in either
direction.

Nest batch-shape note: one gateway class with N decorated methods, not N
gateways — N gateways fan every frame out through N rxjs pipelines and N
connection listeners, measuring the adapter rather than dispatch.

Scope decisions recorded: the native-vs-router variant was dropped — both
HTTP paths hold the same bootstrap-prebound lifecycles, so the comparison
measured third-party routers rather than our pipeline, and a public
`native:false` switch for one approach was rejected. Miss behavior is
covered by the selector microbenchmark (item 1) and the bare 404 catch-all
assertion.

## 3. Startup, cold-start and warm-start batches

Lifecycles compile lazily and memoize on first dispatch; trie groups build
at bootstrap. Measure both temperatures using the event-count batches above,
reported separately so cold-start cost cannot hide inside warm medians:

- [x] **Startup:** module composition + bootstrap time at each event count
      and declaration mix — metadata resolution, ambiguity checks, trie
      construction, `prepareGroup`. Compilation of never-run events must not
      appear (lazy by design).
- [x] **Cold start:** the first dispatch per event (route compilation +
      first trie walk), reported as a distribution across all N events, not
      a median.
- [x] **Warm start:** steady-state dispatch on the memoized execution — the
      number the throughput batches already report; keep the labels distinct
      so regressions attribute to the right temperature.

      Measured 2026-11-23 (`pnpm bench:temps`, bus level): startup ≈ 1 ms at
      1–32 events, ≈ 20–29 ms at 512 and ≈ 195–240 ms at 2048 — the
      bootstrap pattern-ambiguity check is O(N²) (~4 M comparisons at 2048)
      and dominates; compile of never-run events is absent as designed.
      Cold-start p50 ≈ 5–19 µs, p99 ≈ 11–70 µs with occasional ~1.3 ms
      outliers; warm p50 ≈ 4–12 µs (promise dispatch machinery included —
      the selector itself is the ~100 ns from item 1). Finding: if
      multi-thousand-pattern apps matter, the ambiguity check needs a
      cheaper representation (per-shape grouping) — recorded, not urgent.

## 4. Faster-Nest milestone on remaining profiles

Per the current report: WebSocket Middleware/DI and Messaging Middleware
lead; HTTP Bare (−19%), HTTP DI (−16%), both Messaging Bare/DI and all gRPC
profiles trail the faster Nest fixture, and the event-count batches show the
same ordering at every handler count. The milestone — beating the faster
Nest median and winning at least 5/7 same-round comparisons — is open on
those profiles:

- [ ] Investigate the HTTP Bare and DI gaps (request pipeline overhead,
      payload middleware, DI lookup paths) with profiles separate from timed
      samples; record findings and fix what they justify.
- [ ] Investigate the gRPC gap (unary call overhead around `grpc-js`).
- [ ] Milestone claims require at least 7 rotating rounds
      (`BENCH_ROUNDS=7`); the default 3-round run is for regression checks
      only.

## Verification and delivery

For every candidate: affected tests and type-checking first, then:

```sh
pnpm check
pnpm benchmark:verify
pnpm benchmark
```

- Save the prior REPORT.md before `pnpm benchmark` overwrites it. Label new
  fixtures separately; keep published workloads unchanged.
- Record commands, revisions, per-round operation counts, median/range,
  p50/p99 and failures in the report. Measurement assesses delivered
  behavior; it never weakens correctness.
- Update this plan after each item; keep settled decisions listed so
  unsuccessful approaches are not repeated.
