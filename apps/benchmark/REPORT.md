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
| HTTP      | Bare       |        71,411 (-6.37%) | **76,272 (baseline)** |      64,525 (-15.40%) |
| HTTP      | Middleware |  **44,709 (baseline)** |      34,855 (-22.04%) |      31,890 (-28.67%) |
| HTTP      | DI         |  **52,911 (baseline)** |      46,792 (-11.56%) |      36,867 (-30.32%) |
| WebSocket | Bare       | **117,274 (baseline)** |      88,010 (-24.95%) |      87,851 (-25.09%) |
| WebSocket | Middleware |  **73,431 (baseline)** |      33,037 (-55.01%) |      34,172 (-53.46%) |
| WebSocket | DI         |  **79,410 (baseline)** |      54,130 (-31.83%) |      53,915 (-32.10%) |
| gRPC      | Bare       |        23,206 (-5.89%) |       23,780 (-3.56%) | **24,659 (baseline)** |
| gRPC      | Middleware |  **22,829 (baseline)** |      18,984 (-16.84%) |      17,890 (-21.63%) |
| gRPC      | DI         |  **23,695 (baseline)** |      21,183 (-10.60%) |      20,572 (-13.18%) |
| Messaging | Bare       | **381,720 (baseline)** |      368,586 (-3.44%) |      371,842 (-2.59%) |
| Messaging | Middleware | **148,979 (baseline)** |      57,948 (-61.10%) |      58,618 (-60.65%) |
| Messaging | DI         | **189,707 (baseline)** |     110,222 (-41.90%) |     117,432 (-38.10%) |

## Per-cell detail

Throughput uses each round's actual elapsed time, including in-flight completion.
p50 and p99 are medians of the per-round latency percentiles, not pooled percentiles.
Latency includes the client/transport where applicable. Open-loop queueing,
startup, and dependency acquisition are not measured. Server CPU per operation
is the worker process's busy CPU (user + system) from the start of warm-up to
the end of the measured window, divided by the operations completed in the
measured window; it separates server cost from client and loopback load but
still includes idle-time bookkeeping between requests.
The rate range is min-max over three rounds, not a confidence interval. Don't treat small or overlapping differences as wins.
HTTP Bare omits parsing; subtracting it from a loaded HTTP result does not isolate middleware or DI.
The middleware and DI profiles also differ in hook count, so they do not isolate the cost of a token lookup.

