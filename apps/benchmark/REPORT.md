# Efkit vs. NestJS: transport dispatch benchmark

Run on 2026-12-04 with Node v24.17.0 on
darwin 27.2.0 (arm64, Apple M5, 10 logical CPUs available).
Versions are pinned in the lockfile. See the [benchmark guide](./README.md) for reproduction.

## What ran

- **Bare:** no workload middleware and no DI lookups. The parity scopes below stay enabled. HTTP sends no request body; gRPC protobuf and WebSocket/messaging JSON are required wire codecs.
- **Middleware:** 48 independent no-op handlers across guard/validate/result (16 each) or validate/result for WebSocket and Messaging (24 each).
- **DI:** 6 no-op handlers across the same stages, plus 128 distinct singleton token lookups in the application handler on every operation. This times runtime lookup, not constructor injection, service construction, or request-scoped providers.
- Across all transports, Efkit uses native Effect lifecycle scopes and Nest uses `nestjs-cls` (`ClsModule`), isolated stores, IDs, timestamps, and disposable stacks. HTTP and gRPC use one application scope. WebSocket and Messaging run the flat topology: one admitted operation per frame/record with no enclosing delivery scope — a documented topology change, audited as such. Nest keeps its nested CLS scopes (connection → message), and its audit still asserts that nesting. On both stacks, two overlapping audit operations verify scope topology, context isolation and propagation across an asynchronous boundary, and handler cleanup before completion. See the [parity guide](./README.md#feature-parity) for remaining differences.
- HTTP uses the same case-sensitive routing with significant trailing slashes and one parsed query string. Loaded HTTP uses each stack's JSON parser with a 1 MiB limit and no shape constraints. All three send HTTP 200 with a JSON reply. Efkit skips its duplicate response-stage check; native response checks remain. No application logging, validation schemas, auth, compression, or business logic were added.
- Nest/Fastify and Nest/Express use the same Nest `ws` adapter, `grpc-js` server, or in-memory custom transport outside HTTP. Those rows are independent repeats with different application configurations, not performance comparisons between Fastify and Express as non-HTTP transports. Efkit uses uWS for HTTP/WebSocket, `grpc-js` for gRPC and its in-memory adapter for Messaging.
- Every sample audits one real operation before warm-up: the input, exact order and number of hooks, token identity, and response or completed mock delivery. The audit is off during measurement. Each of the 36 cells ran 3 times in rotating order, one cell at a time, with 500 ms warm-up and 1000 ms measured per sample.
- 8 closed-loop lanes, at most one operation per lane: HTTP/1.1 keep-alive connections, persistent WebSockets, and unary calls on a shared gRPC channel. Network clients and servers run in separate processes on loopback. Messaging measures in-process delivery from raw JSON bytes through dispatch completion; there is no broker, network, reply, retry, or publication.

## Median throughput at a glance

Higher is better. These are synthetic workloads, not estimates of application capacity.
The highest median throughput in each row is the baseline. Percentages show how
far each other stack falls below it (`(stack - baseline) / baseline × 100`).

| Transport | Profile    |      Efkit/uWS (ops/s) |  Nest/Fastify (ops/s) | Nest/Express (ops/s) |
| --------- | ---------- | ---------------------: | --------------------: | -------------------: |
| HTTP      | Bare       |  **74,301 (baseline)** |       67,102 (-9.69%) |     56,282 (-24.25%) |
| HTTP      | Middleware |  **45,263 (baseline)** |      36,451 (-19.47%) |     31,556 (-30.28%) |
| HTTP      | DI         |  **49,230 (baseline)** |       44,442 (-9.73%) |     36,852 (-25.14%) |
| WebSocket | Bare       | **111,909 (baseline)** |      79,256 (-29.18%) |     75,916 (-32.16%) |
| WebSocket | Middleware |  **65,796 (baseline)** |      34,468 (-47.61%) |     32,502 (-50.60%) |
| WebSocket | DI         |  **72,671 (baseline)** |      48,553 (-33.19%) |     49,278 (-32.19%) |
| gRPC      | Bare       |        20,757 (-3.25%) | **21,453 (baseline)** |      20,831 (-2.90%) |
| gRPC      | Middleware |  **21,908 (baseline)** |      17,112 (-21.89%) |     18,916 (-13.66%) |
| gRPC      | DI         |  **21,613 (baseline)** |      19,440 (-10.05%) |     18,727 (-13.35%) |
| Messaging | Bare       | **368,325 (baseline)** |      355,070 (-3.60%) |     355,780 (-3.41%) |
| Messaging | Middleware | **139,010 (baseline)** |      57,640 (-58.54%) |     51,956 (-62.62%) |
| Messaging | DI         | **190,614 (baseline)** |     111,126 (-41.70%) |    107,520 (-43.59%) |

## Per-cell detail

Throughput uses each round's actual elapsed time, including in-flight completion.
p50 and p99 are medians of the per-round latency percentiles, not pooled percentiles.
Latency includes the client/transport where applicable. Open-loop queueing,
startup, and dependency acquisition are not measured. Server CPU per operation
is the worker process's busy CPU (user + system) divided by completed
operations in the measured window; it separates server cost from client and
loopback load but still includes idle-time bookkeeping between requests.
The rate range is min-max over three rounds, not a confidence interval. Don't treat small or overlapping differences as wins.
HTTP Bare omits parsing; subtracting it from a loaded HTTP result does not isolate middleware or DI.
The middleware and DI profiles also differ in hook count, so they do not isolate the cost of a token lookup.

| Transport | Profile    | Stack        | Median ops/s |     Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| --------- | ---------- | ------------ | -----------: | --------------: | -----: | -----: | ---------------: | -----------------------------: |
| HTTP      | Bare       | Efkit/uWS    |       74,301 |   68,463-75,350 |  0.076 |  0.262 |            24.02 |       68,468 / 74,306 / 75,354 |
| HTTP      | Bare       | Nest/Fastify |       67,102 |   63,333-74,923 |  0.106 |  0.427 |            24.93 |       67,106 / 63,337 / 74,927 |
| HTTP      | Bare       | Nest/Express |       56,282 |   52,689-56,605 |  0.114 |  0.475 |            30.07 |       56,612 / 56,288 / 52,695 |
| HTTP      | Middleware | Efkit/uWS    |       45,263 |   44,632-45,720 |  0.127 |  0.516 |            40.98 |       44,639 / 45,269 / 45,727 |
| HTTP      | Middleware | Nest/Fastify |       36,451 |   36,252-37,622 |  0.181 |  0.592 |            48.29 |       36,475 / 36,259 / 37,630 |
| HTTP      | Middleware | Nest/Express |       31,556 |   30,116-32,646 |  0.203 |  0.725 |            57.67 |       31,563 / 30,122 / 32,687 |
| HTTP      | DI         | Efkit/uWS    |       49,230 |   47,938-54,095 |  0.113 |  0.540 |            38.13 |       49,236 / 47,945 / 54,102 |
| HTTP      | DI         | Nest/Fastify |       44,442 |   43,959-47,260 |  0.140 |  0.511 |            39.72 |       44,448 / 47,267 / 43,965 |
| HTTP      | DI         | Nest/Express |       36,852 |   36,060-38,819 |  0.185 |  0.470 |            49.38 |       36,067 / 38,824 / 36,859 |
| WebSocket | Bare       | Efkit/uWS    |      111,909 |  96,832-114,795 |  0.054 |  0.240 |            14.24 |     114,802 / 96,840 / 111,915 |
| WebSocket | Bare       | Nest/Fastify |       79,256 |   78,645-79,597 |  0.072 |  0.323 |            19.79 |       79,603 / 79,262 / 78,652 |
| WebSocket | Bare       | Nest/Express |       75,916 |   75,793-82,586 |  0.074 |  0.310 |            20.68 |       82,593 / 75,800 / 75,922 |
| WebSocket | Middleware | Efkit/uWS    |       65,796 |   65,432-79,481 |  0.086 |  0.434 |            24.02 |       65,803 / 65,444 / 79,487 |
| WebSocket | Middleware | Nest/Fastify |       34,468 |   33,254-35,087 |  0.190 |  0.620 |            47.77 |       34,474 / 33,272 / 35,093 |
| WebSocket | Middleware | Nest/Express |       32,502 |   32,472-33,037 |  0.194 |  0.717 |            50.05 |       32,519 / 32,478 / 33,044 |
| WebSocket | DI         | Efkit/uWS    |       72,671 |   71,289-83,178 |  0.077 |  0.405 |            21.42 |       72,680 / 71,296 / 83,185 |
| WebSocket | DI         | Nest/Fastify |       48,553 |   47,152-50,413 |  0.124 |  0.459 |            31.92 |       48,559 / 47,159 / 50,420 |
| WebSocket | DI         | Nest/Express |       49,278 |   45,097-50,316 |  0.126 |  0.472 |            33.26 |       49,285 / 45,103 / 50,323 |
| gRPC      | Bare       | Efkit/uWS    |       20,757 |   17,501-25,286 |  0.285 |  2.390 |            55.63 |       17,504 / 20,760 / 25,288 |
| gRPC      | Bare       | Nest/Fastify |       21,453 |   19,590-25,064 |  0.289 |  2.166 |            60.54 |       19,640 / 21,456 / 25,067 |
| gRPC      | Bare       | Nest/Express |       20,831 |   19,925-24,756 |  0.293 |  2.653 |            62.29 |       19,928 / 20,832 / 24,760 |
| gRPC      | Middleware | Efkit/uWS    |       21,908 |   18,321-23,314 |  0.312 |  1.776 |            57.37 |       18,324 / 21,912 / 23,319 |
| gRPC      | Middleware | Nest/Fastify |       17,112 |   15,631-18,565 |  0.397 |  2.073 |            80.18 |       15,633 / 17,116 / 18,568 |
| gRPC      | Middleware | Nest/Express |       18,916 |    8,618-19,062 |  0.372 |  1.297 |            71.55 |        8,640 / 18,920 / 19,077 |
| gRPC      | DI         | Efkit/uWS    |       21,613 |   21,246-22,268 |  0.302 |  2.181 |            57.56 |       21,248 / 21,616 / 22,272 |
| gRPC      | DI         | Nest/Fastify |       19,440 |   18,822-20,452 |  0.331 |  1.880 |            70.29 |       18,824 / 20,456 / 19,443 |
| gRPC      | DI         | Nest/Express |       18,727 |   17,501-20,101 |  0.347 |  2.131 |            73.50 |       17,504 / 18,736 / 20,104 |
| Messaging | Bare       | Efkit/uWS    |      368,325 | 334,594-375,144 |  0.020 |  0.069 |             5.13 |    334,600 / 368,331 / 375,151 |
| Messaging | Bare       | Nest/Fastify |      355,070 | 334,077-365,255 |  0.022 |  0.041 |             4.73 |    355,080 / 334,088 / 365,264 |
| Messaging | Bare       | Nest/Express |      355,780 | 338,073-356,330 |  0.022 |  0.063 |             4.73 |    338,082 / 356,339 / 355,792 |
| Messaging | Middleware | Efkit/uWS    |      139,010 | 131,234-141,587 |  0.053 |  0.164 |            12.19 |    131,237 / 139,013 / 141,590 |
| Messaging | Middleware | Nest/Fastify |       57,640 |   56,100-58,209 |  0.132 |  0.306 |            28.48 |       58,216 / 57,648 / 56,104 |
| Messaging | Middleware | Nest/Express |       51,956 |   50,980-56,606 |  0.141 |  0.374 |            31.02 |       51,960 / 50,984 / 56,608 |
| Messaging | DI         | Efkit/uWS    |      190,614 | 171,728-196,259 |  0.039 |  0.073 |             9.14 |    171,732 / 190,617 / 196,262 |
| Messaging | DI         | Nest/Fastify |      111,126 | 101,439-119,065 |  0.067 |  0.188 |            14.83 |    101,442 / 111,128 / 119,072 |
| Messaging | DI         | Nest/Express |      107,520 | 104,566-111,017 |  0.069 |  0.190 |            15.14 |    104,592 / 111,024 / 107,528 |

## Event-count batches (Bare)

How dispatch scales with the number of registered handlers (1/32/512), on
every stack. Each side registers one handler per event: HTTP mixes literal
and parameterized routes, ws/messaging mix literal events and trie patterns,
gRPC generates N proto methods. Nest matches ws/messaging events exactly, so
its pattern rows register the concrete event names; the difference between
map and pattern dispatch is itself what these rows measure. Efkit selector
costs: HTTP holds bootstrap-prebound lifecycles; ws/messaging/gRPC dispatch
through per-adapter, namespace-partitioned tries. Same audits and lanes as
the published matrix; misses are covered by the selector microbenchmark.

| Transport | Count/Mix   |      Efkit/uWS (ops/s) |   Nest/Fastify (ops/s) |   Nest/Express (ops/s) |
| --------- | ----------- | ---------------------: | ---------------------: | ---------------------: |
| HTTP      | 1/map       |  **66,254 (baseline)** |        61,092 (-7.79%) |       58,531 (-11.66%) |
| WebSocket | 1/map       | **115,851 (baseline)** |       76,585 (-33.89%) |       87,972 (-24.06%) |
| gRPC      | 1/map       |  **23,791 (baseline)** |        22,437 (-5.69%) |        23,467 (-1.36%) |
| Messaging | 1/map       |       341,846 (-5.85%) |       351,837 (-3.09%) | **363,073 (baseline)** |
| HTTP      | 1/pattern   |  **63,657 (baseline)** |        63,462 (-0.31%) |       55,727 (-12.46%) |
| WebSocket | 1/pattern   | **111,673 (baseline)** |       89,416 (-19.93%) |       71,512 (-35.96%) |
| gRPC      | 1/pattern   |  **22,001 (baseline)** |        21,000 (-4.55%) |        21,390 (-2.78%) |
| Messaging | 1/pattern   |       329,634 (-1.78%) | **335,622 (baseline)** |       328,201 (-2.21%) |
| HTTP      | 32/map      |        60,175 (-5.03%) |  **63,361 (baseline)** |       55,642 (-12.18%) |
| WebSocket | 32/map      |  **91,008 (baseline)** |       74,298 (-18.36%) |       72,433 (-20.41%) |
| gRPC      | 32/map      |  **22,503 (baseline)** |        21,335 (-5.19%) |        20,591 (-8.50%) |
| Messaging | 32/map      | **337,431 (baseline)** |       321,284 (-4.79%) |       323,697 (-4.07%) |
| HTTP      | 32/pattern  |        61,553 (-1.16%) |  **62,276 (baseline)** |        56,953 (-8.55%) |
| WebSocket | 32/pattern  |  **87,720 (baseline)** |       75,826 (-13.56%) |       77,724 (-11.40%) |
| gRPC      | 32/pattern  |        21,932 (-3.00%) |        22,557 (-0.23%) |  **22,610 (baseline)** |
| Messaging | 32/pattern  |       319,689 (-1.77%) | **325,442 (baseline)** |       324,764 (-0.21%) |
| HTTP      | 512/map     |  **62,044 (baseline)** |        61,762 (-0.45%) |       30,167 (-51.38%) |
| WebSocket | 512/map     |  **98,303 (baseline)** |       70,089 (-28.70%) |       72,779 (-25.97%) |
| gRPC      | 512/map     |  **22,566 (baseline)** |        22,557 (-0.04%) |        22,348 (-0.97%) |
| Messaging | 512/map     |       330,897 (-0.67%) |       328,866 (-1.28%) | **333,121 (baseline)** |
| HTTP      | 512/pattern |  **66,513 (baseline)** |        62,797 (-5.59%) |       30,756 (-53.76%) |
| WebSocket | 512/pattern |  **96,442 (baseline)** |       77,840 (-19.29%) |       72,375 (-24.96%) |
| gRPC      | 512/pattern |        22,562 (-7.79%) |        22,894 (-6.44%) |  **24,469 (baseline)** |
| Messaging | 512/pattern |      302,652 (-14.15%) | **352,524 (baseline)** |       352,353 (-0.05%) |

## DI-only resolution batches

Plan item 1.0: isolated container speed with no handlers' hooks and no
transport. One operation creates a scope, resolves its tokens through the
stack's real container surface, and disposes the scope; registration is
startup-time and excluded. Efkit drives a minimal compiled message lifecycle
(the container has no bare scoped-resolve API) and resolves the N singletons
through the handler's factory-injected owner-scoped `DIContainer` view.
Nest resolves the N singletons through `ModuleRef.get` and the M providers
through `ModuleRef.resolve(token, ContextIdFactory.create())` in a real
application context. Efkit registers no request-scoped providers — that
asymmetry is a recorded plan finding, so `ns/resolve` divides by N+M for Nest
and by N for Efkit (`scope only` when an Efkit cell resolves nothing). Same
audits (token identity, scoped isolation across overlapping operations,
disposal before completion) and lanes as the matrix.

| Mix       | Stack        | Median ops/s |     Range ops/s | p50 ms | p99 ms | Server CPU µs/op | ns/resolve | Completed operations per round |
| --------- | ------------ | -----------: | --------------: | -----: | -----: | ---------------: | ---------: | -----------------------------: |
| di=128/0  | Efkit/uWS    |       68,136 |   60,555-70,689 |  0.111 |  0.263 |            23.42 |        115 |       60,556 / 68,138 / 70,691 |
| di=128/0  | Nest/Fastify |      200,028 | 178,333-205,642 |  0.037 |  0.108 |             7.75 |         39 |    178,339 / 200,032 / 205,647 |
| di=0/32   | Efkit/uWS    |      455,909 | 407,468-473,189 |  0.016 |  0.057 |             3.62 | scope only |    407,475 / 473,196 / 455,917 |
| di=0/32   | Nest/Fastify |       26,434 |   24,458-28,350 |  0.257 |  1.171 |            75.06 |       1182 |       24,480 / 28,352 / 26,440 |
| di=128/32 | Efkit/uWS    |       68,800 |   61,682-70,880 |  0.111 |  0.299 |            23.07 |        114 |       61,683 / 68,802 / 70,882 |
| di=128/32 | Nest/Fastify |       22,918 |   20,429-24,550 |  0.298 |  1.153 |            85.01 |        273 |       20,432 / 22,920 / 24,552 |
