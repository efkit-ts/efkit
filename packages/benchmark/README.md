# Effex benchmarks

This private development package measures synthetic workloads using Vitest's
existing Tinybench-based runner. It does not add a runtime dependency.

```sh
pnpm benchmark
pnpm benchmark core
pnpm benchmark http-ws -t WebSocket
pnpm benchmark execution
pnpm benchmark context
pnpm benchmark lifecycle
pnpm --filter @effex/benchmark compare:nestjs
npm run report
```

Each regular benchmark run writes a timestamped JSON report to
`packages/benchmark/results/` and prints its path. `npm run report`, from the
workspace root or this package, reads all JSON reports in that directory and
builds `results/index.html`. Open it in a browser to switch between runs using
timestamp tabs, newest first. Rebuild the page after adding or removing reports;
running benchmarks does not update it. Filtered runs appear as separate tabs.
The directory is gitignored. Timestamps are UTC, and a process ID prevents
collisions between concurrent runs.

The runner always sets `EFFEX_TRACE_TIMING=0` in the benchmark subprocess, even
when the invoking shell enables timing traces. Per-stage/function duration logs
and their timing clocks are excluded from sampling. Regular framework span
semantics remain enabled, so comparisons do not remove tracing behavior only
from one framework. To inspect timing logs, run the application separately with
`EFFEX_TRACE_TIMING=1` and a `Debug` minimum log level.

Each tab compares its workloads with the immediately older JSON report. Change
columns show signed percentages for throughput, mean latency and P99 latency:
green means better, red means worse, and hovering reveals the previous value.
Matching uses file, test, benchmark group and workload names, independent of row
order. `New` marks workloads absent from that report, including filtered runs;
comparisons do not skip back to an older matching run. Missing metrics, zero
baselines and the oldest run display a dash. Percentages are rounded to two
decimal places and do not establish statistical significance.

The suite runs files serially. Each measurement has at least 100 ms of warmup,
250 ms of sampling and 10 measured iterations. The verbose report shows
operations per second, latency statistics, uncertainty and sample count. One
operation is one invocation of the named workload; visibility lookup performs
three checks. Startup measurements include shutdown; dynamic DI registration
also includes startup and shutdown. Parsing measurements construct a fresh
request, and Effect/Promise measurements include their host boundary.
Event dispatch fixtures return a numeric input payload. Observer middleware is
intentionally a no-op, isolating dispatch and hook invocation overhead.

Workloads cover:

- Metadata reads, writes and snapshots; module configuration, mixed-visibility
  composition and a 21-module chain; singleton reads and module-scoped DI.
- Dynamic provider registration and application startup/shutdown; lifecycle
  stages and hooks; event/middleware registration and dispatch.
- HTTP routing, JSON/form parsing and validation; WebSocket codecs and
  request/reply; messaging codec, publication and consumption.
- Runtime-only Effect/RxJS controls for a synchronous value and equivalent
  before-handler-after work with a fresh store and resource cleanup.
- One compiled lifecycle against 0, 18 and 120 unused inherited services,
  measuring execution and its Promise boundary, not bootstrap or compilation.
- Isolated prepared traces and compiled lifecycle plans with captured values,
  multiple hooks, returned Effects and Promises; all include the host Promise
  boundary and exclude compilation/startup.

The runtime controls use native Effect and RxJS primitives, not Effex or NestJS.
Both include a Promise-facing completion boundary and validate matching results
and completed cleanup before sampling. They run four alternating-order rounds
with 250 ms warmup, 500 ms sampling and at least 10 samples per row. These are
success-path controls, not proofs of identical cancellation, tracing or DI
semantics, and their differences cannot be attributed to whole-framework costs.

HTTP and WebSocket round trips use an ephemeral loopback uWebSockets server;
messaging uses an in-memory adapter. These are not network, broker, TLS or
whole-application throughput benchmarks. Setup checks the exercised routes,
visibility and dispatch before sampling and releases the server and applications
afterward. No external service is required.

Results depend on hardware, Node, background load and the Vitest source module
runner. Vitest may warn about export-getter overhead; do not treat these
microbenchmarks as production latency. For comparisons, use identical workloads
and environments, repeat runs in interleaved baseline/change order, and report
the operation and sample counts along with the observed variation. Do not
compare different workloads as if one were a faster implementation of another.

## Effex vs NestJS

```sh
pnpm --filter @effex/benchmark compare:nestjs
```

### HTTP POST with and without validation

```sh
pnpm benchmark packages/benchmark/bench/http-validation.bench.ts
```

All six configurations echo the path parameters, query parameters and parsed
JSON body from `POST /orders/42?view=brief` with `{"name":"Ada","count":2}`.
With validation off they still extract and return all three inputs. With it on,
Effex uses `@Payload` with Effect Schema; NestJS uses `ValidationPipe`
(`transform: true`, `whitelist: true`) with `class-validator` 0.14.2 and
`class-transformer` 0.5.1. Both require a digits-only path ID, a `brief` or
`full` query view, a nonempty string name and an integer count from 1 to 100.
Setup checks a valid echo and five invalid inputs per configuration: the invalid
inputs must return 400 with validation on and 200 with it off. Only successful
requests are timed.

Node 24.17.0, loopback keep-alive, one outstanding request, timing logs off.
Values are end-to-end means (µs), weighting each of 18 rotated rounds equally
across three fresh runs; 842,792 measured requests in total, warmup excluded.

| Stack            | Validation off | Validation on | Added latency |
| ---------------- | -------------: | ------------: | ------------: |
| Effex / uWS      |           72.0 |          76.0 |          +4.0 |
| NestJS / Fastify |           53.9 |          62.6 |          +8.7 |
| NestJS / Express |           59.0 |          67.2 |          +8.2 |

Validation added less latency on Effex in these runs, but NestJS was faster
end to end in both modes. The differences include each framework's validation
pipeline and DTO handling, not just validator CPU time.

### Bodyless GET: routing versus event dispatch

