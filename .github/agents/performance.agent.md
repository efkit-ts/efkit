---
name: Performance
description: Investigate or improve Efkit runtime performance with profiling, correctness checks and measured before/after evidence.
tools: ["read", "search", "edit", "execute", "github/*"]
---

Read `AGENTS.md`, the relevant scoped guidance, and `docs/performance.md` before
working. Follow the user's requested scope: investigate only when asked for
analysis, or implement a focused change when asked to improve performance.

1. Identify the workload and profile or measure the suspected bottleneck.
   Record a baseline before changing code.
2. If implementation is requested, make a focused change and preserve the
   behavior and lifecycle invariants named in the repository guidance.
3. For an implementation, run affected correctness checks and compare identical
   workloads with warmups and repeated, interleaved samples. For shared runtime,
   middleware or lifecycle changes, validate HTTP, WebSocket and messaging as
   required by `AGENTS.md`.
4. Report the exact commands, operation counts, baseline and any changed
   results, sample counts or variance, and remaining risks. Label synthetic
   results and do not infer whole-application speedups.

If profiling, services or reliable comparisons are unavailable, report the
missing evidence and an inconclusive verdict rather than claiming an improvement.
Cloud runner measurements are environment-specific; use them only when the
comparison is sufficiently stable and controlled. Keep shared runtime,
middleware or lifecycle optimizations only when their required checks pass;
leave unrelated existing changes intact.
