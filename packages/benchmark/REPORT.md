# Effex vs. NestJS: transport dispatch benchmark

Run on 2026-11-21 with Node v24.17.0 on
darwin 27.2.0 (arm64, Apple M5, 10 logical CPUs available).
Versions are pinned in the lockfile. See the [benchmark guide](./README.md) for reproduction.

## What ran

- **Bare:** no workload middleware and no DI lookups. The parity scopes below stay enabled. HTTP sends no request body; gRPC protobuf and WebSocket/messaging JSON are required wire codecs.
- **Middleware:** 48 independent no-op handlers across guard/validate/result (16 each) or validate/result for WebSocket and Messaging (24 each).
- **DI:** 6 no-op handlers across the same stages, plus 128 distinct singleton token lookups in the application handler on every operation. This times runtime lookup, not constructor injection, service construction, or request-scoped providers.
- Across all transports, Effex uses native Effect lifecycle scopes and Nest uses `nestjs-cls` (`ClsModule`), isolated stores, IDs, timestamps, and disposable stacks. HTTP and gRPC use one application scope; WebSocket and Messaging use nested scopes. Two overlapping audit operations verify scope topology, context isolation and propagation across an asynchronous boundary, and handler cleanup before completion. See the [parity guide](./README.md#feature-parity) for remaining differences.
- HTTP uses the same case-sensitive routing with significant trailing slashes and one parsed query string. Loaded HTTP uses each stack's JSON parser with a 1 MiB limit and no shape constraints. All three send HTTP 200 with a JSON reply. Effex skips its duplicate response-stage check; native response checks remain. No application logging, validation schemas, auth, compression, or business logic were added.
- Nest/Fastify and Nest/Express use the same Nest `ws` adapter, `grpc-js` server, or in-memory custom transport outside HTTP. Those rows are independent repeats with different application configurations, not performance comparisons between Fastify and Express as non-HTTP transports. Effex uses uWS for HTTP/WebSocket, `grpc-js` for gRPC and its in-memory adapter for Messaging.
- Every sample audits one real operation before warm-up: the input, exact order and number of hooks, token identity, and response or completed mock delivery. The audit is off during measurement. Each of the 36 cells ran 3 times in rotating order, one cell at a time, with 500 ms warm-up and 1000 ms measured per sample.
- 8 closed-loop lanes, at most one operation per lane: HTTP/1.1 keep-alive connections, persistent WebSockets, and unary calls on a shared gRPC channel. Network clients and servers run in separate processes on loopback. Messaging measures in-process delivery from raw JSON bytes through dispatch completion; there is no broker, network, reply, retry, or publication.

## Median throughput at a glance

Higher is better. These are synthetic workloads, not estimates of application capacity.
The highest median throughput in each row is the baseline. Percentages show how
far each other stack falls below it (`(stack - baseline) / baseline × 100`).

| Transport | Profile    | Effex/uWS (ops/s) |   Nest/Fastify (ops/s) |   Nest/Express (ops/s) |
| --------- | ---------- | ----------------: | ---------------------: | ---------------------: |
| HTTP      | Bare       |  66,628 (-12.83%) |  **76,438 (baseline)** |       66,693 (-12.75%) |
| HTTP      | Middleware |   34,663 (-8.37%) |  **37,829 (baseline)** |       32,695 (-13.57%) |
| HTTP      | DI         |  36,643 (-24.89%) |  **48,784 (baseline)** |       37,207 (-23.73%) |
| WebSocket | Bare       |  37,036 (-59.27%) |  **90,926 (baseline)** |        88,254 (-2.94%) |
| WebSocket | Middleware |  29,664 (-13.68%) |        33,931 (-1.26%) |  **34,365 (baseline)** |
| WebSocket | DI         |  30,920 (-41.11%) |        51,482 (-1.94%) |  **52,502 (baseline)** |
| gRPC      | Bare       |   22,264 (-9.37%) |        24,325 (-0.98%) |  **24,566 (baseline)** |
| gRPC      | Middleware |   18,471 (-1.68%) |  **18,786 (baseline)** |        18,664 (-0.65%) |
| gRPC      | DI         |   19,606 (-6.57%) |        20,611 (-1.79%) |  **20,986 (baseline)** |
| Messaging | Bare       |  91,506 (-75.34%) |       370,808 (-0.08%) | **371,116 (baseline)** |
| Messaging | Middleware |   58,852 (-0.77%) |  **59,308 (baseline)** |        58,784 (-0.88%) |
| Messaging | DI         |  62,524 (-47.59%) | **119,300 (baseline)** |       116,716 (-2.17%) |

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
| HTTP      | Bare       | Effex/uWS    |       66,628 |   65,092-68,957 |  0.106 |  0.380 |       65,098 / 68,963 / 66,633 |
| HTTP      | Bare       | Nest/Fastify |       76,438 |   75,106-77,883 |  0.100 |  0.226 |       77,888 / 76,442 / 75,110 |
| HTTP      | Bare       | Nest/Express |       66,693 |   65,919-68,007 |  0.095 |  0.269 |       66,701 / 65,927 / 68,016 |
| HTTP      | Middleware | Effex/uWS    |       34,663 |   34,113-34,838 |  0.194 |  0.573 |       34,121 / 34,847 / 34,672 |
| HTTP      | Middleware | Nest/Fastify |       37,829 |   36,199-37,866 |  0.184 |  0.441 |       37,837 / 37,874 / 36,206 |
| HTTP      | Middleware | Nest/Express |       32,695 |   31,888-32,825 |  0.211 |  0.500 |       31,895 / 32,832 / 32,702 |
| HTTP      | DI         | Effex/uWS    |       36,643 |   35,763-36,801 |  0.178 |  0.481 |       36,649 / 36,807 / 35,770 |
| HTTP      | DI         | Nest/Fastify |       48,784 |   46,380-48,797 |  0.129 |  0.358 |       46,387 / 48,791 / 48,804 |
| HTTP      | DI         | Nest/Express |       37,207 |   36,664-37,423 |  0.186 |  0.437 |       37,215 / 36,671 / 37,429 |
| WebSocket | Bare       | Effex/uWS    |       37,036 |   36,034-37,144 |  0.184 |  0.568 |       37,151 / 36,041 / 37,044 |
| WebSocket | Bare       | Nest/Fastify |       90,926 |   85,646-93,688 |  0.069 |  0.223 |       85,653 / 90,933 / 93,695 |
| WebSocket | Bare       | Nest/Express |       88,254 |   86,123-90,126 |  0.069 |  0.212 |       90,133 / 88,261 / 86,130 |
| WebSocket | Middleware | Effex/uWS    |       29,664 |   29,075-30,668 |  0.219 |  0.723 |       29,082 / 30,675 / 29,671 |
| WebSocket | Middleware | Nest/Fastify |       33,931 |   32,352-34,548 |  0.201 |  0.470 |       32,358 / 33,940 / 34,555 |
| WebSocket | Middleware | Nest/Express |       34,365 |   34,284-34,837 |  0.202 |  0.467 |       34,291 / 34,373 / 34,845 |
| WebSocket | DI         | Effex/uWS    |       30,920 |   30,857-30,979 |  0.211 |  1.554 |       30,945 / 30,986 / 30,865 |
| WebSocket | DI         | Nest/Fastify |       51,482 |   50,963-53,999 |  0.124 |  0.351 |       50,971 / 54,008 / 51,489 |
| WebSocket | DI         | Nest/Express |       52,502 |   52,224-53,331 |  0.126 |  0.363 |       52,509 / 52,231 / 53,338 |
| gRPC      | Bare       | Effex/uWS    |       22,264 |   17,095-22,374 |  0.316 |  1.584 |       17,096 / 22,378 / 22,267 |
| gRPC      | Bare       | Nest/Fastify |       24,325 |   24,288-24,500 |  0.279 |  1.719 |       24,328 / 24,292 / 24,504 |
| gRPC      | Bare       | Nest/Express |       24,566 |   24,076-24,661 |  0.280 |  1.699 |       24,568 / 24,664 / 24,080 |
| gRPC      | Middleware | Effex/uWS    |       18,471 |   18,168-18,548 |  0.394 |  1.305 |       18,592 / 18,472 / 18,171 |
| gRPC      | Middleware | Nest/Fastify |       18,786 |   18,029-19,054 |  0.367 |  1.450 |       18,032 / 18,800 / 19,056 |
| gRPC      | Middleware | Nest/Express |       18,664 |   18,029-19,347 |  0.373 |  1.428 |       18,032 / 19,352 / 18,712 |
| gRPC      | DI         | Effex/uWS    |       19,606 |   19,055-20,135 |  0.355 |  2.003 |       19,608 / 20,136 / 19,058 |
| gRPC      | DI         | Nest/Fastify |       20,611 |   19,564-21,304 |  0.327 |  1.693 |       19,568 / 20,616 / 21,307 |
| gRPC      | DI         | Nest/Express |       20,986 |   20,815-21,031 |  0.331 |  1.231 |       20,990 / 21,032 / 20,816 |
| Messaging | Bare       | Effex/uWS    |       91,506 |   88,291-93,306 |  0.082 |  0.129 |       88,293 / 93,307 / 91,508 |
| Messaging | Bare       | Nest/Fastify |      370,808 | 363,013-372,481 |  0.021 |  0.039 |    370,816 / 372,488 / 363,023 |
| Messaging | Bare       | Nest/Express |      371,116 | 363,709-375,837 |  0.021 |  0.038 |    363,720 / 375,848 / 371,125 |
| Messaging | Middleware | Effex/uWS    |       58,852 |   57,425-59,643 |  0.129 |  0.209 |       57,426 / 58,853 / 59,644 |
| Messaging | Middleware | Nest/Fastify |       59,308 |   59,079-59,539 |  0.130 |  0.269 |       59,544 / 59,312 / 59,080 |
| Messaging | Middleware | Nest/Express |       58,784 |   58,419-58,873 |  0.130 |  0.276 |       58,792 / 58,880 / 58,424 |
| Messaging | DI         | Effex/uWS    |       62,524 |   62,043-62,883 |  0.113 |  0.184 |       62,044 / 62,621 / 62,884 |
| Messaging | DI         | Nest/Fastify |      119,300 | 117,515-119,530 |  0.064 |  0.131 |    119,536 / 117,520 / 119,304 |
| Messaging | DI         | Nest/Express |      116,716 | 115,027-119,598 |  0.065 |  0.137 |    119,603 / 116,720 / 115,040 |