The `GET text stack controls` benchmark includes bare uWS, Effect `HttpServer`,
Effect `HttpRouter`, a manual Effex endpoint and a decorated Effex handler.
All return `200` and `ok` without a body parser or schema. The manual endpoint
runs through the Effex host, readiness check, router and response writer, but
does not dispatch an event. It is an attribution control, not a substitute for
a handler that needs event middleware, scoped resources or drain semantics.

```sh
pnpm benchmark packages/benchmark/bench/http-ws.bench.ts -t 'GET text stack controls'
```

In a separate compiled, single-connection loopback run (Node 24.17.0), the
keep-alive client ran in a worker so its CPU was excluded from server-thread
CPU. These are medians of six rotated batch means, 21,000 measured GETs per
stack after warmup. Timing logs were off; normal spans remained on.

| GET returning `ok`       | Round trip (µs) | Server CPU/request (µs) |
| ------------------------ | --------------: | ----------------------: |
| Bare uWS                 |           37.08 |                   10.01 |
| Effect HttpServer on uWS |           46.79 |                   19.19 |
| Effect HttpRouter on uWS |           49.46 |                   20.11 |
| Manual Effex endpoint    |           50.60 |                   21.18 |
| Decorated Effex handler  |           55.60 |                   28.18 |
| NestJS/Fastify           |           46.00 |                   21.30 |

Manual to decorated added about 7 µs of server CPU. In a separate diagnostic
only, omitting the dispatch, lifecycle and populated stage span wrappers while
retaining the handler and stage bindings reduced median CPU from 27.27 to
24.83 µs (eight alternating pairs, 32,000 GETs per variant). Thus spans and
their context handling account for part, not all, of the dispatch cost. This
changes observable tracing and is **not** a production optimization. Increasing
Effect context overlay depth from its default to 24 did not improve decorated
GET CPU in the tested configuration; neither experiment changes runtime defaults.

“Decorated” describes how the route was registered, not work done per request.
Both frameworks bind handlers at startup. To locate the difference, a separate
diagnostic placed monotonic timestamps in their already-matched route callbacks
on 3,000 warmed `GET /health` requests per stack. Median elapsed time from route
entry to the user method was **7.88 µs on Effex versus 0.29 µs on Nest/Fastify**.
From the captured result to returning it for the HTTP response, the medians
were **1.58 versus 1.75 µs**. These instrumented intervals exclude routing and
socket I/O and are not additive to the round-trip means above.

On this static Nest controller, no guard, pipe or interceptor runs, and the
empty interceptor list calls the bound method without creating an RxJS chain.
Effex enters dispatch, lifecycle and handler-stage spans and a fresh event
scope before invoking the bound method. On the Effex side, the intervals for
entering dispatch, entering the scoped lifecycle, and reaching the hook from
the prepared context were respectively 2.13, 2.42 and 2.13 µs. Creating the
UUID/timestamp metadata and adding the pending entry was 0.50 µs. These are
intervals around groups of operations, not isolated costs of individual spans.

The orders POST corroborated this with timing logs off. In nine rotated rounds
(16,200 requests per configuration, client on a worker), manual Effex JSON echo
used **29.36 µs** of server CPU versus **36.61 µs** through the event bus with
the same routing, body read, JSON parse and response. For the decorated route,
using the parsed object instead of reading text and echoing the known fixture
added **0.75 µs**, and enabling path/query/body validation added **3.36 µs**.
These are control differences for this small payload, not general parser costs.

### Handler-only lifecycle fast path

When exactly one stage has hooks, Effex can run that compiled stage without
walking the surrounding empty stages. It checks the current fiber on each run:
debug logging or an enabled custom tracer still sees the complete stage
sequence. The populated stage keeps its span, invocation scope and cleanup.

On `GET /health`, matched-route-to-handler medians fell from 5.88 to 5.52 µs
and from 5.96 to 5.61 µs in two fresh processes. The candidate reached the
handler sooner in all 20 paired rounds (70,000 measured GETs per version).
Separate runs without timing probes put server CPU at 27.65 → 27.44,
27.60 → 26.88 and 28.02 → 27.29 µs/request (105,000 GETs per version).
Middleware GET and validated POST controls showed no consistent change.
Round-trip GET latency did not improve consistently either; the demonstrated
gain is in dispatch, not a whole-stack speedup.

The `compiled lifecycle / handler only / three empty HTTP stages` case in
`pnpm benchmark packages/benchmark/bench/lifecycle.bench.ts` exercises this
shape without the network.

For the same HTTP handlers and middleware with NestJS/Express instead of
NestJS/Fastify, run `pnpm --filter @effex/benchmark compare:express`. It adds a
separately labelled HTTP-only run to the same history; it does not replace the
Fastify reference. Express ETags and X-Powered-By are disabled.

For compiled HTTP throughput, run `pnpm build` then
`pnpm --filter @effex/benchmark compare:load`. This runs all three stacks on
ephemeral loopback listeners and prints one JSON record per sample. A separate
load-generator thread runs 32 keep-alive connections, one outstanding request
per connection, with 500 ms warmup and 1,500 ms sampling. Every response is read
in full and checked; an error or incomplete middleware cleanup fails the run.
GET text and POST JSON echo run both with and without matched middleware. Stack
order rotates over three rounds. RPS is completed requests divided by elapsed
wall time; p50/p95/p99 are individual request latencies, not batch durations.
CPU is **server main-thread** CPU time per completed request, excluding the
client thread (not whole-process CPU). This is closed-loop load without
pipelining, not an open-loop overload test.

The single-client comparisons run only `bench/nestjs.bench.ts`, write a timestamped JSON report
under `results/nestjs/`, and builds the separate `results/nestjs/index.html`
comparison history. The overview groups latency rows into **HTTP**, **WebSocket**
and **Messaging**, including publication and consumption as separate workloads.
It defaults to the latest passing run covering all three capabilities. The run
selector labels partial runs (such as HTTP-only Express comparisons); missing
capabilities are shown as not measured, never filled with older results. Expand
**Individual rounds** for throughput, p99, sample counts and uncertainty, or
open **Raw JSON** for the original measurements. The regular `pnpm benchmark`
suite excludes this comparison, and `npm run report` keeps rebuilding only the
regular `results/index.html` history.

