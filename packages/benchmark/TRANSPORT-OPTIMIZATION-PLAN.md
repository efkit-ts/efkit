# Required transport refactoring plan

Goal: improve HTTP, WebSocket and Messaging dispatch, ultimately beating the faster
NestJS fixture on each affected profile. **All three items are required refactoring,
not experiments.** Implement one item at a time and test before delivery. Measure
performance to assess the implementation, not to decide whether to do the work.

Current measurements are in [REPORT.md](./REPORT.md); workloads and parity rules
are in the [benchmark guide](./README.md#feature-parity). Current execution semantics
are documented in [Event lifecycles](../../docs/request-lifecycles.md).

## Starting point

The 2026-11-21 pass started at `492ec31`; its delivered runtime and report are in
`2106a4b`. These are historical decisions, not a fresh baseline:

| Previous work                                              | Outcome                                                                                                                                                                                                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Committed DI binding fast path                             | Kept; repeatable gains on DI profiles                                                                                                                                                                                                            |
| Keyed EventBus selector                                    | Kept; improved keyed groups, not the predicate-based transport fixture                                                                                                                                                                           |
| Framework-owned child contexts                             | Kept; reduced context-copy overhead                                                                                                                                                                                                              |
| Messaging child dispatch without a second generic wrapper  | Kept; still preserves delivery and message scopes                                                                                                                                                                                                |
| Same child-dispatch optimization in WebSocket              | Kept; still preserves frame and message scopes                                                                                                                                                                                                   |
| Lazy HTTP query URL assembly                               | Not built; Effect routing needs the full URL on every request                                                                                                                                                                                    |
| Structured equality maps and topic trie                    | Standalone prototype only; no public declaration integration                                                                                                                                                                                     |
| Structured string event identities and context restructure | Partially kept 2026-11-22: pattern declarations kept as dynamic-event routing; context renames (`input` removal, `wsclient`, `route`) dropped — pipelines already flatten at bootstrap and renames add a public migration without dispatch gains |
| Compiler-generated handler runners                         | Not attempted; outside this refactoring plan                                                                                                                                                                                                     |

No profile met the faster-Nest milestone. Messaging Middleware was within 0.77%
in the published matrix. Earlier profiles suggest context/lifecycle overhead is
worth investigating; they do not prove that WebSocket is exclusively I/O-bound
or that a particular router will be faster.

## Preparation for each work item

- [ ] Create isolated baseline and candidate worktrees from the same exact state.
      Record the commit, reviewed patch and required untracked files, if any.
      A worktree does not inherit local edits. Keep the baseline unchanged.
- [ ] Read repository and affected package guidance. Use Node.js 24.11+ on 24.x
      or 26+, and pnpm 10.30.3. Record tool versions and host.
- [ ] Run `pnpm install --frozen-lockfile`, `pnpm benchmark:verify` and a fresh
      baseline before editing. Profile separately from timed samples.

## 1. Select-once dispatch, dynamic event patterns and the common payload

**Required refactoring.** Two scoped changes to the event dispatch seam. The
existing `@On` declarations, `@OnStage` registration, lifecycle compilation and
context property names stay as they are.

### Select-once dispatch

Handler selection must return the final runnable pipeline, not an intermediate
action that is re-resolved later.

Why: [event setup](../events/src/events/configure-events.ts) already binds
middleware methods to resolved instances and the [lifecycle compiler](../core/src/runtime/compile-lifecycle.ts)
flattens all populated stages into one precompiled step loop. There is no stage
lookup left to eliminate and no shared handler/stage index to build. The
remaining lookup waste is structural: [dispatchOwnedChild](../events/src/services/event-bus.ts)
selects an `Action`, then re-looks up its route through `#actionEvents` and
`#dispatchRoute` on every dispatch.

- [ ] Make the selector return the prepared execution (compiled route plus
      event identity) so one lookup yields what dispatch runs. Remove the
      per-dispatch `#actionEvents` → `#dispatchRoute` → `#compileRoute` hop;
      compiled routes are prepared once at bootstrap or on first use, never
      rebuilt per dispatch.
- [ ] Preserve exactly-once semantics when two matched candidates are
      ambiguous, priority-gated, prepended or predicate-based: a selector that
      cannot index must still scan in registration order and fail on multiple
      matches. Keep the ordered predicate path for arbitrary `@On` declarations.
- [ ] Keep per-dispatch context, store, scope and metadata creation inside the
      returned execution; binding a pipeline must never cache invocation state
      or results across dispatches.
- [ ] Keep `metadata.eventName` as the resolved routing identity for error
      reporting and tracing; selecting a pipeline does not change event names,
      ownership or failure boundaries.

### Dynamic event patterns

Structured event identities have one retained purpose: **dynamic events** —
declarative parameter/wildcard routing over a single declared dimension, like
path patterns in a router but for events. Today such routing requires a
hand-written predicate; the convention makes it a declaration. This is a
capability, not a lookup optimization, and it is independent of the context
renames that were dropped.

- [x] `@On` accepts **strings only** (decided 2026-11-23): an exact event name
      resolves through the direct map; a string containing `{name}` or `*` is a
      pattern. Predicate functions and the `{eventName}`, `{filter}` and
      `{ method, path }` object forms are removed. HTTP, CLI and gRPC declare
      through their own decorators (`Get`/`Post`/…, `Command`, `Unary`), never
      through an object-accepting `On`; events keeps the only public `On`.
- [x] Event identity is `${namespace}:${event}` (decided 2026-11-23): HTTP
      `get:/users/{user_id}`, CLI `cmd:<name>`, gRPC
      `${package}:${service}.${rpc}`, error routes `error:{code}` with the
      error name as fallback. The namespace segment is a plain identifier —
      patterns live only in the event part — and event names carry no module
      segment.
- [x] Pattern matching compiles to segment **tries** (required 2026-11-23):
      static edges before the parameter child before the wildcard child at
      each position, with backtracking; same-shape declarations are the only
      ambiguity errors. Bare strings are application data, never events —
      routed messages are envelope objects extending the metadata shape.

- [ ] Define an opt-in pattern declaration over one declared routing dimension
      per transport: the decoded WS event name, or for messaging either the
      topic or the decoded event name — declared explicitly, never inferred
      from the payload. Event names are **domain-oriented and carry no
      transport prefix**: selector groups are already transport-scoped and
      `metadata.source` records the transport, so `ws:`/`messaging:` prefixes
      would duplicate a boundary registration already enforces and drift on
      transport moves (`room.{roomId}.join`, `orders.{region}.created`;
      domain namespaces like `chat:` are fine). Define parameter (`{name}`),
      wildcard (`*`) and escaping rules precisely.
- [x] Route on the **full event-name string**, never a decomposed
      `{ module, namespace, eventName }` object: one internalized-string key
      and one `Map.get` beat three nested lookups or a per-dispatch composite
      key allocation, and single-field reads keep V8 inline caches
      monomorphic. Event names carry no module segment: `namespace:`
      prefixes are convention and diagnostics only; only pattern declarations split into segments, and
      fully-static identities stay whole-string exact-map keys.
      (Delivered 2026-11-23: exact literals resolve through one `Map.get`;
      WS and messaging hand the bus the decoded event-name key via
      `eventRoutingKey`, envelopes decode before selection and never fail it.)
- [x] `@On(string)` is a literal event or a `{name}`/`*` pattern; predicate,
      `{ eventName }`, `{ filter }` and `{ method, path }` object forms are
      removed (decided 2026-11-23). Pattern declarations are the only
      opt-in routing form beyond literals.
- [x] Matching precedence mirrors routers: exact keys resolve through a plain

      `Map` first; only pattern declarations match afterward, static segments
      before parameters before wildcards within one dimension. Multiple
      same-tier matches are ambiguity errors; `priority` orders whole tiers,
      and `prepend` keeps registration-order semantics.
      (Delivered 2026-11-23: two-tier `prepareGroup` with priority tiers and
      bootstrap ambiguity checks between overlapping patterns.)

- [x] Extract parameter values once at selection and expose them as a frozen
      `context.params` object on the event context; hooks must never re-parse
      the event key. Named `{name}` segments capture one segment each:
      `message:room.{roomId}.join` matching `message:room.5.join`
      yields `context.params = { roomId: "5" }`. `*` is **anonymous** — it
      matches one segment and captures nothing (`orders.*.created` yields
      `{}`); declare a name (`orders.{region}.created`) to read the value.
      No positional wildcard slots: pattern edits would silently shift them.
      Precedent: find-my-way keys its one trailing catch-all as
      `params["*"]`; it disallows mid-pattern stars entirely. If a trailing
      multi-segment catch-all is ever needed, adopt that convention
      (`*` last, remainder into `params["*"]`) rather than extending the
      mid-pattern star. Unmatched required parameters are selection failures
      with the receiving module's error boundary.
- [ ] Compile pattern declarations once at bootstrap into a two-tier matcher
      per routing dimension: exact literals resolve through the plain `Map`;
      patterns compile to segment matchers (split once on the separator;
      `{name}` captures one segment; `*` matches one segment) held in a
      specificity-ordered flat list — static before parameter before wildcard,
      first match wins, same-specificity double matches are ambiguity errors.
      If a group's pattern count makes the scan measurably hot, upgrade to a
      segment trie (static edges, one parameter node, then wildcard) behind
      the same interface; compiled-regex alternation over all patterns is
      rejected for now. Groups without patterns take no pattern path at all,
      and predicates are never analyzed or converted into patterns.
- [ ] Keep HTTP method/path out of this convention — native uWS registration
      (item 2) owns it. An `http:` namespace is not part of this item.

### Pattern-tier algorithm

Two interchangeable implementations behind one `select(key)` interface; pick
per group by measured pattern count.

**Flat scan — compiled matchers, sorted once at bootstrap:**

```text
Matcher = {
  arity,                     // segment count; integer compare rejects first
  firstStatic?: string,      // first static segment, for fast reject
  segments: [ {s:text} | {p:name} | {w} ... ],
  pipeline                   // prepared execution, bound at bootstrap
}
compile(pattern): split body once on the separator → segments → Matcher
sort: more static segments first; ties by declaration order (stable)
bootstrap ambiguity check: two matchers whose statics never disagree
and whose arity matches can both hit one key → reject at bootstrap
```

```text
select(key):
  1. exact map hit → return                       (previous tier)
  2. n = countSeparator(key)+1                     // no allocation
  3. for m of matchers:
       if m.arity !== n: continue
       if m.firstStatic && !key.contains(m.firstStatic): continue
       walk key by indexOf(sep):                   // zero allocation
         static → startsWith(text, i) && sep-or-end at i+len
         param   → non-empty segment; record (name, i, end) in scratch
         wildcard→ non-empty segment; no capture
       on success → build frozen params from scratch (only allocation),
                    return { pipeline, params }
  4. fall through to no-handler error
```

**Segment trie — same semantics, logarithmic fan-out at scale:** this is a
radix tree over the segment alphabet (each edge one whole segment; shared
segment prefixes collapse into shared nodes). Nodes hold a
static-children map, one `{name}` parameter child and one wildcard child;
terminals hold pipelines. Walk the key segment-by-segment trying static →
parameter → wildcard at each level, with an explicit DFS stack for the
limited backtracking mid-pattern stars require. First terminal wins; that
reproduces the flat scan's specificity order exactly, so tier choice cannot
change which handler runs — only how fast it is found. If profiles ever show
long segments sharing character prefixes, compressing edges to character
radix (find-my-way style) is an internal change behind the same walk.

Both tiers: no key splitting, no closures, no `try/catch`, captures in
scratch until a hit allocates the frozen `params`.

### Matcher performance requirements

The matcher is a hot path; treat speed as an acceptance criterion, not a
byproduct. Numbers below are targets for the selector microbenchmark, with
operation counts reported; re-measure on delivery hardware.

- [ ] Exact tier stays a monomorphic `Map.get` with zero per-dispatch
      allocations, including on misses. Groups with no patterns must never
      touch pattern code.
- [ ] Pattern tier avoids per-dispatch garbage: no splitting the incoming key
      into arrays, no closures, no `try/catch` on the hot path. Precompiled
      matchers hold static segments, parameter/wildcard kinds and a
      first-segment fast-reject; compare segment-by-segment against the raw
      key and allocate the frozen `params` object only on a hit.
- [ ] Budgets (fixture, warmed, median): exact hit/miss ≈ tens of ns; pattern
      hit ≤ ~200 ns and miss ≤ ~100 ns at 512 patterns on the trie tier;
      flat-scan tier within a small factor at ≤ 32 patterns. p99 in the
      transport benchmark must not regress.
- [ ] The trie upgrade triggers on measurement, not speculation: switch tiers
      when the flat scan's miss cost at the group's pattern count exceeds the
      trie's, reusing the same fixture used for the budgets above.

### Common payload contract

`payload` is the one shared context property for application data, with one
semantic on every transport:

- [x] With a configured payload schema, `payload` contains only successfully
      schema-parsed output; parsing failures skip the handler and never publish
      an invalid payload. Without a schema, `payload` is the decoded application
      value without schema parsing. Delivered by `@effex/schema` transport
      subpaths (`@effex/schema/http`, `/ws`, `/messaging`, `/cli`, `/grpc`):
      the root owns pure base declarations (`BasePayload`, `BaseResponse`,
      `parsePayload`); each subpath composes `UseMiddleware` with its own
      transport middleware. Transports have no `@effex/schema` runtime
      dependency; schema declares the transports as optional peers.
- [x] Publish WS and messaging application data through `payload` under this
      contract. Existing transport context properties (`message`, `record`,
      `rawMessage`, `request`) keep their current names and raw values; this
      plan does not rename or remove them.
- [x] HTTP already implements this contract through its declared payload
      locations; do not add implicit body parsing or change declared-location
      behavior. `@effex/schema/http` also delivers plain-data responses:
      `@Response(status, Model)` handlers return data and the serialization
      middleware validates, serializes and sets the status; native
      `HttpServerResponse` results pass through.

**Acceptance:** one selection per dispatch reaches the executed lifecycle with
no intermediate re-lookup; `payload` follows the contract above; dynamic
event patterns resolve parameters once with router-like precedence while
literal, exact and predicate declarations behave exactly as today; and the
matcher meets its performance budgets above with operation counts recorded.
Focused tests cover ambiguous/priority groups, predicate-only groups, pattern
hits/misses/captures, schema-parsed and schema-less payloads, and parsing
failures that skip the handler; the existing nested-scope audit stays unchanged.
Measure dispatch throughput/p99 and resolve regressions; this item is required
regardless of the gain size.

## 2. Native uWS method/path registration

Current HTTP routing is `app.any("/*") -> Effect HttpRouter -> prepared lifecycle`.
[registerHandlers](../http/src/routing/register-handlers.ts) registers Effect
routes; the [uWS layer](../http-uws/src/server/layer.ts) installs the catch-all.

- [x] Implement native `app.get("/users", preparedDispatch)`,
      `app.get("/users/:user_id", preparedDispatch)` and
      `app.post("/users", preparedDispatch)` for supported route shapes.
      Register prebound Effect lifecycle adapters, **not** raw `Handler.handle`.
      Matched native routes must skip the second Effect router lookup.
      Delivered: `registerHandlers` returns one prebound adapter per supported
      route; the uWS layer binds them with `app.<method>(path)` and executes
      the prepared lifecycle directly.
- [x] Design a declared public seam between HTTP route composition and the uWS
      adapter. Keep ordinary Effect HTTP applications and other adapters working;
      core must not gain an HTTP server or a separate execution engine.
      Delivered: the composition serves `NativeHttpRoutes` (a context service
      of prepared route adapters) alongside the composed effect; the adapter
      reads it optionally at serve time. http-uws declares `@effex/http` as an
      optional peer. Plain Effect applications publish nothing and keep the
      composed router path unchanged.
- [x] Snapshot native path parameters, URL/query, headers and other borrowed
      request data before the native callback returns. Preserve prefix-sliced
      views, `url`/`originalUrl`, parameter decoding, method/case/trailing-slash
      semantics, HEAD/OPTIONS, precedence and request-wide policy on misses.
      Do not rebuild routing metadata per request.
      Delivered: params/query are snapshotted synchronously in the uWS
      callback (percent-decoded, query as single-value-or-array record,
      matching the router's ParsedSearchParams convention) and provided as
      `RouteContext`/`ParsedSearchParams` services; the Exchange already
      snapshots method/url/headers at construction.
- [x] Preserve manual/static routes, WebSocket upgrades, CORS/rate limiting,
      middleware and error ownership. Retain an explicit fallback for unsupported
      route shapes; prove it cannot shadow native routes or execute a handler twice.
      Keep readiness, abort interruption, streaming/backpressure and cleanup.
      Delivered: every native route runs the same request-wide pipeline
      (rate limit, CORS, readiness, request policy, error handling) with the
      prebound dispatch replacing only the router lookup; wildcards, manual and
      static routes stay on the catch-all; uWS prefers concrete patterns, so a
      request executes exactly once; failures render through the platform
      cause-to-response mapping and the app's error events.
- [ ] Compare native registration with the current router at 1, 32 and 512
      static/parameter routes. Run HTTP Bare, Middleware and DI against both Nest
      fixtures without changing the published workloads. (Benchmark measurement
      remains open; the mechanism is delivered and covered by
      http-uws/test/native-routes.test.ts.)

**Acceptance:** supported routes register directly with native uWS methods and
execute prepared Effect lifecycles without a second router lookup. Routing,
middleware, error behavior and transport safety remain equivalent; verify fallback
behavior and report performance without making implementation conditional on a gain.

## 3. Flatten WebSocket and messaging nested events

Today a delivery/frame event contains a child message event. Implement one scoped
application event per inbound record/frame, starting with messaging, then WS:

```text
ready -> admit operation
  -> codec.decode [transport boundary, when needed]
  -> derive metadata.eventName / select handler
  -> receive [policy hooks, not codec decoding]
  -> validate [parse configured schema, then assign payload per item 1]
  -> handle
  -> result [when configured]
  -> codec.encode [WS reply only; transport boundary, not a stage hook]
  -> close processing scope
  -> protected messaging commit / WS reply write
  -> complete
```

- [x] Bind codecs and dispatch plans at consumer or connection setup; keep
      decode/encode separate from `receive`, `validate` and `result` registration.
      Decode before matching, then run the selected owner's receive/validate/result
      hooks. Select-once (item 1) supplies the prepared pipeline; publish
      application data through the common `payload` contract.
      Delivered: `dispatchMessage` and `prepareFrameDispatch` decode as a
      transport boundary (plain Effect, not a stage hook), derive the routing
      key, then dispatch through `bus.dispatchMessageContextEffect` which runs
      the selected lifecycle's validate/handle/result stages.
- [x] Use one EventBus admission, context, invocation ID, store and processing
      scope on one Effect fiber; reuse core invocation normalization. The admitted
      operation tracks codec/matching work as well as the selected lifecycle so
      stop/drain and cancellation cannot lose pre-selection work. No extra child
      event or fiber is needed just to decode.
      Delivered: one `#runRoute` admission per record/frame — one metadata
      object (invocation ID, eventName of the selected declaration), one store,
      one scope, one fiber. Sync codec work cannot be interrupted, so stop/drain
      cannot lose pre-selection work.
- [x] Preserve original decoded matcher input during compatibility migration,
      envelope/schema validation and raw record/frame data. Publish successful
      schema output as `payload` per item 1; never overwrite raw transport
      values (`rawMessage`, `record`) or routing metadata. Without a payload
      schema, `payload` is the decoded application value.
- [x] Treat removal of the transport parent context as an **observable topology
      change**, not a transparent optimization. Document the replacement context
      fields and metadata; retain any genuine enclosing application event as
      `context.parent`. Do not fabricate a second parent scope for parity.
      Migrate the existing nested APIs and their dependent call sites explicitly;
      document the changed context and resource-lifetime contract.
      Delivered: `context.parent` is now always undefined on WS/messaging event
      contexts; correlation/causation IDs no longer chain from a delivery
      invocation (there is none). Tests migrated: messaging delivery.test,
      ws connection.test, kafka.test — single scope with one set of finalizers;
      failure reporting steps are `message.decode`/`message.dispatch` (messaging)
      and `ws.decode`/`ws.dispatch`/`ws.encode` (WS).
- [ ] Keep configured result middleware and reply-producing handlers. Messaging
      consumption has no implicit reply; undefined WS results still mean no
      reply. WS reply encoding is separate transport work after result processing
      and before processing-scope cleanup, with the native write only after cleanup
      succeeds. Codec separation must not weaken encode-error reporting or cleanup.
- [ ] Define `commit` as a protected transport completion boundary, **not** a
      reorderable middleware hook. Kafka commits only after all processing and
      finalizers succeed. WS writes an existing reply or an explicitly specified
      protocol acknowledgement; add no automatic ACK, retry or publication.
- [ ] Preserve stop/drain, cancellation, exactly-once cleanup and reporting of
      original decode/select/validate/handle/result/encode/cleanup/commit failures.
      A commit/write failure must never rerun business work. Keep connection
      lifetime separate from frame processing, per-connection ordering, frame
      limits and backpressure.
- [ ] Build a separately labelled flat-topology fixture using the same payload,
      hooks and logical work. The existing parity audit requires nested contexts,
      so leave it intact and report topology changes separately. Measure nested
      versus flat execution and both Nest fixtures; do not claim scope parity
      or attribute all gains to lookup optimization.

**Acceptance:** one admitted operation and one processing event per frame/delivery,
with the shared context contract, separate transport codecs and protected completion.
Verify cleanup, cancellation, reporting and ordering, and document the intentional
topology migration. Performance measurements assess the delivered flat lifecycle;
they do not make flattening optional.

## Verification and delivery

For every runtime candidate, start with affected tests and type-checking. Before
delivery run:

```sh
pnpm exec vitest run packages/app/test packages/core/test packages/compiler/test packages/events/test packages/messaging/test packages/messaging-kafka/test packages/ws/test packages/http/test packages/http-uws/test
pnpm check
pnpm benchmark:verify
```

- Build baseline and candidate in their own checkouts with `pnpm build` and
  `pnpm --filter @effex/benchmark build`. Save the report before `pnpm benchmark`
  overwrites it. Keep published workloads unchanged; label new fixtures separately.
- Use the existing worker/client/sampler: fresh worker per sample, both preflight
  audits, 8 closed-loop lanes, identical warm-up/measurement windows (e.g.
  750 ms / 1.5 s), and rotating order across at least 7 rounds.
- Record commands, revisions, per-round operation counts, median/range, p50/p99,
  failures and implementation findings in the report. For changed topology, record
  the changed audit contract explicitly.
- All three items must meet their structural, behavioral and migration acceptance
  criteria. Record performance and resolve regressions; completion is not
  conditional on a speedup. Beating the faster Nest median
  and winning at least 5/7 same-round comparisons is the per-profile milestone,
  not permission to weaken correctness.
- Update this plan after each work item. Preserve unsuccessful findings so they
  are not repeated; do not combine unverified implementations or start compiler work
  merely because the previous list included it.
