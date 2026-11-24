# Test-isolation refactoring plan — DI session and event bus

Goal: make the DI resolving runtime and the event bus directly constructible and
measurable **inside their owning packages**, so their behavior and cost can be
tested and regression-checked without booting an application or dispatching
through a transport. Not a package split: seams stay inside `@effex/core` and
`@effex/events` as internal, parameterized versions of the real composition
code. Update this document after every item and record the outcome inline.

## Standing context for a new session

- Read the repo [AGENTS.md](../AGENTS.md), the
  [package guidelines](../packages/AGENTS.md), and the scoped guides for
  [core](../packages/core/AGENTS.md) and [events](../packages/events/AGENTS.md),
  plus `node_modules/effect/AGENTS.md` before touching runtime code.
  Node 24.11+ (24.x) or 26+, pnpm 10.30.3.
- Workspace commands: `pnpm check` (typecheck, lint, tests, build, format),
  `pnpm test` (single vitest run), `pnpm vitest run <paths>` for focused files.
  Vitest resolves `@effex/*` to package `src/` through the root config, and
  **same-package tests may import `../src/...` directly** (both packages'
  tests already do). Cross-package code must use declared public exports.
- Benchmark evidence lives in [apps/benchmark/REPORT.md](../apps/benchmark/REPORT.md);
  the `di=N/M` cells there measure containers through real requests and stay
  the end-to-end layer — nothing in this plan changes published fixtures.

## Why now — carried over from the 2026-11-24 transport wave

- The selector tiers and lifecycle wrappers already have isolated
  microbenchmarks ([selector](../apps/benchmark/bench/selector.ts),
  [stage](../apps/benchmark/bench/stage.ts)) built on public exports. That seam
  is what made per-op claims checkable ("literal tier ≈ 5–7 ns") without
  booting anything. The container and the bus have no equivalent.
- The DI-only benchmark cells could not isolate resolution:
  _"a bare scoped resolve is not expressible in Effex without a lifecycle"_
  was a recorded finding — even the isolated measurement had to carry a whole
  `MessageLifecycle` dispatch. Resolving-scope regressions (176 → 118
  ns/resolve in the caching pass) stay invisible under dispatch noise at
  application level.
- A cache-invalidation bug shipped in that caching pass and was found by
  booting full applications in forked workers with ad-hoc probing. A direct
  session harness turns that class of debugging into a fast unit test.
- NestJS parity: `ModuleRef` is testable from an application context with no
  server and no lifecycle; the gap is on our side.

## Standing rules for every item

- **Parameterize, never duplicate.** A seam is the existing internal function
  refactored to accept explicit inputs (compose output, scope, config,
  logging). The composition path must _call the same function_ — no parallel
  constructor, no second resolver, no matching engine. If a helper is not on
  the real path, it is dead code and this plan has failed.
- **No new public API.** Package indexes do not gain session/container/bus
  constructors. The one-binding-store rule forbids outside construction of the
  DI runtime; seams are reachable only from inside their package.
- **Composed-path tests stay.** Isolated tests are additive. Application-level
  integration tests (`createApplication`/`createModuleApplication`) remain the
  proof that composition works; isolation tests prove components.
- **One value export per implementation file**; internal seam modules may be
  shipped in `dist` only if the composition path imports them.
- **Measurement discipline** (from the benchmark rules): warmed medians over
  repeated samples, report operation counts, interleave before/after on the
  same machine and day, never claim wins inside the noise band (round-to-round
  spread is ±3–10%; treat <10% as unresolved), label microbench numbers as
  synthetic. Record each baseline in this document when a bench lands.
- **Completion vocabulary**: decide _done_ (behavior green, seams merged,
  baseline recorded) or _revert_ (seam removed) per item. Never leave a seam
  half-landed; a duplicated seam is a revert, not a done.

## Item 1 — DI session seam (`packages/core`) — open