To rebuild the comparison page without running benchmarks:

```sh
pnpm --filter @effex/benchmark report --compare-nestjs
```

NestJS dependencies are pinned in this private benchmark package only.

- **HTTP:** Effex/uWebSockets vs NestJS/Fastify, using identical GET text and POST
  JSON echo requests. Both return status 200 and the same bodies; neither JSON
  echo validates a schema. The client uses `node:http` with one keep-alive
  connection per endpoint on both stacks, reads the full UTF-8 response body,
  rejects non-200 or truncated responses, and enforces a 10-second operation
  deadline. POST requests have identical JSON bytes and content lengths.
- **WebSocket:** Effex/uWebSockets vs NestJS's lightweight `ws` adapter, using
  identical JSON ping/pong frames. No Socket.IO protocol is involved.
- **Messaging:** Effex `MessagingClient` vs NestJS `ClientProxy.emit` with
  benchmark-only in-memory sinks, and Effex consumption vs a NestJS custom
  `Server` transport invoking registered `EventPattern` handlers. Publication
  serializes and records JSON but does not deliver it. Consumption starts from
  identical UTF-8 bytes, decodes JSON and waits for one handler to finish.
  These measure client/dispatch overhead, not broker throughput or durable
  delivery. The publish and consume operations are intentionally separate.

Fastify and `ws` are performance-oriented NestJS choices, not a claim that one
configuration is universally fastest. NestJS's decorator factories are applied
explicitly in its isolated fixture; Effex keeps standard decorators and its
existing compiler. NestJS loads its own required reflection support; this does
not change Effex's decorator configuration or runtime dependencies.

The five workload categories are retained. Current HTTP names explicitly include
`node:http keep-alive`; older runs used global `fetch`. Node 24.17's fetch
implementation can wait on an idle-socket validation timer before sending the
next sequential request, including requests to uWebSockets. This is a client
effect, not a change to the Effex server transport. The comparison history labels
historical fetch runs separately; do not compare their HTTP timings directly
with current-client results.

Four additional rows per round are labelled **matched middleware**: HTTP GET, HTTP POST, WebSocket
ping/pong and message consumption. Effex uses ordinary before/after event
middleware; NestJS uses its native global interceptor pipeline, inherited by the
microservice. Both execute the same shared probe:

- Read immutable UUID/timestamp invocation metadata.
- Store a fresh invocation resource in a per-invocation store.
- Run an after hook that reads and updates that resource.
- Release the resource when the invocation finishes.

Effex supplies its existing metadata/store and scoped finalizer. The NestJS
interceptor creates equivalent metadata and a `Map`, with RxJS finalization for
cleanup. Setup checks before/after/release counts and zero active resources after
each HTTP, WebSocket and messaging operation. NestJS consumption waits for its
native processing-end hook, including interceptor Observable completion.
Publication does not dispatch a handler, so it has no duplicate middleware row.
This profile matches the stated middleware work, not every framework tracing,
retry or cancellation semantic. No artificial delays or extra work are added
only to NestJS. Both frameworks' bootstrap remains outside the measurements.

Setup verifies both stacks' HTTP bodies, JSON WebSocket replies, serialized
publications and completed message handling before sampling. Both loggers are
disabled, listeners bind ephemeral ports on `127.0.0.1`, and teardown closes
clients, servers and application scopes even after a failed setup.
Each workload runs four paired rounds, alternating Effex-first and NestJS-first,
with at least 250 ms warmup, 500 ms sampling and 10 measured iterations per row.
The report includes the actual measured sample count; warmup operations are not
included in that count.

HTTP operations include reading the response body. HTTP and WebSocket use
persistent connections with one outstanding request at a time, and include the
same client-side work. Setup, startup and shutdown are excluded. Both stacks run
in the same process under Vitest's source module runner, so background load, JIT,
GC and source export getters can affect results. Different transports mean these
are stack comparisons, not isolated framework overhead. Do not extrapolate
single-client loopback latency or in-memory messaging rates to production
throughput. The summary shows each framework's median of round mean latencies
in microseconds, using only same-workload rounds with valid values on both
sides and a positive NestJS baseline. **Effex vs NestJS** is the percentage
difference between those medians; lower latency is better. In the round details,
each Effex row is compared with NestJS for that same round, using
`(Effex - NestJS) / NestJS * 100`.
Higher throughput and lower mean/P99 latency mean Effex is faster; percentages
are green for faster and red for slower. NestJS rows are marked **Baseline**.
Missing or zero baselines display a dash. The run selector never
change the baseline to a previous run. This applies only to the comparison
report; the regular local report retains its **Change vs prev** behavior.

### What executes in an HTTP sample

- **Bootstrap (not timed):** decorators populate module metadata.
  `prepareApplication` snapshots settings and forks the registry; each acquisition
  creates a fresh application runtime and scope. Configure resolves the module
  graph and provider plans. Init/start/ready acquire services, bind handlers and
  middleware to event routes, and start capability work. HTTP registers the
  routes on Effect's router; the uWS layer owns the listener. The installed
  handler captures the serving context. Requests wait for application readiness.
- **Dispatch (timed):** the native callback snapshots the borrowed request and
  starts an Effect fiber with the request service. `HttpEffect.toHandled` owns
  the HTTP scope, error conversion and response handling. The router selects a
  route; the event bus tracks the pending dispatch and invokes the precompiled
  before/handle/after pipeline in the same fiber. Each invocation gets its own
  metadata, store and lifecycle scope. Event finalizers run before the result is
  handed back to HTTP. The adapter writes the response with native backpressure.
  The client reads the complete body before issuing its next request.
- **Completion and shutdown:** ending the request closes its scope (including
  stream ownership where applicable). A disconnect interrupts the request fiber;
  finalization closes the exchange. Application stop/drain runs in reverse module
  order, drains in-flight work and disposes resources before reaching closed.
  The serving scope interrupts and awaits outstanding fibers. Partial startup
  rolls back rather than leaving an acquired service or listener running.

