# Effex benchmarks

This private development package measures synthetic workloads using Vitest's
existing Tinybench-based runner. It does not add a runtime dependency.

```sh
pnpm benchmark
pnpm benchmark core
pnpm benchmark http-ws -t WebSocket
npm run report
```

Each benchmark run writes a timestamped JSON report to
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
