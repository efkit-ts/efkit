# Performance changes

> For agents and contributors who change runtime code for speed. Kind: guide.

This guide covers one performance change end to end: profile, baseline, change, measure, record and
compare. The rules that bound it are in
[AGENTS.md](../AGENTS.md#performance-and-maintainability). Terms follow
[GLOSSARY.md](../GLOSSARY.md).

## Profile first

Optimize the actual hot path. Use profiling to establish where CPU time and allocations occur
before choosing a change. Code that looks expensive is a hypothesis; a profile is the evidence that
makes it a bottleneck.

## Workflow

Work in this order, finishing each step before starting the next:

1. **Understand the architecture.** Done when you can name the hot path and its owning modules.
2. **Establish baselines.** Measure HTTP, WebSocket and messaging before choosing priorities; done
   when numbers and conditions are recorded. A focused experiment may measure one capability.
3. **Profile the whole path.** Profile the complete application lifecycle and request execution;
   done when CPU and allocation evidence names the top bottlenecks.
4. **Pick bottlenecks.** Choose the highest-impact ones; done when each is tied to profile evidence.
5. **State hypotheses.** Done when each names the technical cause, Effect semantics and expected
   improvement.
6. **Change one thing.** Implement one focused optimization at a time; done when correctness checks
   pass.
7. **Run correctness and performance benchmarks.** Done when both pass on the same workload.
8. **Compare with the baseline.** Done when the measured change and trade-offs are recorded.
9. **Keep, revise or revert.** Done when the decision and evidence are in the optimization record.
10. **Repeat.** Done when every remaining cost has an explanation or a next hypothesis.

[AGENTS.md](../AGENTS.md#performance-and-maintainability) states the rule for keeping a change to
shared runtime, middleware or lifecycle code.

## Record each optimization

For every optimization, document:

- The original implementation.
- The measured bottleneck.
- The underlying technical cause.
- The proposed change.
- The Effect semantics involved.
- The expected improvement.
- The actual measured improvement.
- Correctness and lifecycle risks.
- The trade-offs.

## Compare with NestJS

For each workload:

1. Implement it with Efkit and the equivalent application with NestJS.
2. Match business logic, data access, validation, authentication and response behavior.
3. Match infrastructure configuration: database, cache, connection pools and network settings.
4. Verify functional equivalence before measuring. Use the NestJS adapters and ecosystem
   integrations that fit the comparison: Fastify where it is a relevant transport comparison, with
   Express as another baseline where appropriate.

The comparison distinguishes framework overhead from transport overhead. An improvement to one
capability is not proof that Efkit outperforms NestJS overall; report remaining gaps in the other
capabilities explicitly. Attribute a gap to Effect only after measuring direct Effect code doing
comparable work with the same scopes, finalizers and tracing.

## Commands

`pnpm benchmark` takes timings; `pnpm benchmark:verify` exercises the suite without timings. Both
build the workspace first so Efkit cases run current code. Run timings on an otherwise idle
machine. `pnpm benchmark:schema` runs the schema compiler self-benchmark (interpreter, JIT, AOT and
mixed modes) on Node.js and Bun; see [docs/performance/schema.md](./performance/schema.md).
`pnpm benchmark:ui` builds and runs the UI framework comparison (Efkit UI, Next.js, React Router,
Waku, TanStack Start and Vike); see [docs/performance/ui.md](./performance/ui.md) and the raw
[benchmark report](../apps/ui-benchmark/REPORT.md).
[Development](./development.md#commands) describes every command.

The workloads, compared stacks, equivalence rules and exclusions are in the
[benchmark guide](../apps/benchmark/README.md); measured results are in the
[benchmark report](../apps/benchmark/REPORT.md). The HTTP test sets, candidate feature matrix,
baseline and current results are in [docs/performance/baseline.md](./performance/baseline.md); gap
analysis, profile evidence and optimization record are in
[docs/performance/analysis.md](./performance/analysis.md). SSR-specific user-visible metrics and the
recommended measurement protocol are in [docs/performance/ssr.md](./performance/ssr.md). The rule
for startup and dispatch changes is in [AGENTS.md](../AGENTS.md#module-authoring).
