# Efkit vs. NestJS: transport dispatch benchmark

This is the pre-dispatcher baseline. The post-change run was stopped before
completion.

Run on 2026-12-08 with Node v24.17.0 on
darwin 27.2.0 (arm64, Apple M5, 10 logical CPUs available).
Versions are pinned in the lockfile. See the [benchmark guide](./README.md) for reproduction.

## What ran

- **Bare:** no workload middleware and no DI lookups. The parity scopes below stay enabled. HTTP sends no request body; gRPC protobuf and WebSocket/messaging JSON are required wire codecs.
- **Middleware:** 48 independent no-op handlers across guard/validate/result (16 each) or validate/result for WebSocket and Messaging (24 each).
- **DI:** 6 no-op handlers across the same stages, plus 128 distinct singleton token lookups in the application handler on every operation. This times runtime lookup, not constructor injection, service construction, or request-scoped providers.
- Across all transports, Efkit uses native Effect lifecycle scopes and Nest uses `nestjs-cls` (`ClsModule`), isolated stores, IDs, timestamps, and disposable stacks. HTTP and gRPC use one application scope. WebSocket and Messaging run the flat topology: one admitted operation per frame/record with no enclosing delivery scope — a documented topology change, audited as such. Nest keeps its nested CLS scopes (connection → message), and its audit still asserts that nesting. On both stacks, two overlapping audit operations verify scope topology, context isolation and propagation across an asynchronous boundary, and handler cleanup before completion. See the [parity guide](./README.md#feature-parity) for remaining differences.
- HTTP uses the same case-sensitive routing with significant trailing slashes and one parsed query string. Loaded HTTP uses each stack's JSON parser with a 1 MiB limit and no shape constraints. All three send HTTP 200 with a JSON reply. Efkit skips its duplicate response-stage check; native response checks remain. No application logging, validation schemas, auth, compression, or business logic were added.
- Nest/Fastify and Nest/Express use the same Nest `ws` adapter, `grpc-js` server, or in-memory custom transport outside HTTP. Those rows are independent repeats with different application configurations, not performance comparisons between Fastify and Express as non-HTTP transports. Efkit uses uWS for HTTP/WebSocket, `grpc-js` for gRPC and its in-memory adapter for Messaging.
- Every sample audits one real operation before warm-up: the input, exact order and number of hooks, token identity, and response or completed mock delivery. The audit is off during measurement. Each of the 36 cells ran 3 times in rotating order, one cell at a time, with 100 ms warm-up and 200 ms measured per sample.
- 8 closed-loop lanes, at most one operation per lane: HTTP/1.1 keep-alive connections, persistent WebSockets, and unary calls on a shared gRPC channel. Network clients and servers run in separate processes on loopback. Messaging measures in-process delivery from raw JSON bytes through dispatch completion; there is no broker, network, reply, retry, or publication.

## Median throughput at a glance

Higher is better. These are synthetic workloads, not estimates of application capacity.
The highest median throughput in each row is the baseline. Percentages show how
far each other stack falls below it (`(stack - baseline) / baseline × 100`).

| Transport | Profile    |      Efkit/uWS (ops/s) |   Nest/Fastify (ops/s) |   Nest/Express (ops/s) |
| --------- | ---------- | ---------------------: | ---------------------: | ---------------------: |
| HTTP      | Bare       |  **56,601 (baseline)** |        53,310 (-5.81%) |        51,182 (-9.57%) |
| HTTP      | Middleware |  **34,325 (baseline)** |        32,247 (-6.06%) |       27,993 (-18.45%) |
| HTTP      | DI         |       30,607 (-18.38%) |  **37,498 (baseline)** |       32,125 (-14.33%) |
| WebSocket | Bare       |  **99,957 (baseline)** |       76,010 (-23.96%) |       74,269 (-25.70%) |
| WebSocket | Middleware |  **69,564 (baseline)** |       30,650 (-55.94%) |       31,277 (-55.04%) |
| WebSocket | DI         |  **51,229 (baseline)** |       42,649 (-16.75%) |       45,345 (-11.49%) |
| gRPC      | Bare       |        19,873 (-3.22%) |  **20,534 (baseline)** |        20,174 (-1.75%) |
| gRPC      | Middleware |  **18,634 (baseline)** |        17,194 (-7.73%) |       16,179 (-13.17%) |
| gRPC      | DI         |        17,105 (-2.85%) |        17,317 (-1.65%) |  **17,607 (baseline)** |
| Messaging | Bare       |       351,449 (-1.68%) |       357,216 (-0.07%) | **357,449 (baseline)** |
| Messaging | Middleware | **139,900 (baseline)** |       55,707 (-60.18%) |       55,356 (-60.43%) |
| Messaging | DI         |       95,746 (-15.42%) | **113,199 (baseline)** |       110,405 (-2.47%) |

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
| HTTP      | Bare       | Efkit/uWS    |       56,601 |   55,204-58,047 |  0.118 |  0.540 |            40.99 |       11,324 / 11,613 / 11,044 |
| HTTP      | Bare       | Nest/Fastify |       53,310 |   35,618-61,413 |  0.117 |  0.590 |            49.31 |        7,134 / 12,288 / 10,672 |
| HTTP      | Bare       | Nest/Express |       51,182 |   49,266-53,599 |  0.116 |  0.555 |            51.19 |        10,242 / 10,730 / 9,859 |
| HTTP      | Middleware | Efkit/uWS    |       34,325 |   12,157-34,456 |  0.186 |  0.916 |            65.91 |          6,871 / 6,900 / 2,433 |
| HTTP      | Middleware | Nest/Fastify |       32,247 |   31,917-32,419 |  0.212 |  0.595 |            66.53 |          6,457 / 6,490 / 6,389 |
| HTTP      | Middleware | Nest/Express |       27,993 |   27,516-28,596 |  0.239 |  0.658 |            79.63 |          5,607 / 5,727 / 5,510 |
| HTTP      | DI         | Efkit/uWS    |       30,607 |   25,908-30,969 |  0.211 |  0.828 |            70.70 |          6,201 / 6,128 / 5,196 |
| HTTP      | DI         | Nest/Fastify |       37,498 |   36,848-38,415 |  0.184 |  0.461 |            58.56 |          7,377 / 7,507 / 7,689 |
| HTTP      | DI         | Nest/Express |       32,125 |   29,115-32,754 |  0.211 |  0.585 |            70.75 |          6,559 / 6,432 / 5,836 |
| WebSocket | Bare       | Efkit/uWS    |       99,957 |  85,327-103,474 |  0.062 |  0.375 |            20.62 |       20,128 / 20,701 / 17,082 |
| WebSocket | Bare       | Nest/Fastify |       76,010 |   69,022-80,733 |  0.082 |  0.331 |            30.26 |       15,208 / 16,153 / 13,810 |
| WebSocket | Bare       | Nest/Express |       74,269 |   70,421-79,066 |  0.082 |  0.350 |            30.44 |       15,825 / 14,860 / 14,091 |
| WebSocket | Middleware | Efkit/uWS    |       69,564 |   64,958-69,704 |  0.092 |  0.327 |            28.87 |       13,920 / 13,948 / 12,999 |
| WebSocket | Middleware | Nest/Fastify |       30,650 |   29,613-30,679 |  0.222 |  0.567 |            66.87 |          6,137 / 6,143 / 5,929 |
| WebSocket | Middleware | Nest/Express |       31,277 |   30,708-31,624 |  0.218 |  0.529 |            66.05 |          6,262 / 6,333 / 6,148 |
| WebSocket | DI         | Efkit/uWS    |       51,229 |   48,088-54,491 |  0.124 |  0.377 |            38.28 |        10,252 / 10,905 / 9,624 |
| WebSocket | DI         | Nest/Fastify |       42,649 |   39,645-44,198 |  0.152 |  0.525 |            57.08 |          8,535 / 7,935 / 8,848 |
| WebSocket | DI         | Nest/Express |       45,345 |   34,137-45,844 |  0.150 |  0.415 |            53.88 |          9,075 / 9,175 / 6,834 |
| gRPC      | Bare       | Efkit/uWS    |       19,873 |   19,499-20,673 |  0.347 |  2.428 |            81.35 |          3,904 / 4,141 / 3,976 |
| gRPC      | Bare       | Nest/Fastify |       20,534 |   20,179-20,675 |  0.337 |  1.553 |            81.24 |          4,043 / 4,112 / 4,139 |
| gRPC      | Bare       | Nest/Express |       20,174 |   18,632-20,514 |  0.347 |  1.294 |            77.35 |          3,728 / 4,040 / 4,104 |
| gRPC      | Middleware | Efkit/uWS    |       18,634 |   17,897-18,742 |  0.384 |  1.920 |            86.06 |          3,733 / 3,776 / 3,584 |
| gRPC      | Middleware | Nest/Fastify |       17,194 |   17,015-17,495 |  0.417 |  1.192 |           101.18 |          3,441 / 3,408 / 3,504 |
| gRPC      | Middleware | Nest/Express |       16,179 |   15,903-16,760 |  0.443 |  1.130 |           105.39 |          3,356 / 3,184 / 3,242 |
| gRPC      | DI         | Efkit/uWS    |       17,105 |   17,083-17,313 |  0.415 |  1.831 |            98.28 |          3,424 / 3,424 / 3,465 |
| gRPC      | DI         | Nest/Fastify |       17,317 |   17,152-17,431 |  0.415 |  1.358 |            98.50 |          3,488 / 3,464 / 3,432 |
| gRPC      | DI         | Nest/Express |       17,607 |   16,812-17,877 |  0.410 |  1.275 |            98.75 |          3,368 / 3,528 / 3,578 |
| Messaging | Bare       | Efkit/uWS    |      351,449 | 325,607-351,822 |  0.020 |  0.040 |             6.33 |       70,295 / 70,369 / 65,126 |
| Messaging | Bare       | Nest/Fastify |      357,216 | 336,289-360,917 |  0.021 |  0.047 |             5.97 |       72,192 / 71,456 / 67,264 |
| Messaging | Bare       | Nest/Express |      357,449 | 311,390-358,835 |  0.021 |  0.060 |             5.99 |       71,776 / 71,496 / 62,288 |
| Messaging | Middleware | Efkit/uWS    |      139,900 | 122,382-140,552 |  0.053 |  0.138 |            14.42 |       28,113 / 27,982 / 24,478 |
| Messaging | Middleware | Nest/Fastify |       55,707 |   42,139-56,147 |  0.135 |  0.304 |            38.20 |        11,144 / 11,232 / 8,440 |
| Messaging | Middleware | Nest/Express |       55,356 |   55,165-55,642 |  0.135 |  0.304 |            38.18 |       11,136 / 11,072 / 11,040 |
| Messaging | DI         | Efkit/uWS    |       95,746 |   89,529-98,459 |  0.078 |  0.224 |            21.13 |       19,694 / 19,151 / 17,907 |
| Messaging | DI         | Nest/Fastify |      113,199 | 108,546-114,907 |  0.066 |  0.176 |            19.41 |       22,648 / 22,984 / 21,712 |
| Messaging | DI         | Nest/Express |      110,405 |  99,695-113,710 |  0.066 |  0.182 |            19.96 |       22,744 / 22,088 / 19,944 |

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
| HTTP      | 1/map       |        57,864 (-3.89%) |  **60,205 (baseline)** |       51,832 (-13.91%) |
| WebSocket | 1/map       |  **98,170 (baseline)** |       76,350 (-22.23%) |       78,484 (-20.05%) |
| gRPC      | 1/map       |        19,698 (-3.14%) |  **20,337 (baseline)** |        20,174 (-0.80%) |
| Messaging | 1/map       |       353,822 (-1.99%) |       358,205 (-0.77%) | **360,997 (baseline)** |
| HTTP      | 1/pattern   |        55,599 (-7.30%) |  **59,975 (baseline)** |       50,921 (-15.10%) |
| WebSocket | 1/pattern   | **101,451 (baseline)** |       79,325 (-21.81%) |       77,715 (-23.40%) |
| gRPC      | 1/pattern   |        20,113 (-4.83%) |  **21,134 (baseline)** |        19,938 (-5.66%) |
| Messaging | 1/pattern   |       328,311 (-8.00%) | **356,878 (baseline)** |       347,166 (-2.72%) |
| HTTP      | 32/map      |  **58,988 (baseline)** |        56,782 (-3.74%) |       47,748 (-19.05%) |
| WebSocket | 32/map      |  **96,837 (baseline)** |       77,782 (-19.68%) |       78,816 (-18.61%) |
| gRPC      | 32/map      |        19,513 (-3.60%) |  **20,241 (baseline)** |        19,470 (-3.81%) |
| Messaging | 32/map      |       335,288 (-4.24%) |       337,442 (-3.62%) | **350,121 (baseline)** |
| HTTP      | 32/pattern  |        57,453 (-4.67%) |  **60,266 (baseline)** |       48,804 (-19.02%) |
| WebSocket | 32/pattern  | **100,916 (baseline)** |       78,234 (-22.48%) |       79,403 (-21.32%) |
| gRPC      | 32/pattern  |        20,470 (-1.38%) |  **20,756 (baseline)** |        20,166 (-2.84%) |
| Messaging | 32/pattern  |       316,057 (-9.84%) | **350,542 (baseline)** |       326,768 (-6.78%) |
| HTTP      | 512/map     |  **55,976 (baseline)** |       47,240 (-15.61%) |       27,675 (-50.56%) |
| WebSocket | 512/map     |  **97,092 (baseline)** |       73,088 (-24.72%) |       74,030 (-23.75%) |
| gRPC      | 512/map     |  **20,258 (baseline)** |        20,138 (-0.59%) |        19,891 (-1.81%) |
| Messaging | 512/map     |       325,412 (-9.08%) | **357,901 (baseline)** |       323,672 (-9.56%) |
| HTTP      | 512/pattern |  **56,849 (baseline)** |       47,866 (-15.80%) |       27,387 (-51.82%) |
| WebSocket | 512/pattern |  **88,965 (baseline)** |       70,638 (-20.60%) |       72,056 (-19.01%) |
| gRPC      | 512/pattern |        19,594 (-2.08%) |        19,899 (-0.55%) |  **20,009 (baseline)** |
| Messaging | 512/pattern |      302,390 (-13.12%) |       347,056 (-0.28%) | **348,035 (baseline)** |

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
| di=128/0  | Efkit/uWS    |       63,122 |   62,662-64,893 |  0.123 |  0.233 |            30.46 |        124 |       12,980 / 12,534 / 12,626 |
| di=128/0  | Nest/Fastify |      201,606 | 197,803-204,971 |  0.037 |  0.077 |             8.13 |         39 |       40,325 / 40,998 / 39,568 |
| di=0/32   | Efkit/uWS    |      478,433 | 454,524-507,668 |  0.016 |  0.033 |             4.08 | scope only |      95,693 / 101,541 / 90,913 |
| di=0/32   | Nest/Fastify |       26,907 |   26,607-27,036 |  0.252 |  1.163 |            79.73 |       1161 |          5,384 / 5,328 / 5,408 |
| di=128/32 | Efkit/uWS    |       62,292 |   61,139-62,996 |  0.123 |  0.229 |            30.39 |        125 |       12,600 / 12,229 / 12,460 |
| di=128/32 | Nest/Fastify |       23,568 |   23,075-23,854 |  0.292 |  1.076 |            90.06 |        265 |          4,776 / 4,616 / 4,720 |
