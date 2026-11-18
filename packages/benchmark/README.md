# Effex benchmarks

This private development package measures synthetic workloads using Vitest's
existing Tinybench-based runner. It does not add a runtime dependency.

```sh
pnpm benchmark
pnpm benchmark core
pnpm benchmark http-ws -t WebSocket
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

This command runs only `bench/nestjs.bench.ts`, writes a timestamped JSON report
under `results/nestjs/`, and builds the separate `results/nestjs/index.html`
comparison history. Its tabs contain paired Effex and NestJS rows for HTTP,
WebSocket and messaging, plus methodology notes. The regular `pnpm benchmark`
suite excludes this comparison, and `npm run report` keeps rebuilding only the
regular `results/index.html` history.

To rebuild the comparison page without running benchmarks:

```sh
pnpm --filter @effex/benchmark report --compare-nestjs
```

NestJS dependencies are pinned in this private benchmark package only.

- **HTTP:** Effex/uWebSockets vs NestJS/Fastify, using identical GET text and POST
  JSON echo requests. Both return status 200 and the same bodies; neither JSON
  echo validates a schema.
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

The original five workloads remain available unchanged. Four additional rows
per round are labelled **matched middleware**: HTTP GET, HTTP POST, WebSocket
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
throughput. The **Effex vs NestJS** columns compare each Effex row with NestJS
for the same workload and round, using `(Effex - NestJS) / NestJS * 100`.
Higher throughput and lower mean/P99 latency mean Effex is faster; percentages
are green for faster and red for slower. NestJS rows are marked **Baseline**.
Missing or zero baselines display a dash. Timestamp tabs select runs, but never
change the baseline to a previous run. This applies only to the comparison
report; the regular local report retains its **Change vs prev** behavior.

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
