# Performance changes

> For agents and contributors who change runtime code for speed. Kind: guide.

This guide covers one performance change end to end: profile, baseline, change, measure, record
and compare. The rules that bound it are in
[AGENTS.md](../AGENTS.md#performance-and-maintainability). Terms follow
[GLOSSARY.md](../GLOSSARY.md).

## Profile first

Optimize the actual hot path. Use profiling to establish where CPU time and allocations occur
before you choose a change. Code that looks expensive is a hypothesis. A profile is the evidence
that makes it a bottleneck.

## Workflow

Work in this order.

1. Understand the existing architecture.
2. Establish baseline benchmarks.
3. Profile the complete application lifecycle and request execution.
4. Identify the highest-impact bottlenecks.
5. Form explicit optimization hypotheses.
6. Implement one focused optimization at a time.
7. Run correctness and performance benchmarks.
8. Compare results against the baseline.
9. Keep, revise or revert the optimization.
10. Repeat until the remaining overhead is understood.

### Baselines across HTTP, WebSocket and messaging

Establish baselines for all three capabilities before choosing optimization priorities. A focused
experiment may measure one capability.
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

1. Implement it with Efkit.
2. Implement the equivalent application with NestJS.
3. Match business logic, data access, validation, authentication and response behavior.
4. Match infrastructure configuration, including database, cache, connection pools and network
   settings.
5. Verify functional equivalence before measuring performance. Use the NestJS adapters and
   ecosystem integrations that fit the comparison: Fastify where it is a relevant transport
   comparison, with Express as another baseline where appropriate.

The comparison distinguishes framework overhead from transport overhead. An improvement to one
capability is not proof that Efkit outperforms NestJS overall. Report remaining gaps in the other
capabilities explicitly. Attribute a gap to Effect only after measuring direct Effect code doing
comparable work, with the same scopes, finalizers and tracing.

## Commands

`pnpm benchmark` takes timings. `pnpm benchmark:verify` only exercises the suite.
[Development](./development.md#commands) says what each one does. Both build the workspace first, so
the Efkit cases run current code. Run timings on an otherwise idle machine.

The workloads, the compared stacks, the equivalence rules between them and what the suite leaves
out are in the [benchmark guide](../apps/benchmark/README.md). Measured results are in the
[benchmark report](../apps/benchmark/REPORT.md). The rule for startup and dispatch changes is in
[AGENTS.md](../AGENTS.md#module-authoring).