## Speed and allocation optimization results

The 2026-11-18 pass removed repeated metadata snapshot copies, intermediate
composition collections, per-record UTF-8 decoders and buffered HTTP response
stream conversions. Snapshots share their record map until the next write.
WebSocket text frames are decoded before native buffers expire; binary frames
still copy borrowed bytes, and delivered frame batches are transferred without
copying their arrays.

Additional bundled probes on Node 24.17.0 used three serial baseline/change pairs,
up to 2,000 warmup operations and the fixed operation counts below per run.
Latency and allocation were measured separately. Values are medians across the
three runs; allocation estimates use Node's heap sampling profiler at a
1,024-byte interval, including objects collected by minor and major GC.

| Synthetic workload                               | Operations/run | Before (us/op) | After (us/op) | Before (allocated bytes/op) | After (allocated bytes/op) |
| ------------------------------------------------ | -------------: | -------------: | ------------: | --------------------------: | -------------------------: |
| Repeated snapshot, 128 unchanged targets         |        100,000 |          2.578 |         0.010 |                      20,969 |                         <1 |
| Mixed module composition with event registration |         10,000 |         17.512 |        16.228 |                      79,790 |                     74,394 |
| 21-module dependency chain composition           |         10,000 |         26.393 |        25.019 |                     141,245 |                    126,954 |
| JSON message byte decoding                       |        100,000 |          0.177 |         0.166 |                         201 |                         88 |
| Plain event dispatch control                     |         10,000 |         15.203 |        15.441 |                      31,950 |                     31,958 |
| Buffered HTTP response over loopback             |          1,000 |          1,664 |         1,612 |                      86,629 |                     70,180 |

These are allocation estimates, not retained-heap or peak-RSS reductions.
The larger snapshot probe differs from the suite's single-target snapshot.
HTTP timing ranges overlapped (baseline 1,569-1,668 us, change 1,606-1,626 us);
no HTTP or event-dispatch speedup is claimed. The complete 28-workload suite was
also rerun twice. Results do not establish whole-application throughput gains.

## NestJS comparison optimization pass

The comparison-focused pass removes repeated internal tracing stack capture,
reuses event stage and retry definitions, and reduces invocation normalization
wrappers. Event IDs use native WebCrypto UUIDv4 generation where available, with
the existing cryptographic fallback. Successful WebSocket writes avoid callback
registration; backpressured writes still wait for drain, recheck readiness after
scheduler yields, and retain interruption and error handling. HTTP writes retain
their atomic send/wait registration.

Tracing spans, original errors, lifecycle scopes, isolated stores, immutable
event metadata, middleware ordering and messaging retries remain enabled. No
benchmark workload, NestJS configuration, warmup or sampling setting was changed.

Final validation used Node 24.17.0 and three serial baseline/change pairs against
runtime revision `3a821d3`, with the same comparison fixtures and dependencies.
Each run contained four alternating Effex/NestJS rounds per workload. The table
shows the median of each run's four mean latencies, then the median across the
three runs. Operation counts sum measured Effex invocations across all 12 rows
per variant; warmup operations are excluded.

| Synthetic workload                      | Before (us/op) | After (us/op) | NestJS, changed runs (us/op) | Effex operations before / after |
| --------------------------------------- | -------------: | ------------: | ---------------------------: | ------------------------------: |
| HTTP GET text                           |      1,523.082 |     1,401.369 |                    1,298.708 |                   4,007 / 4,069 |
| HTTP POST JSON echo                     |      1,526.060 |     1,455.384 |                    1,355.135 |                   3,933 / 3,933 |
| WebSocket JSON ping/pong                |         71.447 |        59.743 |                       39.382 |                 84,113 / 99,367 |
| Messaging JSON publication              |          0.349 |         0.337 |                        0.773 |         17,332,984 / 17,509,173 |
| Messaging JSON consumption and dispatch |         16.166 |         9.787 |                        0.742 |               368,616 / 598,895 |

WebSocket mean latency decreased by 16.4%; consumption/dispatch decreased by
39.5%. Their median P99 latencies changed from 103.105 to 94.531 us and from
25.157 to 16.139 us, respectively. HTTP run ranges overlapped, and publication's
unchanged hot path also varied; no HTTP or publication speedup is established.
These synthetic observations are not statistical significance or production
throughput claims.

**The goal of beating NestJS in every workload is not met.** Publication remains
the only aggregate mean/throughput win; HTTP, WebSocket and consumption/dispatch
still trail NestJS. Raw baseline reports have a `-baseline-3a821d3.json` suffix in
`results/nestjs/`; the final optimized reports are the 07:26, 07:27 and 07:28 UTC
runs on 2026-11-18. Rebuild the comparison history with the command above to
inspect the individual rounds, uncertainty and sample counts.

## Bootstrap-compiled execution results

The next pass binds handler methods and compiles stage/hook execution during
bootstrap through `LifecycleRunner.compile`. The event path calls the prepared
program; it does not resolve handler methods, reread hook definitions or
reconstruct lifecycle stage composition. Each execution still creates its own
context, store, resource scope and tracing spans. Tracing finalization uses one
captured outcome rather than a second traced failure pipeline, retaining
redacted span exits and original caller errors.

On Node 24.17.0, three serial before/after pairs used the same nine workloads:
the original five plus four matched-middleware workloads. The baseline was the
previous optimized runtime, not the original `3a821d3` runtime above. Both
variants used the same updated fixtures, four alternating framework rounds,
250 ms warmup and 500 ms sampling. Startup and shutdown remained excluded.
Values use the same median-of-four-round-means, then median-of-three-runs
aggregation as above. Counts sum measured Effex operations across 12 rows per
variant, excluding warmup.