Expose the runtime session to its own tests by parameterizing composition,
then cover correctness that is currently only observable through applications.

- Drive: `compose()` → `createRuntimeSession()` → `attach()` as the internal
  pipeline already does; add a same-package helper (internal module used by
  `packages/core` tests) that builds a session from a module definition with
  explicit scope/config/logging inputs and no application.
- Isolated tests must cover, at session level: resolution identity for
  committed/ownerless/owned tokens; `replace` registration and cache
  invalidation (the regression from the caching pass — dynamic register,
  resolve, replace, resolve again); permission denial messages after commit;
  close/`closed` behavior clearing derived caches; `contextFor` per-owner views
  rebuilding after registration.
- Done when: every container behavior currently tested through
  `createModuleApplication` in [use-layer.test.ts](../packages/core/test/use-layer.test.ts)
  has an isolated counterpart, application-level tests stay green, and
  `pnpm check` passes with no public API diff (checked by diffing each
  package's `index` exports before/after).

## Item 2 — event bus seam (`packages/events`) — open

Today bus behavior is verified by booting a full application
([events.test.ts](../packages/events/test/events.test.ts) imports
`@effex/app`'s `bootstrap`; that dev-dependency exists only for these tests).

- Parameterize the construction used by `eventContribution` so a bus can be
  prepared from declarative parts (routes, matchers, groups, error plans, a
  `LifecycleRunner`) without composing modules. The contribution path calls
  the same parameterized function.
- Isolated tests must cover dispatch semantics without an application: select
  → compile → execute through a minimal runner; literal/pattern/identity tier
  ordering and "Multiple handlers match" error identity; miss errors; stop /
  drain / shutdown rejection; error-route selection and `reportError`
  fail-later behavior; `prepareMessageDispatch` pre-bound literals (unambiguous
  only) falling back for misses, patterns and ambiguous declarations.
- Done when: bus-semantics tests run with no `@effex/app` import; if all events
  tests stop needing it, drop the `@effex/app` dev-dependency from
  `packages/events/package.json`; application-level bus tests (if any remain)
  stay green; `pnpm check` green with no public API diff.

## Item 3 — isolated microbenches — open (after 1 and 2)

Per-op cost regression checks next to the units they measure, in the owning
packages — not in `apps/benchmark` (its fixtures must keep using public
exports only).

- Bench targets: session resolve (ownerless committed hit, owned hit, miss)
  and invalidate-rebuild cost in `packages/core`; bus dispatch (pre-bound
  literal hit, pattern trie hit, miss) in `packages/events`.
- Mechanism: prefer `vitest bench` (`*.bench.ts` near the tests, no build
  step, runs through the same src aliases) unless its reporter/config makes
  medians unusable; the fallback is a small tsrs-compiled script per package,
  like `apps/benchmark`'s benches. Record the mechanism decision inline.
- Baselines recorded in this document when the benches land, with machine,
  Node version, warmed medians and per-op ns. These are synthetic
  component numbers — never claim them as application speedups.
- Done when: one command per package prints its bench, numbers are recorded
  here, and `pnpm check` stays green.

## Closed / reference — do not redo

- Selector and lifecycle-wrapper microbenches exist and are wired
  (`apps/benchmark/bench/selector.ts`, `stage.ts`, `pnpm bench:selector`,
  `pnpm bench:stage`). This plan adds nothing there.
- `di=N/M` cells in `apps/benchmark` measure the container through real
  requests (public `DIContainer` view + minimal lifecycle). That is the
  intended e2e layer and remains unchanged.
- The caching pass itself (per-owner access index, memoized context views,
  memoized resolve effects, invalidation on registration/close) is merged;
  its numbers are in the repository history (2026-11-24).

## Verification

Every item, in order: focused vitest run → `pnpm check` → (items touching
runtime code) `pnpm benchmark:verify` to prove published fixtures are
unaffected → update this document with outcome, baseline numbers, and any
decision. A revert decision must remove the seam in the same change.
