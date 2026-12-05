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

| Transport | Profile    |      Efkit/uWS (ops/s) |  Nest/Fastify (ops/s) | Nest/Express (ops/s) |
| --------- | ---------- | ---------------------: | --------------------: | -------------------: |
| HTTP      | Bare       |        75,233 (-4.17%) | **78,507 (baseline)** |     68,776 (-12.40%) |
| HTTP      | Middleware |  **46,712 (baseline)** |      38,063 (-18.51%) |     32,555 (-30.31%) |
| HTTP      | DI         |  **53,345 (baseline)** |       48,430 (-9.21%) |     37,621 (-29.48%) |
| WebSocket | Bare       | **116,990 (baseline)** |      88,070 (-24.72%) |     93,361 (-20.20%) |
| WebSocket | Middleware |  **77,891 (baseline)** |      34,633 (-55.54%) |     32,224 (-58.63%) |
| WebSocket | DI         |  **87,947 (baseline)** |      54,720 (-37.78%) |     52,644 (-40.14%) |
| gRPC      | Bare       |        23,930 (-4.23%) | **24,986 (baseline)** |      24,362 (-2.50%) |
| gRPC      | Middleware |  **22,578 (baseline)** |      19,187 (-15.02%) |     18,929 (-16.16%) |
| gRPC      | DI         |  **24,214 (baseline)** |      20,992 (-13.31%) |     20,810 (-14.06%) |
| Messaging | Bare       | **386,427 (baseline)** |      365,635 (-5.38%) |     371,371 (-3.90%) |
| Messaging | Middleware | **147,080 (baseline)** |      59,175 (-59.77%) |     59,084 (-59.83%) |
| Messaging | DI         | **193,470 (baseline)** |     117,062 (-39.49%) |    115,526 (-40.29%) |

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
| HTTP      | Bare       | Efkit/uWS    |       75,233 |   70,888-75,456 |  0.075 |  0.232 |            24.11 |       70,892 / 75,461 / 75,238 |
| HTTP      | Bare       | Nest/Fastify |       78,507 |   77,513-79,069 |  0.083 |  0.229 |            22.22 |       79,074 / 78,512 / 77,518 |
| HTTP      | Bare       | Nest/Express |       68,776 |   64,135-69,719 |  0.088 |  0.275 |            25.12 |       64,142 / 68,784 / 69,727 |
| HTTP      | Middleware | Efkit/uWS    |       46,712 |   46,196-47,757 |  0.127 |  0.413 |            40.01 |       46,203 / 46,718 / 47,764 |
| HTTP      | Middleware | Nest/Fastify |       38,063 |   38,043-40,505 |  0.183 |  0.446 |            46.85 |       40,513 / 38,055 / 38,071 |
| HTTP      | Middleware | Nest/Express |       32,555 |   30,675-32,959 |  0.209 |  0.509 |            56.17 |       30,679 / 32,562 / 32,965 |
| HTTP      | DI         | Efkit/uWS    |       53,345 |   52,161-53,625 |  0.108 |  0.368 |            35.32 |       52,168 / 53,632 / 53,352 |
| HTTP      | DI         | Nest/Fastify |       48,430 |   41,969-48,530 |  0.128 |  0.374 |            36.87 |       41,976 / 48,536 / 48,437 |
| HTTP      | DI         | Nest/Express |       37,621 |   35,771-37,639 |  0.186 |  0.449 |            48.47 |       35,778 / 37,632 / 37,647 |
| WebSocket | Bare       | Efkit/uWS    |      116,990 | 113,020-117,014 |  0.051 |  0.196 |            13.83 |    113,030 / 116,997 / 117,021 |
| WebSocket | Bare       | Nest/Fastify |       88,070 |   87,459-88,482 |  0.069 |  0.227 |            18.22 |       87,465 / 88,489 / 88,077 |
| WebSocket | Bare       | Nest/Express |       93,361 |   90,271-93,427 |  0.068 |  0.208 |            17.54 |       90,278 / 93,435 / 93,368 |
| WebSocket | Middleware | Efkit/uWS    |       77,891 |   75,956-78,282 |  0.082 |  0.249 |            20.86 |       75,964 / 78,289 / 77,899 |
| WebSocket | Middleware | Nest/Fastify |       34,633 |   34,346-35,109 |  0.199 |  0.479 |            48.40 |       34,354 / 34,640 / 35,117 |
| WebSocket | Middleware | Nest/Express |       32,224 |   32,024-34,121 |  0.200 |  0.584 |            49.55 |       32,288 / 34,127 / 32,031 |
| WebSocket | DI         | Efkit/uWS    |       87,947 |   86,687-90,243 |  0.070 |  0.251 |            18.56 |       87,954 / 90,248 / 86,704 |
| WebSocket | DI         | Nest/Fastify |       54,720 |   54,337-55,980 |  0.122 |  0.308 |            28.43 |       54,345 / 54,729 / 55,988 |
| WebSocket | DI         | Nest/Express |       52,644 |   50,924-55,890 |  0.123 |  0.344 |            31.81 |       52,652 / 51,922 / 55,898 |
| gRPC      | Bare       | Efkit/uWS    |       23,930 |   22,887-25,211 |  0.270 |  1.958 |            48.10 |       22,920 / 23,976 / 25,216 |
| gRPC      | Bare       | Nest/Fastify |       24,986 |   24,111-25,044 |  0.275 |  1.717 |            51.85 |       24,115 / 25,048 / 24,991 |
| gRPC      | Bare       | Nest/Express |       24,362 |   24,293-25,214 |  0.276 |  1.720 |            52.57 |       24,296 / 25,216 / 24,368 |
| gRPC      | Middleware | Efkit/uWS    |       22,578 |   22,046-23,271 |  0.304 |  1.701 |            55.02 |       22,584 / 23,272 / 22,048 |
| gRPC      | Middleware | Nest/Fastify |       19,187 |   19,038-19,274 |  0.365 |  1.123 |            70.70 |       19,040 / 19,192 / 19,280 |
| gRPC      | Middleware | Nest/Express |       18,929 |   18,745-19,247 |  0.367 |  1.206 |            71.96 |       18,933 / 19,248 / 18,749 |
| gRPC      | DI         | Efkit/uWS    |       24,214 |   23,614-24,375 |  0.288 |  1.793 |            50.76 |       23,616 / 24,379 / 24,272 |
| gRPC      | DI         | Nest/Fastify |       20,992 |   20,599-21,422 |  0.329 |  1.220 |            64.60 |       20,632 / 20,996 / 21,424 |
| gRPC      | DI         | Nest/Express |       20,810 |   19,651-21,119 |  0.331 |  1.306 |            64.87 |       19,656 / 20,815 / 21,121 |
| Messaging | Bare       | Efkit/uWS    |      386,427 | 381,862-391,914 |  0.019 |  0.033 |             4.90 |    381,868 / 386,432 / 391,920 |
| Messaging | Bare       | Nest/Fastify |      365,635 | 364,252-372,554 |  0.021 |  0.058 |             4.57 |    364,264 / 365,643 / 372,561 |
| Messaging | Bare       | Nest/Express |      371,371 | 366,587-371,901 |  0.021 |  0.036 |             4.52 |    366,595 / 371,379 / 371,910 |
| Messaging | Middleware | Efkit/uWS    |      147,080 | 140,246-147,325 |  0.052 |  0.085 |            11.67 |    147,083 / 140,249 / 147,328 |
| Messaging | Middleware | Nest/Fastify |       59,175 |   57,845-59,778 |  0.130 |  0.279 |            27.69 |       57,848 / 59,178 / 59,784 |
| Messaging | Middleware | Nest/Express |       59,084 |   58,148-59,168 |  0.130 |  0.283 |            27.66 |       58,152 / 59,173 / 59,088 |
| Messaging | DI         | Efkit/uWS    |      193,470 | 190,916-195,491 |  0.039 |  0.058 |             9.10 |    195,494 / 193,472 / 190,919 |
| Messaging | DI         | Nest/Fastify |      117,062 | 116,540-119,612 |  0.065 |  0.138 |            14.23 |    117,080 / 116,544 / 119,616 |
| Messaging | DI         | Nest/Express |      115,526 | 111,428-118,153 |  0.066 |  0.143 |            14.30 |    115,528 / 118,160 / 111,432 |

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
| HTTP      | 1/map       |        74,125 (-0.38%) |  **74,408 (baseline)** |        68,332 (-8.17%) |
| WebSocket | 1/map       | **115,794 (baseline)** |       90,561 (-21.79%) |       91,545 (-20.94%) |
| gRPC      | 1/map       |  **25,197 (baseline)** |        24,151 (-4.15%) |        24,813 (-1.53%) |
| Messaging | 1/map       | **385,257 (baseline)** |       369,577 (-4.07%) |       372,305 (-3.36%) |
| HTTP      | 1/pattern   |        75,271 (-3.47%) |  **77,981 (baseline)** |       69,265 (-11.18%) |
| WebSocket | 1/pattern   | **114,920 (baseline)** |       92,330 (-19.66%) |       91,039 (-20.78%) |
| gRPC      | 1/pattern   |  **25,319 (baseline)** |        24,531 (-3.11%) |        24,382 (-3.70%) |
| Messaging | 1/pattern   |       352,665 (-5.12%) |       368,911 (-0.75%) | **371,711 (baseline)** |
| HTTP      | 32/map      |        75,982 (-2.39%) |  **77,842 (baseline)** |       66,733 (-14.27%) |
| WebSocket | 32/map      | **117,097 (baseline)** |       90,417 (-22.78%) |       92,102 (-21.35%) |
| gRPC      | 32/map      |  **25,586 (baseline)** |        24,352 (-4.82%) |        24,669 (-3.59%) |
| Messaging | 32/map      | **381,441 (baseline)** |       371,538 (-2.60%) |       372,047 (-2.46%) |
| HTTP      | 32/pattern  |        75,360 (-2.98%) |  **77,677 (baseline)** |       66,780 (-14.03%) |
| WebSocket | 32/pattern  | **113,425 (baseline)** |       90,561 (-20.16%) |       91,418 (-19.40%) |
| gRPC      | 32/pattern  |  **25,846 (baseline)** |        24,375 (-5.69%) |        24,741 (-4.27%) |
| Messaging | 32/pattern  |       355,080 (-3.78%) | **369,033 (baseline)** |       368,452 (-0.16%) |
| HTTP      | 512/map     |  **74,111 (baseline)** |        71,785 (-3.14%) |       31,546 (-57.43%) |
| WebSocket | 512/map     | **114,437 (baseline)** |       89,958 (-21.39%) |       91,215 (-20.29%) |
| gRPC      | 512/map     |  **25,540 (baseline)** |        24,581 (-3.76%) |        25,020 (-2.04%) |
| Messaging | 512/map     |       368,529 (-0.89%) |       368,464 (-0.91%) | **371,842 (baseline)** |
| HTTP      | 512/pattern |  **73,613 (baseline)** |        69,004 (-6.26%) |       31,941 (-56.61%) |
| WebSocket | 512/pattern | **111,573 (baseline)** |       90,118 (-19.23%) |       90,565 (-18.83%) |
| gRPC      | 512/pattern |  **25,607 (baseline)** |        24,714 (-3.49%) |        24,735 (-3.41%) |
| Messaging | 512/pattern |       341,467 (-7.10%) |       366,802 (-0.21%) | **367,569 (baseline)** |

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
| di=128/0  | Efkit/uWS    |       70,597 |   67,913-71,784 |  0.110 |  0.178 |            22.57 |        111 |       67,914 / 71,786 / 70,599 |
| di=128/0  | Nest/Fastify |      216,178 | 210,028-222,613 |  0.035 |  0.070 |             7.22 |         36 |    210,032 / 216,183 / 222,617 |
| di=0/32   | Efkit/uWS    |      483,229 | 479,977-486,609 |  0.016 |  0.023 |             3.42 | scope only |    483,237 / 479,984 / 486,616 |
| di=0/32   | Nest/Fastify |       28,013 |   27,768-28,286 |  0.252 |  1.072 |            71.40 |       1116 |       27,776 / 28,288 / 28,016 |
| di=128/32 | Efkit/uWS    |       70,321 |   67,875-72,190 |  0.110 |  0.173 |            22.66 |        111 |       72,191 / 70,322 / 67,877 |
| di=128/32 | Nest/Fastify |       24,310 |   24,305-24,532 |  0.293 |  1.036 |            80.14 |        257 |       24,536 / 24,312 / 24,310 |
