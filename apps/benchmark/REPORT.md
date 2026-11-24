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
| HTTP      | Bare       |        72,116 (-1.89%) | **73,504 (baseline)** |      66,605 (-9.39%) |
| HTTP      | Middleware |  **47,048 (baseline)** |      36,878 (-21.62%) |     31,703 (-32.61%) |
| HTTP      | DI         |  **55,194 (baseline)** |      46,420 (-15.90%) |     36,379 (-34.09%) |
| WebSocket | Bare       | **112,477 (baseline)** |      86,243 (-23.32%) |     90,284 (-19.73%) |
| WebSocket | Middleware |  **74,531 (baseline)** |      33,579 (-54.95%) |     33,347 (-55.26%) |
| WebSocket | DI         |  **89,282 (baseline)** |      53,227 (-40.38%) |     52,480 (-41.22%) |
| gRPC      | Bare       |        24,337 (-0.35%) | **24,423 (baseline)** |      24,238 (-0.75%) |
| gRPC      | Middleware |  **22,310 (baseline)** |      19,197 (-13.95%) |     18,532 (-16.93%) |
| gRPC      | DI         |  **23,235 (baseline)** |      20,607 (-11.31%) |     20,714 (-10.85%) |
| Messaging | Bare       | **369,462 (baseline)** |      365,374 (-1.11%) |     362,503 (-1.88%) |
| Messaging | Middleware | **141,823 (baseline)** |      57,685 (-59.33%) |     57,524 (-59.44%) |
| Messaging | DI         | **210,565 (baseline)** |     115,613 (-45.09%) |    115,342 (-45.22%) |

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
| HTTP      | Bare       | Effex/uWS    |       72,116 |   64,376-74,825 |  0.078 |  0.307 |            24.42 |        64,380 / 72,498 / 74,309 / 72,048 / 72,125 / 74,829 / 65,657 |
| HTTP      | Bare       | Nest/Fastify |       73,504 |   71,510-77,062 |  0.100 |  0.313 |            23.50 |        71,514 / 74,157 / 72,504 / 73,513 / 73,589 / 77,066 / 72,554 |
| HTTP      | Bare       | Nest/Express |       66,605 |   63,160-67,985 |  0.096 |  0.282 |            26.01 |        67,628 / 66,612 / 66,718 / 63,168 / 65,219 / 67,991 / 64,907 |
| HTTP      | Middleware | Effex/uWS    |       47,048 |   45,679-47,753 |  0.126 |  0.393 |            39.60 |        47,760 / 47,101 / 47,327 / 46,306 / 45,692 / 47,253 / 45,685 |
| HTTP      | Middleware | Nest/Fastify |       36,878 |   35,997-37,473 |  0.186 |  0.476 |            49.03 |        36,946 / 36,884 / 37,481 / 36,005 / 36,253 / 37,145 / 36,264 |
| HTTP      | Middleware | Nest/Express |       31,703 |   31,096-32,179 |  0.215 |  0.524 |            57.47 |        32,136 / 32,009 / 32,186 / 31,155 / 31,103 / 31,711 / 31,392 |
| HTTP      | DI         | Effex/uWS    |       55,194 |   53,275-55,655 |  0.106 |  0.317 |            34.11 |        55,662 / 54,947 / 55,422 / 55,201 / 54,339 / 55,577 / 53,280 |
| HTTP      | DI         | Nest/Fastify |       46,420 |   45,749-48,263 |  0.139 |  0.373 |            38.53 |        45,756 / 46,790 / 46,205 / 47,561 / 45,816 / 48,270 / 46,427 |
| HTTP      | DI         | Nest/Express |       36,379 |   35,626-37,394 |  0.188 |  0.455 |            50.03 |        37,401 / 35,703 / 36,386 / 36,762 / 35,946 / 37,004 / 35,633 |
| WebSocket | Bare       | Effex/uWS    |      112,477 | 110,380-114,684 |  0.056 |  0.194 |            14.08 | 112,484 / 111,945 / 113,486 / 116,279 / 111,226 / 114,690 / 110,386 |
| WebSocket | Bare       | Nest/Fastify |       86,243 |   83,956-91,528 |  0.069 |  0.225 |            18.54 |        84,601 / 83,963 / 86,251 / 91,535 / 89,033 / 87,823 / 86,108 |
| WebSocket | Bare       | Nest/Express |       90,284 |   86,280-92,033 |  0.070 |  0.207 |            17.98 |        89,509 / 86,287 / 90,292 / 90,921 / 90,661 / 92,040 / 89,219 |
| WebSocket | Middleware | Effex/uWS    |       74,531 |   72,475-77,128 |  0.084 |  0.294 |            21.42 |        72,513 / 72,482 / 74,539 / 75,507 / 77,135 / 75,732 / 74,194 |
| WebSocket | Middleware | Nest/Fastify |       33,579 |   31,621-34,417 |  0.201 |  0.484 |            49.64 |        34,126 / 33,586 / 31,628 / 31,698 / 34,422 / 34,424 / 33,481 |
| WebSocket | Middleware | Nest/Express |       33,347 |   30,948-34,202 |  0.201 |  0.512 |            49.38 |        32,956 / 33,830 / 33,467 / 34,209 / 33,961 / 30,956 / 31,549 |
| WebSocket | DI         | Effex/uWS    |       89,282 |   82,376-92,106 |  0.067 |  0.260 |            17.65 |        89,288 / 82,463 / 92,114 / 86,373 / 91,814 / 90,210 / 86,536 |
| WebSocket | DI         | Nest/Fastify |       53,227 |   45,158-55,218 |  0.125 |  0.323 |            30.28 |        46,657 / 53,234 / 54,620 / 45,164 / 55,225 / 54,239 / 52,970 |
| WebSocket | DI         | Nest/Express |       52,480 |   45,295-54,348 |  0.127 |  0.334 |            31.90 |        45,301 / 52,490 / 54,230 / 53,750 / 51,747 / 54,355 / 52,289 |
| gRPC      | Bare       | Effex/uWS    |       24,337 |   23,143-25,003 |  0.275 |  2.080 |            49.00 |        23,147 / 24,088 / 24,328 / 24,342 / 24,856 / 25,024 / 24,424 |
| gRPC      | Bare       | Nest/Fastify |       24,423 |   23,574-24,671 |  0.280 |  1.753 |            52.93 |        23,577 / 24,088 / 24,425 / 24,464 / 24,672 / 24,608 / 23,984 |
| gRPC      | Bare       | Nest/Express |       24,238 |   23,340-24,597 |  0.283 |  1.807 |            53.82 |        23,611 / 24,016 / 24,264 / 24,536 / 24,600 / 24,241 / 23,344 |
| gRPC      | Middleware | Effex/uWS    |       22,310 |   21,176-22,625 |  0.312 |  1.680 |            57.01 |        22,130 / 22,112 / 21,181 / 22,312 / 22,632 / 22,624 / 22,331 |
| gRPC      | Middleware | Nest/Fastify |       19,197 |   18,678-19,374 |  0.364 |  1.285 |            73.02 |        18,680 / 19,152 / 19,200 / 19,344 / 19,384 / 19,376 / 18,946 |
| gRPC      | Middleware | Nest/Express |       18,532 |   18,086-19,160 |  0.372 |  1.369 |            74.66 |        18,088 / 18,216 / 18,313 / 19,120 / 18,962 / 19,164 / 18,536 |
| gRPC      | DI         | Effex/uWS    |       23,235 |   21,583-24,044 |  0.297 |  1.942 |            53.59 |        21,584 / 23,240 / 23,224 / 24,048 / 22,238 / 23,307 / 23,832 |
| gRPC      | DI         | Nest/Fastify |       20,607 |   19,844-20,970 |  0.333 |  1.385 |            67.81 |        20,648 / 19,848 / 19,888 / 20,784 / 20,016 / 20,830 / 20,974 |
| gRPC      | DI         | Nest/Express |       20,714 |   20,120-20,942 |  0.333 |  1.397 |            67.05 |        20,745 / 20,123 / 20,322 / 20,701 / 20,838 / 20,944 / 20,768 |
| Messaging | Bare       | Effex/uWS    |      369,462 | 357,908-380,473 |  0.019 |  0.035 |             5.05 | 380,480 / 357,914 / 367,759 / 369,468 / 366,113 / 379,220 / 372,401 |
| Messaging | Bare       | Nest/Fastify |      365,374 | 364,515-370,294 |  0.021 |  0.043 |             4.60 | 365,083 / 364,527 / 365,384 / 367,256 / 364,523 / 367,848 / 370,304 |
| Messaging | Bare       | Nest/Express |      362,503 | 357,135-370,762 |  0.021 |  0.045 |             4.61 | 357,144 / 358,697 / 361,680 / 369,928 / 362,512 / 370,773 / 364,080 |
| Messaging | Middleware | Effex/uWS    |      141,823 | 140,086-145,027 |  0.053 |  0.086 |            12.07 | 140,089 / 141,077 / 141,826 / 143,182 / 141,027 / 143,106 / 145,030 |
| Messaging | Middleware | Nest/Fastify |       57,685 |   56,423-58,520 |  0.132 |  0.313 |            28.36 |        57,346 / 56,424 / 57,688 / 58,328 / 57,400 / 58,528 / 57,768 |
| Messaging | Middleware | Nest/Express |       57,524 |   55,641-58,245 |  0.132 |  0.309 |            28.44 |        57,032 / 55,648 / 57,472 / 57,864 / 57,688 / 58,248 / 57,528 |
| Messaging | DI         | Effex/uWS    |      210,565 | 206,366-215,810 |  0.035 |  0.060 |             8.22 | 207,095 / 212,980 / 207,468 / 206,369 / 210,568 / 212,713 / 215,814 |
| Messaging | DI         | Nest/Fastify |      115,613 | 114,328-118,057 |  0.065 |  0.146 |            14.34 | 115,088 / 114,520 / 117,080 / 116,288 / 114,342 / 118,064 / 115,616 |
| Messaging | DI         | Nest/Express |      115,342 | 114,590-117,385 |  0.066 |  0.144 |            14.31 | 114,888 / 115,200 / 115,464 / 116,480 / 114,592 / 117,392 / 115,344 |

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
| HTTP      | 1/map       |        71,710 (-4.51%) |  **75,096 (baseline)** |       66,730 (-11.14%) |
| WebSocket | 1/map       | **112,359 (baseline)** |       88,389 (-21.33%) |       87,684 (-21.96%) |
| gRPC      | 1/map       |  **24,329 (baseline)** |        23,902 (-1.75%) |        23,760 (-2.34%) |
| Messaging | 1/map       | **371,749 (baseline)** |       364,210 (-2.03%) |       366,189 (-1.50%) |
| HTTP      | 1/pattern   |        72,618 (-2.67%) |  **74,610 (baseline)** |       66,358 (-11.06%) |
| WebSocket | 1/pattern   | **108,355 (baseline)** |       88,968 (-17.89%) |       86,893 (-19.81%) |
| gRPC      | 1/pattern   |  **24,524 (baseline)** |        24,093 (-1.76%) |        23,842 (-2.78%) |
| Messaging | 1/pattern   |       347,161 (-5.70%) | **368,133 (baseline)** |       366,470 (-0.45%) |
| HTTP      | 32/map      |        72,687 (-3.24%) |  **75,124 (baseline)** |       63,849 (-15.01%) |
| WebSocket | 32/map      | **113,114 (baseline)** |       87,865 (-22.32%) |       88,823 (-21.48%) |
| gRPC      | 32/map      |  **24,987 (baseline)** |        23,943 (-4.18%) |        24,051 (-3.75%) |
| Messaging | 32/map      | **372,042 (baseline)** |       365,658 (-1.72%) |       366,619 (-1.46%) |
| HTTP      | 32/pattern  |        73,563 (-0.89%) |  **74,221 (baseline)** |       63,382 (-14.60%) |
| WebSocket | 32/pattern  | **109,232 (baseline)** |       88,690 (-18.81%) |       86,913 (-20.43%) |
| gRPC      | 32/pattern  |  **24,997 (baseline)** |        23,855 (-4.57%) |        23,713 (-5.14%) |
| Messaging | 32/pattern  |       342,760 (-6.31%) | **365,849 (baseline)** |       365,786 (-0.02%) |
| HTTP      | 512/map     |        68,453 (-1.69%) |  **69,628 (baseline)** |       30,431 (-56.29%) |
| WebSocket | 512/map     | **111,238 (baseline)** |       84,900 (-23.68%) |       85,997 (-22.69%) |
| gRPC      | 512/map     |  **24,933 (baseline)** |        23,886 (-4.20%) |        24,188 (-2.99%) |
| Messaging | 512/map     |       364,058 (-0.72%) |       364,519 (-0.59%) | **366,683 (baseline)** |
| HTTP      | 512/pattern |  **70,477 (baseline)** |        69,460 (-1.44%) |       30,925 (-56.12%) |
| WebSocket | 512/pattern | **108,003 (baseline)** |       69,332 (-35.80%) |       87,408 (-19.07%) |
| gRPC      | 512/pattern |  **24,549 (baseline)** |        24,217 (-1.35%) |        23,854 (-2.83%) |
| Messaging | 512/pattern |       336,462 (-7.49%) |       357,062 (-1.82%) | **363,695 (baseline)** |