| Synthetic workload                        | Before (us/op) | Compiled (us/op) | NestJS, compiled runs (us/op) | Effex operations before / after |
| ----------------------------------------- | -------------: | ---------------: | ----------------------------: | ------------------------------: |
| WebSocket JSON ping/pong                  |         59.342 |           53.909 |                        39.406 |               102,224 / 106,019 |
| Messaging consumption and dispatch        |          9.790 |            8.097 |                         0.724 |               608,089 / 731,516 |
| WebSocket, matched middleware             |         63.149 |           59.245 |                        41.725 |                94,588 / 100,757 |
| Messaging consumption, matched middleware |         17.961 |           14.755 |                         2.949 |               332,266 / 406,815 |

Consumption mean latency decreased by 17.3% without additional middleware and
17.8% with matched middleware. The corresponding P99 medians changed from 15.459
to 12.205 us and from 26.893 to 21.294 us. Observed WebSocket mean medians were
9.2% and 6.2% lower, but run ranges overlapped. HTTP and publication measurements
do not establish a speedup. These remain synthetic observations, not statistical
significance or production throughput claims.

NestJS still leads the dispatch workloads, including the matched-middleware
profile; bootstrap compilation does not by itself meet the all-workloads goal.
The before reports have a `-before-bootstrap-compile.json` suffix in
`results/nestjs/`. The compiled runs start at 08:08, 08:09 and 08:11 UTC on
2026-11-18. Each contains nine workloads and 72 measurements, with setup checks
for matching middleware behavior and completed cleanup on both stacks.

## Fused execution and runtime controls

The fused executor passes the invocation context directly through bound
functions. It no longer uses separate invocation-context service keys for hook
execution. Lifecycle state, log annotations, parent span and stack frame enter
and leave together. An instrumented one-handler event now performs eight
context transitions instead of 22; an event with three populated stages performs
12 instead of 38. Counting was separate from timing, using the public fiber
context setter. Scope, store, span and invocation objects remain per execution.

Empty stages are elided only when debug logging is filtered and no tracing
backend can observe them. With debug logging or a custom tracing backend, their
declared diagnostics still run. The same compiled program is tested under
changing logging/tracing settings. Message matchers, codec methods, adapter
publication and dispatch call sites are also prepared before event execution;
predicate decisions and mutable instance state remain live.

Final Node 24.17.0 validation used three serial before/after pairs against
`ab04333`, with identical fixtures and the existing four alternating framework
rounds. Startup and shutdown were excluded. The table uses the same
median-of-round-means, then median-of-runs aggregation as above. Operation counts
sum measured Effex invocations across 12 rows per variant, excluding warmup.

| Synthetic workload                        | Before (us/op) | Fused (us/op) | NestJS, fused runs (us/op) | Effex operations before / after |
| ----------------------------------------- | -------------: | ------------: | -------------------------: | ------------------------------: |
| WebSocket JSON ping/pong                  |         60.068 |        47.273 |                     40.855 |                96,802 / 126,150 |
| Messaging consumption and dispatch        |          7.996 |         6.933 |                      0.752 |               753,505 / 845,468 |
| WebSocket, matched middleware             |         61.123 |        55.940 |                     43.613 |                91,563 / 106,783 |
| Messaging consumption, matched middleware |         14.813 |        12.088 |                      2.992 |               380,890 / 493,373 |

Observed mean reductions were 21.3%/8.5% for WebSocket and 13.3%/18.4% for
consumption, without/with matched middleware. P99 did not improve uniformly:
plain consumption changed from 13.188 to 14.238 us, while matched consumption
changed from 22.997 to 20.344 us. HTTP and publication ranges overlapped and do
not establish a speedup. These synthetic results do not establish statistical
significance or production throughput gains.

The separate [`execution.bench.ts`](./bench/execution.bench.ts) controls use the
same before/handler/after work and cleanup on both runtimes. Three runs, each
with four alternating-order rounds and validated results/finalization, measured:

| Runtime-only control                          | Effect (us/op) | RxJS (us/op) | Measured operations, Effect / RxJS |
| --------------------------------------------- | -------------: | -----------: | ---------------------------------: |
| Synchronous value and Promise boundary        |          0.132 |        0.137 |            45,903,423 / 43,710,111 |
| Fresh store, before/handler/after and cleanup |          0.637 |        0.446 |             9,510,918 / 13,385,945 |

The scoped control has about a 0.190 us runtime difference. It does **not**
explain the much larger framework dispatch gap, and is not evidence that the
remaining gap is solely Effect versus RxJS. NestJS still leads dispatch in the
matched profile; the all-workloads goal is not met.

Raw pre-fusion reports have a `-before-fused-ab04333.json` suffix in
`results/nestjs/`. The final fused runs start at 09:59, 10:01 and 10:03 UTC on
2026-11-18, with nine workloads and 72 measurements each. The runtime-control
runs are the 08:54 and two 09:35 UTC reports in the regular report history.

## Context overlays and corrected HTTP client

The next fix replaces per-span full inherited-context merges with small scoped
overlays. Service overrides, caller context restoration, span nesting/redaction
and acquisition-time finalizer context remain unchanged. Messaging acquires its
retry driver only after a typed failure; the initial attempt still receives
the same schedule metadata, and the three retries retain their backoff/jitter.

HTTP measurement now uses the same bounded `node:http` keep-alive client for
both stacks. **Effex still serves through uWebSockets.** The client correction
does not change either server or make the historical fetch results comparable.

On Node 24.17.0, three serial before/after pairs used an exact pre-fix worktree
snapshot, including the earlier timing instrumentation. Both variants used the
same corrected client and the same nine workloads, with four alternating
framework rounds, 250 ms warmup, 500 ms sampling and at least 10 samples per
row. Startup remained excluded. Mean values below use the median of each run's
four mean latencies, then the median of three runs. Counts sum measured Effex
invocations across 12 rows, excluding warmup.

