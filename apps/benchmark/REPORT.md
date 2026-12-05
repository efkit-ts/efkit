# Efkit vs. NestJS: transport dispatch benchmark

Run on 2026-12-05 with Node v24.17.0 on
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

| Transport | Profile    |      Efkit/uWS (ops/s) |  Nest/Fastify (ops/s) |  Nest/Express (ops/s) |
| --------- | ---------- | ---------------------: | --------------------: | --------------------: |
| HTTP      | Bare       |        69,090 (-5.83%) | **73,366 (baseline)** |       67,413 (-8.11%) |
| HTTP      | Middleware |  **45,814 (baseline)** |      37,107 (-19.00%) |      31,325 (-31.63%) |
| HTTP      | DI         |  **51,938 (baseline)** |       47,288 (-8.95%) |      35,785 (-31.10%) |
| WebSocket | Bare       | **108,903 (baseline)** |      87,674 (-19.49%) |      85,156 (-21.81%) |
| WebSocket | Middleware |  **72,010 (baseline)** |      34,016 (-52.76%) |      33,330 (-53.71%) |
| WebSocket | DI         |  **85,126 (baseline)** |      49,201 (-42.20%) |      52,058 (-38.85%) |
| gRPC      | Bare       |        23,394 (-3.48%) |       24,061 (-0.73%) | **24,238 (baseline)** |
| gRPC      | Middleware |  **22,646 (baseline)** |      19,335 (-14.62%) |      18,871 (-16.67%) |
| gRPC      | DI         |  **23,647 (baseline)** |      19,428 (-17.84%) |      20,564 (-13.04%) |
| Messaging | Bare       | **377,270 (baseline)** |      365,817 (-3.04%) |      360,243 (-4.51%) |
| Messaging | Middleware | **142,495 (baseline)** |      54,274 (-61.91%) |      56,455 (-60.38%) |
| Messaging | DI         | **183,117 (baseline)** |     113,954 (-37.77%) |     111,802 (-38.95%) |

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
| HTTP      | Bare       | Efkit/uWS    |       69,090 |   64,088-73,612 |  0.084 |  0.325 |            25.51 |       64,097 / 73,616 / 69,094 |
| HTTP      | Bare       | Nest/Fastify |       73,366 |   70,112-78,564 |  0.101 |  0.233 |            23.71 |       78,571 / 73,371 / 70,117 |
| HTTP      | Bare       | Nest/Express |       67,413 |   61,185-67,660 |  0.096 |  0.261 |            25.87 |       67,668 / 67,421 / 61,192 |
| HTTP      | Middleware | Efkit/uWS    |       45,814 |   43,556-46,880 |  0.128 |  0.433 |            40.96 |       43,564 / 46,889 / 45,820 |
| HTTP      | Middleware | Nest/Fastify |       37,107 |   36,288-37,858 |  0.183 |  0.445 |            48.24 |       37,117 / 37,864 / 36,295 |
| HTTP      | Middleware | Nest/Express |       31,325 |   29,119-31,634 |  0.217 |  0.542 |            57.96 |       31,331 / 29,126 / 31,641 |
| HTTP      | DI         | Efkit/uWS    |       51,938 |   49,931-52,011 |  0.110 |  0.393 |            36.75 |       49,941 / 51,945 / 52,019 |
| HTTP      | DI         | Nest/Fastify |       47,288 |   45,490-48,833 |  0.134 |  0.383 |            37.92 |       45,497 / 48,841 / 47,296 |
| HTTP      | DI         | Nest/Express |       35,785 |   35,768-36,776 |  0.188 |  0.463 |            50.92 |       35,776 / 36,784 / 35,792 |
| WebSocket | Bare       | Efkit/uWS    |      108,903 | 104,293-113,053 |  0.055 |  0.247 |            14.62 |    108,909 / 104,300 / 113,060 |
| WebSocket | Bare       | Nest/Fastify |       87,674 |   85,629-89,616 |  0.070 |  0.212 |            18.31 |       89,623 / 87,193 / 87,686 |
| WebSocket | Bare       | Nest/Express |       85,156 |   83,884-88,937 |  0.071 |  0.224 |            19.12 |       88,944 / 85,164 / 83,891 |
| WebSocket | Middleware | Efkit/uWS    |       72,010 |   64,288-74,092 |  0.086 |  0.282 |            22.47 |       64,293 / 72,019 / 74,099 |
| WebSocket | Middleware | Nest/Fastify |       34,016 |   33,529-34,183 |  0.200 |  0.467 |            49.46 |       33,536 / 34,023 / 34,192 |
| WebSocket | Middleware | Nest/Express |       33,330 |   32,959-34,224 |  0.202 |  0.474 |            49.60 |       34,232 / 33,338 / 32,966 |
| WebSocket | DI         | Efkit/uWS    |       85,126 |   83,323-85,798 |  0.072 |  0.253 |            19.63 |       83,351 / 85,133 / 85,808 |
| WebSocket | DI         | Nest/Fastify |       49,201 |   40,624-54,601 |  0.124 |  0.372 |            32.15 |       49,208 / 40,629 / 54,609 |
| WebSocket | DI         | Nest/Express |       52,058 |   51,196-52,240 |  0.124 |  0.393 |            32.17 |       51,202 / 52,067 / 52,247 |
| gRPC      | Bare       | Efkit/uWS    |       23,394 |   22,816-24,897 |  0.277 |  2.091 |            49.66 |       22,840 / 23,399 / 24,936 |
| gRPC      | Bare       | Nest/Fastify |       24,061 |   23,207-24,819 |  0.280 |  1.795 |            53.04 |       23,208 / 24,824 / 24,064 |
| gRPC      | Bare       | Nest/Express |       24,238 |   22,788-24,647 |  0.282 |  1.846 |            52.47 |       22,792 / 24,648 / 24,240 |
| gRPC      | Middleware | Efkit/uWS    |       22,646 |   22,111-22,887 |  0.308 |  1.647 |            55.40 |       22,114 / 22,891 / 22,649 |
| gRPC      | Middleware | Nest/Fastify |       19,335 |   18,227-19,572 |  0.361 |  1.311 |            72.28 |       18,232 / 19,576 / 19,336 |
| gRPC      | Middleware | Nest/Express |       18,871 |   18,367-19,294 |  0.368 |  1.291 |            72.80 |       18,376 / 18,872 / 19,296 |
| gRPC      | DI         | Efkit/uWS    |       23,647 |   21,998-23,754 |  0.294 |  1.907 |            52.54 |       22,000 / 23,759 / 23,650 |
| gRPC      | DI         | Nest/Fastify |       19,428 |   19,027-20,838 |  0.338 |  1.505 |            70.87 |       19,432 / 19,047 / 20,840 |
| gRPC      | DI         | Nest/Express |       20,564 |   19,237-20,917 |  0.334 |  1.337 |            69.83 |       19,248 / 20,968 / 20,568 |
| Messaging | Bare       | Efkit/uWS    |      377,270 | 359,921-380,201 |  0.019 |  0.034 |             5.04 |    377,277 / 359,928 / 380,207 |
| Messaging | Bare       | Nest/Fastify |      365,817 | 343,697-366,588 |  0.021 |  0.041 |             4.58 |    365,830 / 343,706 / 366,598 |
| Messaging | Bare       | Nest/Express |      360,243 | 345,689-372,634 |  0.021 |  0.040 |             4.66 |    360,250 / 345,696 / 372,641 |
| Messaging | Middleware | Efkit/uWS    |      142,495 | 138,187-146,440 |  0.053 |  0.086 |            12.01 |    146,443 / 142,498 / 138,190 |
| Messaging | Middleware | Nest/Fastify |       54,274 |   53,919-57,102 |  0.133 |  0.382 |            30.12 |       57,104 / 54,280 / 53,922 |
| Messaging | Middleware | Nest/Express |       56,455 |   55,273-57,782 |  0.133 |  0.324 |            29.08 |       56,460 / 57,784 / 55,280 |
| Messaging | DI         | Efkit/uWS    |      183,117 | 177,600-189,052 |  0.040 |  0.124 |             9.46 |    183,122 / 177,603 / 189,055 |
| Messaging | DI         | Nest/Fastify |      113,954 | 110,466-114,320 |  0.066 |  0.154 |            14.55 |    110,472 / 113,960 / 114,328 |
| Messaging | DI         | Nest/Express |      111,802 | 111,677-113,926 |  0.067 |  0.153 |            14.80 |    111,808 / 111,680 / 113,930 |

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
| HTTP      | 1/map       |  **73,875 (baseline)** |        71,338 (-3.43%) |       64,455 (-12.75%) |
| WebSocket | 1/map       | **114,763 (baseline)** |       86,535 (-24.60%) |       86,581 (-24.56%) |
| gRPC      | 1/map       |  **25,460 (baseline)** |        23,169 (-9.00%) |        24,095 (-5.36%) |
| Messaging | 1/map       |       354,318 (-0.72%) | **356,896 (baseline)** |       352,185 (-1.32%) |
| HTTP      | 1/pattern   |        71,846 (-3.20%) |  **74,224 (baseline)** |        67,012 (-9.72%) |
| WebSocket | 1/pattern   | **109,740 (baseline)** |       87,107 (-20.62%) |       89,713 (-18.25%) |
| gRPC      | 1/pattern   |  **25,207 (baseline)** |        23,935 (-5.04%) |        24,083 (-4.46%) |
| Messaging | 1/pattern   |       341,495 (-4.35%) |       350,596 (-1.81%) | **357,042 (baseline)** |
| HTTP      | 32/map      |        69,321 (-3.55%) |  **71,876 (baseline)** |       63,666 (-11.42%) |
| WebSocket | 32/map      | **102,201 (baseline)** |       86,540 (-15.32%) |       85,761 (-16.09%) |
| gRPC      | 32/map      |  **24,991 (baseline)** |        23,719 (-5.09%) |        22,982 (-8.04%) |
| Messaging | 32/map      | **364,672 (baseline)** |       349,726 (-4.10%) |       355,217 (-2.59%) |
| HTTP      | 32/pattern  |        65,897 (-8.95%) |  **72,373 (baseline)** |       64,514 (-10.86%) |
| WebSocket | 32/pattern  | **104,843 (baseline)** |       87,049 (-16.97%) |       88,406 (-15.68%) |
| gRPC      | 32/pattern  |  **23,803 (baseline)** |        23,486 (-1.33%) |        23,270 (-2.24%) |
| Messaging | 32/pattern  |       333,148 (-5.74%) |       344,839 (-2.43%) | **353,441 (baseline)** |
| HTTP      | 512/map     |  **70,572 (baseline)** |        69,008 (-2.22%) |       31,163 (-55.84%) |
| WebSocket | 512/map     | **108,636 (baseline)** |       87,488 (-19.47%) |       88,433 (-18.60%) |
| gRPC      | 512/map     |        24,248 (-1.25%) |  **24,555 (baseline)** |        24,350 (-0.84%) |
| Messaging | 512/map     |       357,960 (-2.18%) | **365,942 (baseline)** |       360,614 (-1.46%) |
| HTTP      | 512/pattern |        69,379 (-0.08%) |  **69,436 (baseline)** |       31,012 (-55.34%) |
| WebSocket | 512/pattern | **109,325 (baseline)** |       88,543 (-19.01%) |       88,989 (-18.60%) |
| gRPC      | 512/pattern |  **24,398 (baseline)** |        24,298 (-0.41%) |        24,118 (-1.15%) |
| Messaging | 512/pattern |       328,644 (-9.64%) |       360,763 (-0.81%) | **363,720 (baseline)** |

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
| di=128/0  | Efkit/uWS    |       66,400 |   65,899-70,324 |  0.116 |  0.182 |            24.12 |        118 |       66,401 / 65,900 / 70,325 |
| di=128/0  | Nest/Fastify |      205,492 | 205,421-209,998 |  0.037 |  0.069 |             7.58 |         38 |    205,427 / 205,497 / 210,003 |
| di=0/32   | Efkit/uWS    |      466,688 | 449,407-480,091 |  0.017 |  0.026 |             3.54 | scope only |    449,414 / 466,695 / 480,097 |
| di=0/32   | Nest/Fastify |       27,561 |   26,939-27,948 |  0.255 |  1.133 |            73.53 |       1134 |       26,944 / 27,952 / 27,568 |
| di=128/32 | Efkit/uWS    |       67,749 |   65,125-71,184 |  0.116 |  0.177 |            23.59 |        115 |       67,751 / 65,126 / 71,185 |
| di=128/32 | Nest/Fastify |       24,354 |   23,260-24,523 |  0.292 |  1.082 |            80.89 |        257 |       23,264 / 24,360 / 24,528 |
