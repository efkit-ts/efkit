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

- [ ] Exact tier stays a monomorphic `Map.get` with zero per-dispatch
      allocations, including misses. Groups without patterns never touch
      pattern code.
- [ ] Pattern tier (segment trie): hit ≤ ~200 ns and miss ≤ ~100 ns at 512
      patterns, warmed medians on delivery hardware; no per-dispatch garbage
      (no key splitting, no closures, no `try/catch` on the walk; frozen
      `params` allocated only on a hit).
- [ ] Report the measured numbers here; resolve budget misses in the
      selector, not by loosening the budgets.

## 2. Native-vs-router route-count comparison

Native uWS registration shipped (mechanism + equivalence covered by
`packages/http-uws/test/native-routes.test.ts`). The comparison measurement
is open:

- [ ] Labeled fixtures at 1, 32 and 512 static/parameter routes comparing
      native registration against the composed router, plus HTTP Bare,
      Middleware and DI against both Nest fixtures. Published workloads stay
      unchanged; label the new fixtures separately.

## 3. Faster-Nest milestone on remaining profiles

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