| Synthetic workload                        | Before (us/op) | After (us/op) | NestJS, changed runs (us/op) | Effex operations before / after |
| ----------------------------------------- | -------------: | ------------: | ---------------------------: | ------------------------------: |
| HTTP GET, node:http keep-alive            |         77.266 |        78.709 |                       45.148 |                 76,102 / 73,697 |
| HTTP POST JSON, node:http keep-alive      |         85.549 |        83.952 |                       53.917 |                 70,209 / 69,282 |
| Messaging consumption                     |          6.467 |         5.891 |                        0.736 |               904,315 / 985,025 |
| HTTP GET, matched middleware              |         88.666 |        85.313 |                       47.415 |                 67,489 / 70,386 |
| HTTP POST JSON, matched middleware        |         95.994 |        90.112 |                       58.271 |                 61,058 / 66,198 |
| Messaging consumption, matched middleware |         11.667 |        11.010 |                        2.918 |               502,330 / 541,247 |

Observed consumption mean reductions were 8.9% without added middleware and
5.6% with matched middleware. P99 did not improve uniformly: plain consumption
changed from 11.226 to 12.500 us; matched consumption changed from 23.313 to
17.708 us. HTTP GET without middleware did not improve. These synthetic
observations do not establish statistical significance or production gains.
NestJS still leads dispatch and HTTP; no all-workloads win is claimed.

The separate `context` probe ran three before/after pairs using the same single
compiled handler with only the unused inherited-service count changed. Each
measurement used 250 ms warmup and 500 ms sampling. Values are median mean
latencies across the three runs; counts sum measured operations per variant.

| Unused inherited services | Before (us/op) | After (us/op) | Operations before / after |
| ------------------------: | -------------: | ------------: | ------------------------: |
|                         0 |          2.421 |         2.246 |         609,938 / 665,552 |
|                        18 |          3.717 |         2.252 |         403,345 / 662,944 |
|                       120 |         12.473 |         5.946 |         119,340 / 251,364 |

This removes unconditional whole-context merging, not every possible context
copy: Effect's bounded overlays can still rebase. Unrelated services are never
removed or cached to obtain these results.

Raw pre-fix reports use the `-before-context-overlay.json` suffix in the
comparison and regular histories. The changed comparison runs start at 10:48,
10:50 and 10:52 UTC on 2026-11-18; context runs start at 10:49, 10:51 and 10:53.

## Native uWebSockets buffered HTTP paths

The next adapter pass buffers copied native request chunks directly for JSON,
text, URL-encoded and ArrayBuffer reads. It constructs Web streams only when a
streaming/multipart consumer needs them. Buffered and empty responses no longer
construct a Web `Response`; status, headers, cookies and lengths are validated
and written natively. Raw/FormData/streaming responses retain the existing
conversion fallback. Limits, cached reads, modified request views, borrowed-buffer
ownership, bodyless statuses, HEAD, cancellation and backpressure remain covered.

Three serial before/after pairs on Node 24.17.0 used the exact pre-native-HTTP
worktree snapshot and identical corrected-client fixtures. Each run contained
four alternating framework rounds for all nine workloads, with 250 ms warmup,
500 ms sampling and at least 10 samples per row. Startup and shutdown were
excluded. Values use the median of each run's four mean latencies, then the
median across three runs. Counts sum measured Effex operations across 12 rows
per variant; warmup operations are excluded.

| Synthetic HTTP workload  | Before (us/op) | Native paths (us/op) | NestJS (us/op) | Effex operations before / after |
| ------------------------ | -------------: | -------------------: | -------------: | ------------------------------: |
| GET text                 |         76.132 |               74.127 |         42.865 |                 77,493 / 79,868 |
| POST JSON echo           |         84.840 |               80.000 |         54.146 |                 70,547 / 75,034 |
| GET, matched middleware  |         85.852 |               84.128 |         47.688 |                 69,518 / 71,759 |
| POST, matched middleware |         91.875 |               86.806 |         58.288 |                 64,824 / 68,319 |

Observed POST mean latency decreased by 5.7% without additional middleware and
5.5% with matched middleware. POST P99 medians changed from 155.297 to 123.268 us
and from 174.604 to 135.608 us. GET mean medians were 2.6%/2.0% lower, but plain
GET P99 changed from 110.952 to 114.150 us. WebSocket and messaging control ranges
overlapped; no speedup is claimed for their unchanged execution paths.

**The competitive execution gate still fails:** NestJS remains faster on these
HTTP and dispatch workloads. This adapter change is not presented as achieving
the original target or as a statistically significant production speedup.
Remaining shared execution overhead is not attributed to framework size or to
Effect versus RxJS without matching evidence.

Raw pre-native reports use the `-before-native-http.json` suffix in
`results/nestjs/`. The changed comparison runs start at 11:21, 11:23 and 11:25 UTC
on 2026-11-18; each contains nine workloads and 72 measurements.

## Trace finalization and compiled result delivery

The shared execution pass adds span/frame keys directly to inherited overlays
without building and flattening a temporary span context. Success and failure
finalization use one Cause-aware match instead of boxing and replaying nested
Exit values. Span exits stay redacted; callers retain original values/Causes,
and interruption and tracer-finalization defects remain covered.

Compiled pipelines use an invocation-local bounded Effect loop instead of
allocating a continuation closure for every sequence link. Captured synchronous
results are delivered through the shared invocation normalizer without a
separate mapping wrapper. Diagnostic timing retains its previous normalization
boundary when explicitly enabled. No handler contexts, results or resource
acquisitions are cached across invocations.

Duration tracing is now opt-in via `EFFEX_TRACE_TIMING=1`, read when the
pipeline is prepared, and still requires a `Debug` minimum level. Benchmark
subprocesses force the flag to `0`; ordinary spans and untimed stage outcome
logs retain their existing semantics. The runner was also checked with an
invalid parent flag to verify that it cannot leak into benchmark children.

Node 24.17.0 validation used three serial before/after pairs against an exact
pre-change source snapshot including the earlier native HTTP paths. Both
variants used the same workloads, unchanged NestJS configuration, filtered
debug logging and `EFFEX_TRACE_TIMING=0`. Framework comparisons retained four
alternating rounds per workload, 250 ms warmup, 500 ms sampling and at least
10 measured iterations per row. Startup and shutdown were excluded.

The isolated `lifecycle` probe measures complete prepared programs and the
Promise-facing boundary; compilation is excluded. One operation executes the
whole named plan, including all its hooks. Values below are medians of mean
latencies across three runs. Counts sum measured operations per variant.

