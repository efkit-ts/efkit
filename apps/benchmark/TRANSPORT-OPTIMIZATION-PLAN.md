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

## 2. Event-count batches: map and pattern tiers at scale

The transport benchmark grows **labeled batches** (published workloads
unchanged) declaring a huge number of events on every transport — HTTP
routes, gRPC methods, WS frames, messaging records — in two declaration
mixes, so the selector's two tiers are measured under real protocol traffic
and not only in the microbenchmark:

- [ ] **Exact-map batch:** N distinct literal declarations (no patterns);
      every dispatch resolves through the `Map` tier and the group must
      never touch pattern code.
- [ ] **Pattern batch:** N pattern declarations mixing `{name}` parameters
      and `*` wildcards across depths; every dispatch walks the segment
      trie. This is where the trie budget is validated at scale.
- [ ] Counts N ∈ {1, 32, 512}; add 2048 if the trie budget holds. One
      declared handler per event with identical hook/DI profiles per batch;
      the per-cell audits stay on so a broken fixture cannot time silently.
- [ ] Selector cost only exists on ws/messaging/gRPC dispatch (and CLI):
      both HTTP paths hold a bootstrap-prebound lifecycle (`route.run`), so
      HTTP counts measure uWS-native vs Effect-router table scale with N
      prebound routes — no bus lookup on either path.
- [ ] HTTP runs each count twice — composed router and native uWS
      registration — which also delivers the original native-vs-router
      comparison; gRPC/WS/messaging dispatch through their normal adapters
      (per-adapter handler groups, namespace-partitioned tries).
- [ ] Measure misses too (a dispatch to an undeclared event must stay
      allocation-free) and record per-count throughput and p99 in REPORT.md
      under the batch labels.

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

Per the current report: WebSocket Middleware/DI and Messaging Middleware lead;
HTTP Bare (−14%), HTTP DI (−24%) and all gRPC profiles trail the faster Nest
fixture. The milestone — beating the faster Nest median and winning at least
5/7 same-round comparisons — is open on those profiles:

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
