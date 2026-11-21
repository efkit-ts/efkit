# Transport optimization todo list

Goal: beat the faster NestJS fixture on every profile these changes touch — HTTP, WebSocket and Messaging. Each item lists the transports it affects; measure each change on those transports against both Nest fixtures in the same run. Baselines and detail live in the [report](./REPORT.md#median-throughput-at-a-glance) and [benchmark guide](./README.md#feature-parity). Do not change the fixtures or the workloads.

## Start in an isolated worktree

- [ ] Bring over the exact starting state. Start from a commit that contains this plan, the intended runtime changes, and the benchmark fixtures, or apply a reviewed patch to the same base commit. `git diff --binary HEAD` includes staged and unstaged tracked changes; include any required untracked files separately. Check the patch with `git apply --check` before applying it. A fresh worktree at the base commit does not inherit local edits.
- [ ] From the isolated repo root, read the [repository guidelines](../../AGENTS.md) and the relevant package guidelines. Use Node.js 24.11+ on 24.x or Node.js 26+, and pnpm 10.30.3. Run `pnpm install --frozen-lockfile` and `pnpm benchmark:verify` before editing. Record the base commit, any applied patch, tool versions, and host. Keep an unchanged checkout of that same starting state for A/B comparisons.

## Do

All transports (HTTP, WebSocket, Messaging):

- [ ] Capture a fresh baseline against both Nest fixtures before testing candidates. Profile warmed cases (e.g. HTTP Bare, Messaging Bare/Middleware) separately from timed samples. Use the existing report for context, not as the before build.
- [ ] DI lookup fast path — return committed symbol/class bindings directly in [resolveProvider](../core/src/services/effect-runtime-session.ts), leaving alias keys and native Layer lookups on the existing path. Preserve shutdown checks, module visibility, dynamic registration. Use a separate 0-vs-128-lookup control on HTTP and Messaging: keep the same providers and six hooks in both runs, and test Effex and both Nest fixtures.
- [ ] Prepare a shared [EventBus selector](../events/src/services/event-bus.ts) per handler group at bootstrap — reuse `Map` lookups for exact text, symbols, and constructor identity, and index `{ eventName }` when the incoming event provides a stable key. Resolve exact-key hits and misses without scanning the group when only keyed rules apply. For mixed groups, preserve priority, `prepend`, registration order, predicate errors, and ambiguous matches. Keep ordered evaluation where getters, proxies, or mutation make early lookup unsafe.
- [ ] Prototype structured selectors for generic events, WebSocket, and messaging — use nested maps for declared equality fields (e.g. `domain` then `type`). Test a segment trie when the workload needs prefix or wildcard topics (e.g. `orders.*.created`). Use the declared key or segments to narrow candidates before running any remaining predicate. Compare exact hits, misses, and mixed groups against the current selector in a separate fixture as the handler count grows.

HTTP:

- [ ] Lazy query-string assembly — snapshot `getQuery()` while the native request is valid, then test deferring the URL join in the [uWS Exchange](../http-uws/src/server/exchange.ts) until the full URL is needed. Preserve `url`/`originalUrl` and prefix-sliced views. Measure on HTTP Bare; the router may need the full URL on every request.

Messaging (then WebSocket):

- [ ] Owned child contexts — reuse the existing owned-context path ([EventBus](../events/src/services/event-bus.ts)) for fresh framework-supplied context objects in messaging and WS message dispatch; keep descriptor-copy semantics for caller-supplied contexts. Verify parent link, inherited fields, and store isolation; measure alone.
- [ ] One admission per delivery — prepare envelope steps at consumer/connection setup ([dispatchMessage](../messaging/src/events/dispatch-message.ts), [prepareFrameDispatch](../ws/src/events/prepare-frame-dispatch.ts)); prototype `ready → admit → decode → select → validate → handle → result → cleanup` on one Effect fiber, reusing the core lifecycle executor and EventBus admission/matching/error reporting. Remove the redundant outer generic-dispatch bookkeeping only — keep both observable scopes, `context.parent`, and stop/drain boundaries. HTTP is already fused this way; match its shape.

WebSocket (after a messaging win):

- [ ] Transfer the verified win — bind codec and dispatch plan at connection setup ([dispatchConnection](../ws/src/events/dispatch-connection.ts)); keep message cleanup before encoding and frame cleanup before the socket write. Same WS workload first; profile the queue-to-fiber handoff only if the remaining gap warrants it.

Compiler (only after a runtime prototype wins):

- [ ] Resolve static handler targets at build time — use [compiler](../compiler/AGENTS.md) symbol analysis to identify each statically known `@On` handler class and its `handle` entry point. Emit literal match keys, declared route and stage metadata, constructor factories, and an executable runner factory for each supported handler, not just a manifest. Precompile fixed calls and sequences against slots for the actual handler and hooks. Preserve class and symbol identity; defer references only when early reads are unsafe.
- [ ] Bind live instances at bootstrap — select the generated entries the app registers, apply middleware replacements and ordering, resolve the actual handler and middleware instances through Effect DI, and bind their effective methods once. Fill the runner's slots and link the final route prefixes and selector entries before readiness. Install one Effect-returning action per handler through the existing lifecycle. Use the runtime path for declarations or pipeline shapes the compiler cannot prove. Verify missing dependencies fail at bootstrap and the first dispatch needs no handler discovery or singleton linking.

## Preserve in every change

- Per-layer invocation ID, timestamp, store, resource scope, correlation/causation; real `context.parent`; no caching of invocation state or results.
- Hook order, result transformation, sync/Promise/Effect/generator returns, lifecycle tracing.
- Readiness gating, stop/drain, cancellation, exactly-once cleanup before completion; decode/dispatch failures reported once with original error and stage; no retries, no acknowledging failed deliveries.
- Raw record/frame data, envelope validation, unmatched/ambiguous handling, `undefined` → no reply, frame size limit, per-connection ordering, backpressure.

## Verify

```sh
pnpm exec vitest run packages/app/test packages/core/test packages/compiler/test packages/events/test packages/messaging/test packages/messaging-kafka/test packages/ws/test packages/http/test packages/http-uws/test
pnpm check
pnpm benchmark:verify
```

- [ ] Test one change at a time. Build the baseline and candidate in their own checkouts with `pnpm build` and `pnpm --filter @effex/benchmark build`. The [runner](./suite/run.ts) runs the full matrix; `pnpm benchmark` overwrites [REPORT.md](./REPORT.md), so save the existing report first. For focused A/B timings, use a local driver around the existing [worker](./suite/worker.ts), [client](./suite/client.ts), and [sampler](./suite/sampling.ts).
- [ ] Compare before, after, and both Nest fixtures in the same run. Use a fresh worker per sample, both preflight audits, 8 closed-loop lanes, and identical warm-up and measurement windows (e.g. 750 ms / 1.5 s). Rotate order across at least 7 rounds. Record commands, per-round operation counts, throughput median/range, p50/p99, and the decision for each change in the report.
- [ ] Retain a change only after the relevant tests and audits pass, the gain over the before build repeats, and p99 does not consistently worsen. Beating the faster Nest median and winning at least 5 of 7 same-round comparisons is the per-profile milestone. Record failed experiments and unmet milestones so the next session can resume without repeating them.