| Synthetic prepared program             | Before (us/op) | After (us/op) | Operations before / after |
| -------------------------------------- | -------------: | ------------: | ------------------------: |
| One trace, synchronous value           |          0.877 |         0.891 |     1,735,004 / 1,777,327 |
| Three nested traces, synchronous value |          2.547 |         2.459 |         602,204 / 642,117 |
| One stage, captured value              |          2.281 |         2.066 |         672,085 / 696,896 |
| Three stages, four value hooks         |          4.862 |         4.566 |         312,409 / 325,682 |
| One stage, sixteen captured values     |          4.395 |         3.167 |         327,046 / 474,530 |
| Three stages, returned Effects         |          4.855 |         4.411 |         308,583 / 337,307 |
| Three stages, returned Promises        |          5.375 |         5.342 |         270,613 / 285,576 |

The single-trace and Promise controls do not establish a speedup. Nested traces
had a lower mean median but a higher P99 median, 4.292 to 6.416 us. The sixteen
captured-value pipeline had a 27.9% lower mean median; the one-stage and
returned-Effect plans had observed reductions of 9.4% and 9.1%.

Framework values below use the median of each run's four mean latencies, then
the median of three runs. Counts sum measured Effex invocations across 12 rows
per variant; warmup operations are excluded.

| Synthetic comparison workload             | Before (us/op) | After (us/op) | NestJS, changed runs (us/op) | Effex operations before / after |
| ----------------------------------------- | -------------: | ------------: | ---------------------------: | ------------------------------: |
| HTTP GET, node:http keep-alive            |         73.543 |        73.571 |                       41.910 |                 80,389 / 80,702 |
| HTTP POST JSON                            |         79.606 |        79.103 |                       53.982 |                 75,793 / 76,062 |
| WebSocket JSON ping/pong                  |         45.286 |        43.780 |                       40.433 |               130,510 / 135,486 |
| Messaging publication, no delivery        |          0.349 |         0.351 |                        0.802 |         16,500,332 / 17,072,298 |
| Messaging consumption                     |          5.833 |         5.550 |                        0.738 |             938,025 / 1,074,608 |
| HTTP GET, matched middleware              |         85.225 |        85.016 |                       48.871 |                 70,793 / 71,203 |
| HTTP POST JSON, matched middleware        |         86.814 |        87.739 |                       57.866 |                 68,788 / 68,151 |
| WebSocket, matched middleware             |         53.805 |        50.497 |                       41.802 |               111,319 / 117,073 |
| Messaging consumption, matched middleware |         11.197 |        10.297 |                        3.051 |               530,797 / 557,308 |

Observed matched-consumption mean reduction was 8.0%, with its P99 median
changing from 17.771 to 16.354 us. HTTP means did not establish a speedup;
matched POST mean was 1.1% higher. Matched HTTP GET/POST P99 medians increased from 144.584/128.591 to
178.374/151.580 us. Publication remained an unchanged-path control.
These synthetic observations are not statistical significance or production
throughput claims. **NestJS still leads the dispatch/HTTP workloads; the original
all-workloads target remains unmet.**

Raw pre-change reports use a `-before-trace-compile.json` suffix in the
comparison and regular histories. Changed comparison runs start at 01:58,
02:00 and 02:03 UTC on 2026-11-19; isolated probes start at 01:59, 02:01 and 02:04.
Snapshot source paths differ from current source paths, so the regular history
can label these comparisons `New`. Use the explicit paired tables above for
before/after attribution, not the regular history's change-versus-previous column.

## Origin-form HTTP request targets

The original uWS exchange passed `/health` to `HttpServerRequest.fromClientRequest`.
On Node that conversion tries `new URL("/health")` without a base, catches the
exception and constructs a `UrlError` before recovering the original string.
In a CPU profile of the unmodified GET comparison, 244 of 964 samples under
the native adapter were in the URL constructor itself. In the follow-up profile
this path disappeared from ordinary GET handling.

The adapter now keeps origin-form targets verbatim in an Effect server request.
Rewrites preserve the original target and share the snapshotted source and
owned body bytes. Non-origin targets still use Effect's URL conversion;
streaming and multipart readers obtain Effect's own request view on demand.
No application result, scope or mutable request is shared across invocations.
The trade-off is maintaining a small adapter request class against the Effect
HTTP contract; tests exercise rewritten headers, cookies, peer address, URL,
multipart decoding and shared body ownership.

Apple M5, Node 24.17.0, Effect 4.1.4, NestJS 12.5.1. The source-runner table
uses three alternating before/after runs of the unchanged Fastify comparison
(four paired rounds per workload per run). Latencies are microseconds: median
of each run's four round means or p99s, then median of the three runs. Counts
are measured Effex requests across the twelve rounds; warmup is excluded.

| HTTP workload            | Mean before / after | p99 before / after | Nest/Fastify mean | Effex count before / after |
| ------------------------ | ------------------: | -----------------: | ----------------: | -------------------------: |
| GET text                 |       76.33 / 61.94 |     126.91 / 97.80 |             43.19 |            78,302 / 95,808 |
| POST JSON echo           |       79.49 / 69.38 |    116.78 / 104.82 |             52.22 |            74,583 / 84,489 |
| GET, matched middleware  |       83.51 / 70.09 |    130.69 / 100.74 |             49.31 |            71,365 / 85,137 |
| POST, matched middleware |       86.18 / 75.28 |    126.82 / 106.54 |             57.13 |            68,852 / 79,761 |

Mean latency fell 12.7-18.9%, but neither Nest adapter was beaten at concurrency
one. A separate four-round Express comparison had median mean latencies of
46.11, 63.43, 58.29 and 61.56 us respectively. A GET-only control
(`pnpm benchmark packages/benchmark/bench/http-ws.bench.ts -t 'GET text stack controls'`)
measured 39.2 us for bare uWS, 47.8 us for Effect `HttpServer` on uWS and
60.0 us for the decorated Effex route (median of three rotating rounds).
The bare and minimal servers are controls for locating cost, not equivalent
substitutes for the decorated framework. The remaining gap is present in both
the HTTP adapter and routed dispatch; the measurements do not attribute it
solely to Effect or to transport.