| Transport | Profile    | Stack        | Median ops/s |     Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| --------- | ---------- | ------------ | -----------: | --------------: | -----: | -----: | ---------------: | -----------------------------: |
| HTTP      | Bare       | Efkit/uWS    |       71,411 |   67,375-74,192 |  0.082 |  0.237 |            25.09 |       67,381 / 71,415 / 74,196 |
| HTTP      | Bare       | Nest/Fastify |       76,272 |   68,420-76,589 |  0.102 |  0.288 |            22.78 |       76,277 / 68,425 / 76,594 |
| HTTP      | Bare       | Nest/Express |       64,525 |   63,938-68,224 |  0.097 |  0.326 |            26.74 |       64,533 / 63,947 / 68,232 |
| HTTP      | Middleware | Efkit/uWS    |       44,709 |   44,272-45,529 |  0.131 |  0.578 |            41.29 |       45,536 / 44,278 / 44,715 |
| HTTP      | Middleware | Nest/Fastify |       34,855 |   33,906-37,929 |  0.184 |  0.596 |            50.86 |       34,863 / 33,912 / 37,939 |
| HTTP      | Middleware | Nest/Express |       31,890 |   31,702-32,197 |  0.213 |  0.525 |            57.43 |       31,720 / 31,897 / 32,204 |
| HTTP      | DI         | Efkit/uWS    |       52,911 |   51,622-52,951 |  0.110 |  0.336 |            35.73 |       52,958 / 51,629 / 52,918 |
| HTTP      | DI         | Nest/Fastify |       46,792 |   46,779-47,598 |  0.138 |  0.350 |            38.47 |       47,608 / 46,800 / 46,787 |
| HTTP      | DI         | Nest/Express |       36,867 |   31,481-36,867 |  0.187 |  0.491 |            49.82 |       31,492 / 36,874 / 36,875 |
| WebSocket | Bare       | Efkit/uWS    |      117,274 |  94,721-117,561 |  0.054 |  0.155 |            13.86 |     117,281 / 94,727 / 117,568 |
| WebSocket | Bare       | Nest/Fastify |       88,010 |   85,101-91,274 |  0.070 |  0.219 |            18.65 |       85,107 / 88,017 / 91,281 |
| WebSocket | Bare       | Nest/Express |       87,851 |   73,332-93,978 |  0.072 |  0.228 |            18.07 |       93,985 / 87,859 / 73,338 |
| WebSocket | Middleware | Efkit/uWS    |       73,431 |   71,586-76,963 |  0.083 |  0.304 |            21.70 |       76,970 / 71,593 / 73,438 |
| WebSocket | Middleware | Nest/Fastify |       33,037 |   31,845-34,655 |  0.202 |  0.496 |            50.15 |       34,663 / 33,043 / 31,913 |
| WebSocket | Middleware | Nest/Express |       34,172 |   32,313-34,553 |  0.201 |  0.468 |            48.87 |       34,560 / 32,320 / 34,179 |
| WebSocket | DI         | Efkit/uWS    |       79,410 |   65,440-84,900 |  0.074 |  0.299 |            19.54 |       79,416 / 85,003 / 65,446 |
| WebSocket | DI         | Nest/Fastify |       54,130 |   53,602-55,003 |  0.124 |  0.311 |            30.70 |       55,010 / 53,609 / 54,138 |
| WebSocket | DI         | Nest/Express |       53,915 |   51,415-55,432 |  0.124 |  0.314 |            31.07 |       55,444 / 51,422 / 53,923 |
| gRPC      | Bare       | Efkit/uWS    |       23,206 |   20,141-24,927 |  0.276 |  2.043 |            49.12 |       23,208 / 24,928 / 20,144 |
| gRPC      | Bare       | Nest/Fastify |       23,780 |   22,276-24,493 |  0.282 |  1.923 |            54.40 |       24,496 / 22,280 / 23,784 |
| gRPC      | Bare       | Nest/Express |       24,659 |   21,647-24,709 |  0.280 |  1.724 |            51.76 |       24,712 / 24,664 / 21,650 |
| gRPC      | Middleware | Efkit/uWS    |       22,829 |   22,361-23,363 |  0.305 |  1.625 |            55.17 |       22,832 / 22,397 / 23,368 |
| gRPC      | Middleware | Nest/Fastify |       18,984 |   17,307-19,028 |  0.371 |  1.826 |            71.65 |       19,096 / 17,312 / 18,988 |
| gRPC      | Middleware | Nest/Express |       17,890 |   17,518-19,055 |  0.377 |  1.772 |            75.77 |       19,056 / 17,520 / 17,895 |
| gRPC      | DI         | Efkit/uWS    |       23,695 |   23,390-24,070 |  0.294 |  1.844 |            52.43 |       23,728 / 24,072 / 23,392 |
| gRPC      | DI         | Nest/Fastify |       21,183 |   20,787-21,267 |  0.330 |  1.219 |            64.96 |       20,792 / 21,184 / 21,272 |
| gRPC      | DI         | Nest/Express |       20,572 |   19,812-20,887 |  0.335 |  1.464 |            66.58 |       20,888 / 19,816 / 20,576 |
| Messaging | Bare       | Efkit/uWS    |      381,720 | 368,516-382,453 |  0.019 |  0.034 |             4.97 |    381,726 / 368,523 / 382,460 |
| Messaging | Bare       | Nest/Fastify |      368,586 | 345,066-374,464 |  0.021 |  0.047 |             4.55 |    374,472 / 345,075 / 368,592 |
| Messaging | Bare       | Nest/Express |      371,842 | 174,928-372,845 |  0.021 |  0.041 |             4.51 |    371,848 / 174,936 / 372,856 |
| Messaging | Middleware | Efkit/uWS    |      148,979 | 120,946-149,036 |  0.051 |  0.078 |            11.47 |    148,982 / 120,949 / 149,039 |
| Messaging | Middleware | Nest/Fastify |       57,948 |   51,493-59,098 |  0.132 |  0.290 |            28.49 |       51,496 / 57,952 / 59,104 |
| Messaging | Middleware | Nest/Express |       58,618 |   53,772-58,891 |  0.130 |  0.297 |            28.01 |       58,624 / 53,776 / 58,896 |
| Messaging | DI         | Efkit/uWS    |      189,707 | 175,600-196,182 |  0.039 |  0.075 |             9.05 |    189,801 / 175,605 / 196,185 |
| Messaging | DI         | Nest/Fastify |      110,222 | 102,088-117,972 |  0.068 |  0.142 |            15.07 |    102,094 / 110,232 / 117,976 |
| Messaging | DI         | Nest/Express |      117,432 | 104,361-118,081 |  0.065 |  0.133 |            14.10 |    118,088 / 104,376 / 117,440 |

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
| HTTP      | 1/map       |  **73,658 (baseline)** |        71,288 (-3.22%) |        68,348 (-7.21%) |
| WebSocket | 1/map       | **116,065 (baseline)** |       91,577 (-21.10%) |       87,330 (-24.76%) |
| gRPC      | 1/map       |        24,960 (-1.29%) |  **25,285 (baseline)** |        24,040 (-4.93%) |
| Messaging | 1/map       | **377,512 (baseline)** |       363,511 (-3.71%) |       373,472 (-1.07%) |
| HTTP      | 1/pattern   |        70,168 (-0.84%) |  **70,760 (baseline)** |        64,941 (-8.22%) |
| WebSocket | 1/pattern   | **111,441 (baseline)** |       87,603 (-21.39%) |       88,111 (-20.93%) |
| gRPC      | 1/pattern   |  **25,468 (baseline)** |        24,029 (-5.65%) |        24,485 (-3.86%) |
| Messaging | 1/pattern   |       342,067 (-4.99%) | **360,019 (baseline)** |       353,509 (-1.81%) |
| HTTP      | 32/map      |  **71,727 (baseline)** |        71,679 (-0.07%) |       63,934 (-10.87%) |
| WebSocket | 32/map      | **111,973 (baseline)** |       87,640 (-21.73%) |       85,448 (-23.69%) |
| gRPC      | 32/map      |  **25,567 (baseline)** |        23,912 (-6.47%) |        23,331 (-8.74%) |
| Messaging | 32/map      | **361,569 (baseline)** |       360,217 (-0.37%) |       351,169 (-2.88%) |
| HTTP      | 32/pattern  |  **70,037 (baseline)** |        68,984 (-1.50%) |        63,854 (-8.83%) |
| WebSocket | 32/pattern  | **109,162 (baseline)** |       87,989 (-19.40%) |       88,286 (-19.12%) |
| gRPC      | 32/pattern  |        24,380 (-1.43%) |  **24,734 (baseline)** |        24,660 (-0.30%) |
| Messaging | 32/pattern  |       330,234 (-5.92%) | **351,001 (baseline)** |       348,372 (-0.75%) |
| HTTP      | 512/map     |        66,721 (-3.49%) |  **69,132 (baseline)** |       30,842 (-55.39%) |
| WebSocket | 512/map     | **109,003 (baseline)** |       89,641 (-17.76%) |       90,270 (-17.19%) |
| gRPC      | 512/map     |  **25,069 (baseline)** |        23,263 (-7.21%) |        24,293 (-3.10%) |
| Messaging | 512/map     |       344,414 (-5.07%) |       348,903 (-3.83%) | **362,814 (baseline)** |
| HTTP      | 512/pattern |        67,556 (-1.41%) |  **68,521 (baseline)** |       30,994 (-54.77%) |
| WebSocket | 512/pattern | **106,920 (baseline)** |       87,075 (-18.56%) |       89,137 (-16.63%) |
| gRPC      | 512/pattern |  **25,263 (baseline)** |        24,199 (-4.21%) |        24,667 (-2.36%) |
| Messaging | 512/pattern |      319,713 (-11.58%) | **361,600 (baseline)** |       354,518 (-1.96%) |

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
| di=128/0  | Efkit/uWS    |       68,989 |   66,865-70,314 |  0.113 |  0.177 |            23.15 |        113 |       66,866 / 68,990 / 70,316 |
| di=128/0  | Nest/Fastify |      209,889 | 200,354-211,387 |  0.036 |  0.070 |             7.41 |         37 |    200,358 / 209,893 / 211,392 |
| di=0/32   | Efkit/uWS    |      454,340 | 451,875-469,373 |  0.016 |  0.027 |             3.63 | scope only |    451,883 / 454,347 / 469,379 |
| di=0/32   | Nest/Fastify |       27,878 |   27,113-27,880 |  0.252 |  1.127 |            72.25 |       1121 |       27,880 / 27,888 / 27,120 |
| di=128/32 | Efkit/uWS    |       68,538 |   66,153-69,383 |  0.112 |  0.176 |            23.24 |        114 |       66,155 / 69,384 / 68,539 |
| di=128/32 | Nest/Fastify |       24,668 |   24,557-24,743 |  0.290 |  1.028 |            79.53 |        253 |       24,672 / 24,560 / 24,744 |
