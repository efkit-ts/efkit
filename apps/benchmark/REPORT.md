# Effex vs. NestJS: transport dispatch benchmark

Run on 2026-11-24 with Node v24.17.0 on
darwin 27.2.0 (arm64, Apple M5, 10 logical CPUs available).
Versions are pinned in the lockfile. See the [benchmark guide](./README.md) for reproduction.

## What ran

- **Bare:** no workload middleware and no DI lookups. The parity scopes below stay enabled. HTTP sends no request body; gRPC protobuf and WebSocket/messaging JSON are required wire codecs.
- **Middleware:** 48 independent no-op handlers across guard/validate/result (16 each) or validate/result for WebSocket and Messaging (24 each).
- **DI:** 6 no-op handlers across the same stages, plus 128 distinct singleton token lookups in the application handler on every operation. This times runtime lookup, not constructor injection, service construction, or request-scoped providers.
- Across all transports, Effex uses native Effect lifecycle scopes and Nest uses `nestjs-cls` (`ClsModule`), isolated stores, IDs, timestamps, and disposable stacks. HTTP and gRPC use one application scope. WebSocket and Messaging run the flat topology (transport plan item 3): one admitted operation per frame/record with no enclosing delivery scope — a documented topology change, audited as such. Nest keeps its nested CLS scopes (connection → message), and its audit still asserts that nesting. On both stacks, two overlapping audit operations verify scope topology, context isolation and propagation across an asynchronous boundary, and handler cleanup before completion. See the [parity guide](./README.md#feature-parity) for remaining differences.
- HTTP uses the same case-sensitive routing with significant trailing slashes and one parsed query string. Loaded HTTP uses each stack's JSON parser with a 1 MiB limit and no shape constraints. All three send HTTP 200 with a JSON reply. Effex skips its duplicate response-stage check; native response checks remain. No application logging, validation schemas, auth, compression, or business logic were added.
- Nest/Fastify and Nest/Express use the same Nest `ws` adapter, `grpc-js` server, or in-memory custom transport outside HTTP. Those rows are independent repeats with different application configurations, not performance comparisons between Fastify and Express as non-HTTP transports. Effex uses uWS for HTTP/WebSocket, `grpc-js` for gRPC and its in-memory adapter for Messaging.
- Every sample audits one real operation before warm-up: the input, exact order and number of hooks, token identity, and response or completed mock delivery. The audit is off during measurement. Each of the 36 cells ran 7 times in rotating order, one cell at a time, with 500 ms warm-up and 1000 ms measured per sample.
- 8 closed-loop lanes, at most one operation per lane: HTTP/1.1 keep-alive connections, persistent WebSockets, and unary calls on a shared gRPC channel. Network clients and servers run in separate processes on loopback. Messaging measures in-process delivery from raw JSON bytes through dispatch completion; there is no broker, network, reply, retry, or publication.

## Median throughput at a glance

Higher is better. These are synthetic workloads, not estimates of application capacity.
The highest median throughput in each row is the baseline. Percentages show how
far each other stack falls below it (`(stack - baseline) / baseline × 100`).

| Transport | Profile    |      Effex/uWS (ops/s) |  Nest/Fastify (ops/s) | Nest/Express (ops/s) |
| --------- | ---------- | ---------------------: | --------------------: | -------------------: |
| HTTP      | Bare       |        71,312 (-1.65%) | **72,512 (baseline)** |     64,875 (-10.53%) |
| HTTP      | Middleware |  **46,939 (baseline)** |      37,002 (-21.17%) |     31,416 (-33.07%) |
| HTTP      | DI         |  **53,687 (baseline)** |      46,191 (-13.96%) |     35,923 (-33.09%) |
| WebSocket | Bare       | **110,836 (baseline)** |      85,575 (-22.79%) |     88,905 (-19.79%) |
| WebSocket | Middleware |  **69,684 (baseline)** |      33,660 (-51.70%) |     33,363 (-52.12%) |
| WebSocket | DI         |  **90,083 (baseline)** |      52,365 (-41.87%) |     53,322 (-40.81%) |
| gRPC      | Bare       |  **24,711 (baseline)** |       24,096 (-2.49%) |      24,080 (-2.55%) |
| gRPC      | Middleware |  **22,030 (baseline)** |      19,096 (-13.32%) |     18,619 (-15.48%) |
| gRPC      | DI         |  **23,466 (baseline)** |      20,421 (-12.97%) |     20,359 (-13.24%) |
| Messaging | Bare       | **366,807 (baseline)** |      364,114 (-0.73%) |     364,723 (-0.57%) |
| Messaging | Middleware | **140,934 (baseline)** |      57,119 (-59.47%) |     57,575 (-59.15%) |
| Messaging | DI         | **207,048 (baseline)** |     112,698 (-45.57%) |    116,651 (-43.66%) |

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

| Transport | Profile    | Stack        | Median ops/s |     Range ops/s | p50 ms | p99 ms | Server CPU µs/op |                                      Completed operations per round |
| --------- | ---------- | ------------ | -----------: | --------------: | -----: | -----: | ---------------: | ------------------------------------------------------------------: |
| HTTP      | Bare       | Effex/uWS    |       71,312 |   66,802-73,269 |  0.081 |  0.260 |            24.66 |        69,278 / 66,832 / 72,464 / 70,161 / 71,316 / 71,585 / 73,283 |
| HTTP      | Bare       | Nest/Fastify |       72,512 |   63,340-75,401 |  0.100 |  0.267 |            23.76 |        75,412 / 63,344 / 71,033 / 72,516 / 73,121 / 71,925 / 75,057 |
| HTTP      | Bare       | Nest/Express |       64,875 |   63,258-65,943 |  0.101 |  0.304 |            26.49 |        65,733 / 63,406 / 65,949 / 64,216 / 64,880 / 65,950 / 63,270 |
| HTTP      | Middleware | Effex/uWS    |       46,939 |   42,620-48,035 |  0.127 |  0.409 |            39.69 |        42,626 / 44,184 / 48,041 / 46,942 / 46,946 / 47,308 / 47,502 |
| HTTP      | Middleware | Nest/Fastify |       37,002 |   36,508-37,676 |  0.186 |  0.441 |            48.35 |        36,515 / 37,199 / 37,683 / 37,010 / 36,860 / 36,611 / 37,487 |
| HTTP      | Middleware | Nest/Express |       31,416 |   31,116-33,026 |  0.216 |  0.535 |            58.17 |        31,181 / 33,036 / 31,423 / 31,124 / 31,355 / 31,447 / 32,342 |
| HTTP      | DI         | Effex/uWS    |       53,687 |   51,517-54,243 |  0.108 |  0.365 |            35.02 |        53,587 / 51,523 / 53,759 / 53,547 / 54,250 / 54,107 / 54,169 |
| HTTP      | DI         | Nest/Fastify |       46,191 |   44,797-46,790 |  0.140 |  0.406 |            38.83 |        44,810 / 46,433 / 46,198 / 45,152 / 45,633 / 46,290 / 46,795 |
| HTTP      | DI         | Nest/Express |       35,923 |   35,485-36,955 |  0.189 |  0.463 |            50.58 |        35,930 / 35,672 / 36,962 / 35,830 / 36,352 / 35,497 / 36,436 |
| WebSocket | Bare       | Effex/uWS    |      110,836 |  98,777-115,636 |  0.058 |  0.194 |            14.37 |  112,262 / 98,785 / 113,229 / 108,827 / 110,842 / 110,660 / 115,642 |
| WebSocket | Bare       | Nest/Fastify |       85,575 |   84,313-88,603 |  0.071 |  0.236 |            18.81 |        86,310 / 85,582 / 84,857 / 88,612 / 84,507 / 84,320 / 86,447 |
| WebSocket | Bare       | Nest/Express |       88,905 |   81,870-89,832 |  0.071 |  0.216 |            18.32 |        84,591 / 84,347 / 89,713 / 81,876 / 88,914 / 88,973 / 89,840 |
| WebSocket | Middleware | Effex/uWS    |       69,684 |   63,405-74,680 |  0.085 |  0.369 |            22.15 |        69,691 / 72,151 / 74,687 / 66,408 / 74,247 / 63,428 / 67,848 |
| WebSocket | Middleware | Nest/Fastify |       33,660 |   33,301-34,177 |  0.203 |  0.478 |            49.85 |        33,671 / 33,979 / 34,184 / 33,499 / 33,581 / 33,308 / 33,850 |
| WebSocket | Middleware | Nest/Express |       33,363 |   31,261-33,660 |  0.203 |  0.487 |            49.97 |        33,518 / 33,370 / 31,268 / 33,668 / 33,501 / 33,090 / 33,229 |
| WebSocket | DI         | Effex/uWS    |       90,083 |   85,848-92,618 |  0.068 |  0.222 |            17.88 |        91,422 / 86,611 / 86,672 / 90,091 / 85,855 / 90,242 / 92,624 |
| WebSocket | DI         | Nest/Fastify |       52,365 |   47,476-53,865 |  0.125 |  0.346 |            31.99 |        52,739 / 52,372 / 53,872 / 51,355 / 53,097 / 47,482 / 48,966 |
| WebSocket | DI         | Nest/Express |       53,322 |   49,903-54,328 |  0.125 |  0.319 |            31.21 |        49,909 / 50,550 / 53,727 / 52,815 / 53,329 / 54,297 / 54,335 |
| gRPC      | Bare       | Effex/uWS    |       24,711 |   20,392-25,209 |  0.272 |  2.070 |            48.11 |        20,395 / 24,800 / 24,712 / 22,864 / 24,243 / 24,992 / 25,212 |
| gRPC      | Bare       | Nest/Fastify |       24,096 |   22,676-24,422 |  0.283 |  1.850 |            54.08 |        22,680 / 24,100 / 24,256 / 23,779 / 24,202 / 23,216 / 24,425 |
| gRPC      | Bare       | Nest/Express |       24,080 |   23,426-24,659 |  0.283 |  1.810 |            53.77 |        23,444 / 23,431 / 24,084 / 24,184 / 24,096 / 23,638 / 24,664 |
| gRPC      | Middleware | Effex/uWS    |       22,030 |   21,421-22,660 |  0.313 |  1.737 |            56.99 |        22,032 / 22,664 / 22,532 / 21,824 / 21,424 / 21,706 / 22,304 |
| gRPC      | Middleware | Nest/Fastify |       19,096 |   17,706-19,565 |  0.364 |  1.260 |            73.36 |        17,710 / 18,504 / 19,223 / 19,256 / 19,168 / 18,488 / 19,568 |
| gRPC      | Middleware | Nest/Express |       18,619 |   16,958-19,051 |  0.372 |  1.330 |            77.70 |        16,960 / 18,808 / 18,624 / 18,344 / 19,056 / 18,610 / 18,744 |
| gRPC      | DI         | Effex/uWS    |       23,466 |   23,076-24,162 |  0.295 |  1.932 |            52.09 |        23,080 / 23,472 / 23,168 / 23,464 / 23,744 / 23,734 / 24,167 |
| gRPC      | DI         | Nest/Fastify |       20,421 |   18,765-20,838 |  0.336 |  1.546 |            67.85 |        18,768 / 20,752 / 20,856 / 20,424 / 20,284 / 20,024 / 20,824 |
| gRPC      | DI         | Nest/Express |       20,359 |   18,332-20,711 |  0.339 |  1.507 |            67.64 |        18,336 / 20,584 / 20,361 / 20,224 / 20,096 / 20,504 / 20,712 |
| Messaging | Bare       | Effex/uWS    |      366,807 | 336,141-371,956 |  0.020 |  0.035 |             5.17 | 336,148 / 344,091 / 371,963 / 367,125 / 363,463 / 369,622 / 366,814 |
| Messaging | Bare       | Nest/Fastify |      364,114 | 339,158-366,719 |  0.021 |  0.038 |             4.60 | 339,168 / 352,200 / 364,120 / 362,888 / 365,194 / 365,784 / 366,728 |
| Messaging | Bare       | Nest/Express |      364,723 | 316,121-366,779 |  0.021 |  0.040 |             4.60 | 329,256 / 316,128 / 365,008 / 364,357 / 366,788 / 365,560 / 364,733 |
| Messaging | Middleware | Effex/uWS    |      140,934 | 127,964-145,245 |  0.053 |  0.086 |            12.12 | 127,966 / 136,820 / 142,606 / 142,153 / 140,938 / 137,757 / 145,248 |
| Messaging | Middleware | Nest/Fastify |       57,119 |   56,049-57,898 |  0.134 |  0.314 |            28.77 |        56,160 / 56,056 / 56,920 / 57,121 / 57,904 / 57,408 / 57,536 |
| Messaging | Middleware | Nest/Express |       57,575 |   51,992-58,235 |  0.132 |  0.310 |            28.58 |        51,999 / 58,171 / 58,240 / 57,368 / 57,578 / 57,296 / 58,040 |
| Messaging | DI         | Effex/uWS    |      207,048 | 192,846-211,834 |  0.036 |  0.059 |             8.36 | 197,433 / 192,849 / 211,026 / 207,052 / 210,074 / 206,608 / 211,838 |
| Messaging | DI         | Nest/Fastify |      112,698 | 110,612-116,455 |  0.067 |  0.146 |            14.74 | 110,616 / 112,408 / 112,704 / 111,016 / 115,344 / 116,040 / 116,464 |
| Messaging | DI         | Nest/Express |      116,651 |  98,826-117,659 |  0.065 |  0.143 |            14.17 |  98,832 / 111,785 / 117,640 / 116,656 / 116,856 / 116,264 / 117,664 |

## Event-count batches (Bare)

How dispatch scales with the number of registered handlers (1/32/512), on
every stack. Each side registers one handler per event: HTTP mixes literal
and parameterized routes, ws/messaging mix literal events and trie patterns,
gRPC generates N proto methods. Nest matches ws/messaging events exactly, so
its pattern rows register the concrete event names; the difference between
map and pattern dispatch is itself what these rows measure. Effex selector
costs: HTTP holds bootstrap-prebound lifecycles; ws/messaging/gRPC dispatch
through per-adapter, namespace-partitioned tries. Same audits and lanes as
the published matrix; misses are covered by the selector microbenchmark.

| Transport | Count/Mix   |      Effex/uWS (ops/s) |   Nest/Fastify (ops/s) |   Nest/Express (ops/s) |
| --------- | ----------- | ---------------------: | ---------------------: | ---------------------: |
| HTTP      | 1/map       |        71,177 (-2.62%) |  **73,094 (baseline)** |       65,711 (-10.10%) |
| WebSocket | 1/map       | **110,133 (baseline)** |       84,874 (-22.94%) |       87,257 (-20.77%) |
| gRPC      | 1/map       |  **24,447 (baseline)** |        23,671 (-3.17%) |        23,784 (-2.71%) |
| Messaging | 1/map       | **367,107 (baseline)** |       361,545 (-1.52%) |       359,097 (-2.18%) |
| HTTP      | 1/pattern   |        71,294 (-1.75%) |  **72,565 (baseline)** |       64,995 (-10.43%) |
| WebSocket | 1/pattern   | **106,742 (baseline)** |       86,550 (-18.92%) |       86,233 (-19.21%) |
| gRPC      | 1/pattern   |  **24,576 (baseline)** |        23,772 (-3.27%) |        23,808 (-3.12%) |
| Messaging | 1/pattern   |       336,790 (-7.71%) |       362,288 (-0.72%) | **364,920 (baseline)** |
| HTTP      | 32/map      |        71,024 (-2.87%) |  **73,122 (baseline)** |       63,453 (-13.22%) |
| WebSocket | 32/map      | **111,443 (baseline)** |       85,741 (-23.06%) |       86,954 (-21.97%) |
| gRPC      | 32/map      |  **24,488 (baseline)** |        23,676 (-3.32%) |        23,859 (-2.57%) |
| Messaging | 32/map      |       359,228 (-1.69%) |       358,226 (-1.97%) | **365,411 (baseline)** |
| HTTP      | 32/pattern  |        71,291 (-2.75%) |  **73,310 (baseline)** |       62,577 (-14.64%) |
| WebSocket | 32/pattern  | **108,721 (baseline)** |       86,427 (-20.50%) |       86,483 (-20.45%) |
| gRPC      | 32/pattern  |  **24,487 (baseline)** |        23,817 (-2.74%) |        23,866 (-2.54%) |
| Messaging | 32/pattern  |       341,111 (-5.24%) | **359,986 (baseline)** |       359,593 (-0.11%) |
| HTTP      | 512/map     |  **69,373 (baseline)** |        68,735 (-0.92%) |       30,653 (-55.81%) |
| WebSocket | 512/map     | **112,069 (baseline)** |       85,828 (-23.42%) |       86,052 (-23.21%) |
| gRPC      | 512/map     |  **25,024 (baseline)** |        23,439 (-6.33%) |        23,820 (-4.81%) |
| Messaging | 512/map     |       359,139 (-1.16%) | **363,354 (baseline)** |       360,183 (-0.87%) |
| HTTP      | 512/pattern |  **69,860 (baseline)** |        68,019 (-2.63%) |       30,667 (-56.10%) |
| WebSocket | 512/pattern | **108,874 (baseline)** |       87,262 (-19.85%) |       86,309 (-20.73%) |
| gRPC      | 512/pattern |  **24,821 (baseline)** |        24,118 (-2.83%) |        23,702 (-4.51%) |
| Messaging | 512/pattern |       335,699 (-7.60%) | **363,323 (baseline)** |       359,496 (-1.05%) |

## DI-only resolution batches

Plan item 1.0: isolated container speed with no handlers' hooks and no
transport. One operation creates a scope, resolves its tokens through the
stack's real container surface, and disposes the scope; registration is
startup-time and excluded. Effex drives a minimal compiled message lifecycle
(the container has no bare scoped-resolve API) and resolves the N singletons
through the handler's constructor-injected owner-scoped `DIContainer` view.
Nest resolves the N singletons through `ModuleRef.get` and the M providers
through `ModuleRef.resolve(token, ContextIdFactory.create())` in a real
application context. Effex registers no request-scoped providers — that
asymmetry is a recorded plan finding, so `ns/resolve` divides by N+M for Nest
and by N for Effex (`scope only` when an Effex cell resolves nothing). Same
audits (token identity, scoped isolation across overlapping operations,
disposal before completion) and lanes as the matrix.

| Mix       | Stack        | Median ops/s |     Range ops/s | p50 ms | p99 ms | Server CPU µs/op | ns/resolve |                                      Completed operations per round |
| --------- | ------------ | -----------: | --------------: | -----: | -----: | ---------------: | ---------: | ------------------------------------------------------------------: |
| di=128/0  | Effex/uWS    |       66,061 |   62,637-66,941 |  0.117 |  0.181 |            24.15 |        118 |        62,638 / 64,072 / 65,469 / 66,424 / 66,063 / 66,943 / 66,381 |
| di=128/0  | Nest/Fastify |      205,794 | 198,925-209,628 |  0.037 |  0.072 |             7.57 |         38 | 198,934 / 209,249 / 202,613 / 205,798 / 209,633 / 202,905 / 207,517 |
| di=0/32   | Effex/uWS    |      499,850 | 464,372-505,992 |  0.015 |  0.026 |             3.33 | scope only | 464,382 / 471,477 / 499,858 / 502,332 / 500,823 / 492,272 / 506,005 |
| di=0/32   | Nest/Fastify |       27,390 |   25,932-27,719 |  0.255 |  1.172 |            73.97 |       1141 |        27,392 / 27,720 / 27,016 / 27,464 / 25,944 / 27,496 / 27,176 |
| di=128/32 | Effex/uWS    |       66,134 |   62,889-67,503 |  0.115 |  0.180 |            24.02 |        118 |        62,891 / 64,652 / 64,132 / 67,504 / 67,443 / 67,190 / 66,136 |
| di=128/32 | Nest/Fastify |       24,132 |   23,567-24,321 |  0.294 |  1.131 |            81.42 |        259 |        23,568 / 24,136 / 23,792 / 23,968 / 24,328 / 24,240 / 24,200 |
