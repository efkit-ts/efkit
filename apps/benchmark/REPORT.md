# Effex vs. NestJS: transport dispatch benchmark

Run on 2026-11-23 with Node v24.17.0 on
darwin 27.2.0 (arm64, Apple M5, 10 logical CPUs available).
Versions are pinned in the lockfile. See the [benchmark guide](./README.md) for reproduction.

## What ran

- **Bare:** no workload middleware and no DI lookups. The parity scopes below stay enabled. HTTP sends no request body; gRPC protobuf and WebSocket/messaging JSON are required wire codecs.
- **Middleware:** 48 independent no-op handlers across guard/validate/result (16 each) or validate/result for WebSocket and Messaging (24 each).
- **DI:** 6 no-op handlers across the same stages, plus 128 distinct singleton token lookups in the application handler on every operation. This times runtime lookup, not constructor injection, service construction, or request-scoped providers.
- Across all transports, Effex uses native Effect lifecycle scopes and Nest uses `nestjs-cls` (`ClsModule`), isolated stores, IDs, timestamps, and disposable stacks. HTTP and gRPC use one application scope. WebSocket and Messaging run the flat topology (transport plan item 3): one admitted operation per frame/record with no enclosing delivery scope — a documented topology change, audited as such. Nest keeps its nested CLS scopes (connection → message), and its audit still asserts that nesting. On both stacks, two overlapping audit operations verify scope topology, context isolation and propagation across an asynchronous boundary, and handler cleanup before completion. See the [parity guide](./README.md#feature-parity) for remaining differences.
- HTTP uses the same case-sensitive routing with significant trailing slashes and one parsed query string. Loaded HTTP uses each stack's JSON parser with a 1 MiB limit and no shape constraints. All three send HTTP 200 with a JSON reply. Effex skips its duplicate response-stage check; native response checks remain. No application logging, validation schemas, auth, compression, or business logic were added.
- Nest/Fastify and Nest/Express use the same Nest `ws` adapter, `grpc-js` server, or in-memory custom transport outside HTTP. Those rows are independent repeats with different application configurations, not performance comparisons between Fastify and Express as non-HTTP transports. Effex uses uWS for HTTP/WebSocket, `grpc-js` for gRPC and its in-memory adapter for Messaging.
- Every sample audits one real operation before warm-up: the input, exact order and number of hooks, token identity, and response or completed mock delivery. The audit is off during measurement. Each of the 36 cells ran 3 times in rotating order, one cell at a time, with 500 ms warm-up and 1000 ms measured per sample.
- 8 closed-loop lanes, at most one operation per lane: HTTP/1.1 keep-alive connections, persistent WebSockets, and unary calls on a shared gRPC channel. Network clients and servers run in separate processes on loopback. Messaging measures in-process delivery from raw JSON bytes through dispatch completion; there is no broker, network, reply, retry, or publication.

## Median throughput at a glance

Higher is better. These are synthetic workloads, not estimates of application capacity.
The highest median throughput in each row is the baseline. Percentages show how
far each other stack falls below it (`(stack - baseline) / baseline × 100`).

| Transport | Profile    |     Effex/uWS (ops/s) |  Nest/Fastify (ops/s) |   Nest/Express (ops/s) |
| --------- | ---------- | --------------------: | --------------------: | ---------------------: |
| HTTP      | Bare       |      61,538 (-16.31%) | **73,529 (baseline)** |       65,608 (-10.77%) |
| HTTP      | Middleware |       33,786 (-8.48%) | **36,918 (baseline)** |       30,900 (-16.30%) |
| HTTP      | DI         |      37,258 (-19.70%) | **46,399 (baseline)** |       37,086 (-20.07%) |
| WebSocket | Bare       |      73,636 (-15.11%) |       82,115 (-5.34%) |  **86,745 (baseline)** |
| WebSocket | Middleware | **50,090 (baseline)** |      34,528 (-31.07%) |       34,092 (-31.94%) |
| WebSocket | DI         | **57,438 (baseline)** |       52,999 (-7.73%) |       50,594 (-11.91%) |
| gRPC      | Bare       |       22,021 (-8.81%) | **24,149 (baseline)** |        23,910 (-0.99%) |
| gRPC      | Middleware |       18,718 (-1.37%) |       18,844 (-0.71%) |  **18,979 (baseline)** |
| gRPC      | DI         |       20,123 (-1.74%) |       20,341 (-0.67%) |  **20,478 (baseline)** |
| Messaging | Bare       |     188,552 (-47.14%) |      352,091 (-1.30%) | **356,712 (baseline)** |
| Messaging | Middleware | **85,812 (baseline)** |      57,199 (-33.34%) |       57,411 (-33.10%) |
| Messaging | DI         |      107,727 (-3.76%) |      109,805 (-1.91%) | **111,939 (baseline)** |

## Per-cell detail

Throughput uses each round's actual elapsed time, including in-flight completion.
p50 and p99 are medians of the per-round latency percentiles, not pooled percentiles.
Latency includes the client/transport where applicable. Open-loop queueing,
startup, and dependency acquisition are not measured. The rate range is min-max
over three rounds, not a confidence interval. Don't treat small or overlapping differences as wins.
HTTP Bare omits parsing; subtracting it from a loaded HTTP result does not isolate middleware or DI.
The middleware and DI profiles also differ in hook count, so they do not isolate the cost of a token lookup.

| Transport | Profile    | Stack        | Median ops/s |     Range ops/s | p50 ms | p99 ms | Completed operations per round |
| --------- | ---------- | ------------ | -----------: | --------------: | -----: | -----: | -----------------------------: |
| HTTP      | Bare       | Effex/uWS    |       61,538 |   59,062-66,286 |  0.109 |  0.419 |       59,075 / 61,545 / 66,292 |
| HTTP      | Bare       | Nest/Fastify |       73,529 |   70,825-75,186 |  0.102 |  0.257 |       75,194 / 70,830 / 73,533 |
| HTTP      | Bare       | Nest/Express |       65,608 |   61,480-66,095 |  0.098 |  0.284 |       66,103 / 61,487 / 65,616 |
| HTTP      | Middleware | Effex/uWS    |       33,786 |   33,086-34,507 |  0.199 |  0.617 |       33,093 / 34,514 / 33,793 |
| HTTP      | Middleware | Nest/Fastify |       36,918 |   35,050-37,841 |  0.185 |  0.451 |       35,057 / 36,925 / 37,848 |
| HTTP      | Middleware | Nest/Express |       30,900 |   30,711-32,553 |  0.215 |  0.585 |       30,718 / 32,560 / 30,907 |
| HTTP      | DI         | Effex/uWS    |       37,258 |   36,051-37,382 |  0.181 |  0.522 |       36,058 / 37,266 / 37,389 |
| HTTP      | DI         | Nest/Fastify |       46,399 |   45,378-47,061 |  0.139 |  0.377 |       45,388 / 47,068 / 46,407 |
| HTTP      | DI         | Nest/Express |       37,086 |   35,265-39,473 |  0.188 |  0.459 |       35,272 / 37,094 / 39,480 |
| WebSocket | Bare       | Effex/uWS    |       73,636 |   72,618-74,378 |  0.084 |  0.305 |       74,384 / 73,643 / 72,625 |
| WebSocket | Bare       | Nest/Fastify |       82,115 |   81,299-85,449 |  0.074 |  0.253 |       85,457 / 82,122 / 81,306 |
| WebSocket | Bare       | Nest/Express |       86,745 |   86,014-88,911 |  0.072 |  0.219 |       88,919 / 86,021 / 86,753 |
| WebSocket | Middleware | Effex/uWS    |       50,090 |   49,554-50,471 |  0.130 |  0.381 |       49,560 / 50,480 / 50,097 |
| WebSocket | Middleware | Nest/Fastify |       34,528 |   33,113-35,517 |  0.201 |  0.481 |       33,120 / 34,535 / 35,525 |
| WebSocket | Middleware | Nest/Express |       34,092 |   32,462-34,212 |  0.200 |  0.470 |       34,099 / 34,219 / 32,468 |
| WebSocket | DI         | Effex/uWS    |       57,438 |   56,785-57,817 |  0.113 |  0.348 |       57,824 / 56,792 / 57,445 |
| WebSocket | DI         | Nest/Fastify |       52,999 |   47,377-54,345 |  0.124 |  0.326 |       54,352 / 53,006 / 47,386 |
| WebSocket | DI         | Nest/Express |       50,594 |   50,268-52,149 |  0.125 |  0.348 |       50,275 / 50,602 / 52,156 |
| gRPC      | Bare       | Effex/uWS    |       22,021 |   18,526-22,245 |  0.313 |  1.615 |       18,528 / 22,248 / 22,024 |
| gRPC      | Bare       | Nest/Fastify |       24,149 |   23,163-24,215 |  0.282 |  1.786 |       23,168 / 24,152 / 24,219 |
| gRPC      | Bare       | Nest/Express |       23,910 |   23,854-24,347 |  0.282 |  1.767 |       23,856 / 24,352 / 23,912 |
| gRPC      | Middleware | Effex/uWS    |       18,718 |   18,472-19,102 |  0.385 |  1.424 |       18,481 / 19,104 / 18,749 |
| gRPC      | Middleware | Nest/Fastify |       18,844 |   18,171-19,095 |  0.374 |  1.244 |       19,102 / 18,176 / 18,848 |
| gRPC      | Middleware | Nest/Express |       18,979 |   18,791-18,996 |  0.369 |  1.225 |       19,000 / 18,792 / 18,984 |
| gRPC      | DI         | Effex/uWS    |       20,123 |   19,310-20,166 |  0.352 |  1.430 |       19,312 / 20,128 / 20,168 |
| gRPC      | DI         | Nest/Fastify |       20,341 |   20,312-20,717 |  0.339 |  1.332 |       20,720 / 20,344 / 20,315 |
| gRPC      | DI         | Nest/Express |       20,478 |   20,471-20,797 |  0.338 |  1.359 |       20,488 / 20,474 / 20,800 |
| Messaging | Bare       | Effex/uWS    |      188,552 | 186,079-192,702 |  0.040 |  0.066 |    192,705 / 186,082 / 188,555 |
| Messaging | Bare       | Nest/Fastify |      352,091 | 348,827-363,573 |  0.022 |  0.037 |    363,584 / 352,101 / 348,834 |
| Messaging | Bare       | Nest/Express |      356,712 | 347,084-359,767 |  0.022 |  0.039 |    359,776 / 356,720 / 347,096 |
| Messaging | Middleware | Effex/uWS    |       85,812 |   85,412-88,062 |  0.089 |  0.144 |       88,064 / 85,814 / 85,413 |
| Messaging | Middleware | Nest/Fastify |       57,199 |   56,478-57,852 |  0.134 |  0.312 |       57,856 / 57,200 / 56,480 |
| Messaging | Middleware | Nest/Express |       57,411 |   56,588-57,846 |  0.132 |  0.308 |       57,848 / 56,592 / 57,416 |
| Messaging | DI         | Effex/uWS    |      107,727 | 105,859-108,169 |  0.071 |  0.118 |    108,171 / 105,862 / 107,729 |
| Messaging | DI         | Nest/Fastify |      109,805 | 109,285-112,837 |  0.069 |  0.149 |    112,840 / 109,288 / 109,808 |
| Messaging | DI         | Nest/Express |      111,939 | 109,675-113,214 |  0.069 |  0.146 |    113,216 / 109,680 / 111,944 |

## Event-count batches (Effex only, Bare)

One declared handler per event; HTTP mixes literal and parameterized paths,
ws/messaging mix literal events and trie patterns, gRPC generates N methods.
Same audits and lanes as the published matrix. Selector costs: HTTP holds
bootstrap-prebound lifecycles; ws/messaging/gRPC dispatch through per-adapter
selector groups. Miss behavior is measured in the selector microbenchmark
(see the plan); HTTP misses answer the bare 404 catch-all.

| Transport | Count/Mix   | Median ops/s |     Range ops/s | p50 ms | p99 ms |
| --------- | ----------- | -----------: | --------------: | -----: | -----: |
| HTTP      | 1/map       |       59,312 |   55,885-59,541 |  0.099 |  0.325 |
| WebSocket | 1/map       |       73,407 |   72,200-73,799 |  0.085 |  0.293 |
| gRPC      | 1/map       |       22,127 |   22,045-22,254 |  0.311 |  1.650 |
| Messaging | 1/map       |      186,668 | 181,965-187,916 |  0.040 |  0.065 |
| HTTP      | 1/pattern   |       58,534 |   56,248-58,985 |  0.099 |  0.353 |
| WebSocket | 1/pattern   |       73,956 |   73,080-75,056 |  0.086 |  0.274 |
| gRPC      | 1/pattern   |       21,707 |   21,290-22,050 |  0.311 |  1.589 |
| Messaging | 1/pattern   |      180,561 | 177,414-185,668 |  0.041 |  0.067 |
| HTTP      | 32/map      |       58,088 |   57,366-59,554 |  0.099 |  0.343 |
| WebSocket | 32/map      |       72,801 |   71,992-75,011 |  0.085 |  0.299 |
| gRPC      | 32/map      |       21,710 |   20,436-22,082 |  0.313 |  1.711 |
| Messaging | 32/map      |      187,770 | 187,508-192,778 |  0.040 |  0.065 |
| HTTP      | 32/pattern  |       58,441 |   57,285-58,727 |  0.099 |  0.353 |
| WebSocket | 32/pattern  |       72,618 |   71,704-73,596 |  0.087 |  0.282 |
| gRPC      | 32/pattern  |       22,090 |   21,629-22,182 |  0.313 |  1.627 |
| Messaging | 32/pattern  |      177,749 | 174,522-179,633 |  0.042 |  0.068 |
| HTTP      | 512/map     |       54,716 |   54,018-55,223 |  0.103 |  0.356 |
| WebSocket | 512/map     |       70,537 |   69,573-70,599 |  0.086 |  0.292 |
| gRPC      | 512/map     |       21,554 |   21,509-21,789 |  0.315 |  2.028 |
| Messaging | 512/map     |      174,263 | 170,853-177,334 |  0.041 |  0.067 |
| HTTP      | 512/pattern |       53,777 |   52,864-54,611 |  0.105 |  0.363 |
| WebSocket | 512/pattern |       69,405 |   68,086-70,198 |  0.088 |  0.292 |
| gRPC      | 512/pattern |       21,743 |   21,714-21,805 |  0.315 |  2.067 |
| Messaging | 512/pattern |      167,674 | 165,160-168,233 |  0.043 |  0.076 |