The compiled 32-connection comparison also favored NestJS. Values are medians
of three rotated rounds (36 samples total, zero failed requests); throughput
includes the client's full-body read. These load results compare the stacks
**after** the change, not the improvement versus the original adapter.

| HTTP workload            | Effex req/s | Nest/Fastify req/s | Nest/Express req/s | Effex p95 / p99 (us) |
| ------------------------ | ----------: | -----------------: | -----------------: | -------------------: |
| GET text                 |      50,149 |             56,252 |             55,958 |        1,141 / 1,771 |
| POST JSON echo           |      43,455 |             48,116 |             49,189 |        1,307 / 2,265 |
| GET, matched middleware  |      41,411 |             55,180 |             54,616 |        1,411 / 1,753 |
| POST, matched middleware |      33,662 |             51,383 |             51,605 |        1,737 / 2,024 |

For matched POST, Effex used 29.36 us of server-thread CPU per request versus
17.83 us for Fastify and 19.01 us for Express. A separate Effex CPU profile of
that workload found 260 of 5,137 samples directly in Effect's context-map
flattening code, including 207 on context-merge stacks. This identifies a next
experiment: isolate context composition and restoration around middleware
finalizers. It does not justify removing scopes or skipping finalizers. Raw
single-client reports are labelled `before-origin-form` and `after-origin-form`
in `results/nestjs/`; compiled sample records are in `results/load/`.

## Prepared event selection across transports

The previous startup compiler bound the handler and middleware methods, but
message selection still deduplicated handler classes and looked up each
matcher on every frame or record. HTTP also looked up the action for a route
the router had already selected. The shared bus now prepares those bindings.
All-literal groups use an index; arbitrary predicates and named-object getters
still run in order. A prepared dispatch still checks stop/drain at execution,
creates fresh metadata, store and scope, and releases resources before drain
settles. No dispatch result is memoized. Middleware parameter binding moves to
startup; stage tracing installs its known service keys without materializing a
temporary service map. Spans, failure redaction and inherited annotations remain.

The strongest signal was routing cost versus registration count. This probe
selects the last literal in a fixed group, then runs the complete in-memory
handler. Values are median mean latency over three runs per version on an
Apple M5, Node 24.17.0; counts exclude warmup. These are **not** HTTP, WS or
broker throughput figures.

| Registered text handlers | Before (µs) | Prepared (µs) | Operations before / after |
| -----------------------: | ----------: | ------------: | ------------------------: |
|                        1 |       3.740 |         3.205 |         202,383 / 231,779 |
|                       32 |       4.827 |         3.260 |         155,744 / 226,237 |
|                      256 |      12.940 |         3.278 |          58,018 / 226,553 |

Two alternatives were rejected. Moving the invocation into a service so the
entire stage Effect graph could be reused increased the one-stage probe from
1.949 to 2.194 µs; the retained implementation passes the invocation directly
to bound steps. A simpler span finalizer changed which error surfaced if both
a handler and the tracer failed, so it was discarded regardless of speed.

For the full comparison the table uses the median of four round means in each
run, then the median across two baseline and two final runs of the unchanged
nine-workload suite. Counts sum measured Effex operations across eight rounds per
variant. HTTP uses Fastify as the Nest reference, WebSocket uses `ws`, and
messaging uses in-memory adapters with no broker.

| Workload                                  | Effex before (µs) | Effex after (µs) | NestJS (µs) | Effex count before / after |
| ----------------------------------------- | ----------------: | ---------------: | ----------: | -------------------------: |
| HTTP GET                                  |            64.576 |           62.229 |      43.735 |            61,871 / 64,459 |
| HTTP POST                                 |            70.528 |           68.365 |      54.118 |            55,107 / 58,119 |
| WebSocket ping/pong                       |            43.668 |           43.224 |      41.265 |            91,360 / 92,493 |
| Messaging publication, no delivery        |             0.371 |            0.360 |       0.833 |    10,832,276 / 11,104,292 |
| Messaging consumption                     |             5.611 |            5.101 |       0.755 |          716,755 / 784,992 |
| HTTP GET, matched middleware              |            72.692 |           72.609 |      50.151 |            55,457 / 55,097 |
| HTTP POST, matched middleware             |            79.857 |           76.618 |      57.784 |            50,339 / 52,220 |
| WebSocket, matched middleware             |            51.773 |           50.881 |      42.971 |            77,371 / 78,443 |
| Messaging consumption, matched middleware |            10.719 |            9.952 |       2.958 |          358,729 / 400,363 |

The **framework-wide target is not met**. Publication was already faster and
its code did not change. Consumption's measured p99 fell from 13.212 to 11.594
µs, or 17.365 to 15.021 µs with middleware. Plain WebSocket p99 increased
from 94.067 to 98.681 µs and matched GET p99 increased from 172.318 to 198.312
µs. Small loopback mean differences are not evidence of production speedups.

The separate direct-Effect consumption probe runs the same JSON bytes through
a named match, fresh store, immutable UUID/timestamp metadata, nested native
spans, scope and (in the matched profile) the shared before/after/release probe.
Four alternating rounds measured **4.670 µs Effex / 4.209 µs direct Effect**
without middleware (426,446 / 475,350 operations) and **9.558 / 8.071 µs**
with middleware (209,411 / 247,753). This is success-path evidence, not a lower
bound: the direct program does not implement Effex's generic hook normalization,
stop/drain, stage service overlays, redacted failure reporting or retry policy.
The difference cannot be attributed entirely to Effect. Raw reported runs use
the `event-actions` suffix in the local benchmark histories.

Reproduce the probes with:

```sh
pnpm benchmark packages/benchmark/bench/events-messaging.bench.ts -t 'registered message routing'
pnpm benchmark packages/benchmark/bench/consume-control.bench.ts
pnpm --filter @effex/benchmark compare:nestjs
```
