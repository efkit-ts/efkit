# Effex vs. NestJS: transport dispatch benchmark

This is the historical full matrix with nested HTTP lifecycles. See the
[single-lifecycle bare HTTP follow-up](./HTTP-BARE-OPTIMIZATION.md#follow-up-one-http-lifecycle)
for current bare HTTP measurements.

Run on 2026-11-20 with Node v24.17.0 on
darwin 27.2.0 (arm64, Apple M5, 10 logical CPUs available).
Versions are pinned in the lockfile. See the [benchmark guide](./README.md) for reproduction.

## What ran

- **Bare:** no workload middleware and no DI lookups. The parity scopes below stay enabled. HTTP sends no request body; gRPC protobuf and WebSocket/messaging JSON are required wire codecs.
- **Middleware:** 48 independent no-op handlers across guard/validate/result (16 each) or validate/result for WebSocket and Messaging (24 each).
- **DI:** 6 no-op handlers across the same stages, plus 128 distinct singleton token lookups in the application handler on every operation. This times runtime lookup, not constructor injection, service construction, or request-scoped providers.
- Across all transports, Effex uses native Effect lifecycle scopes and Nest uses `nestjs-cls` (`ClsModule`), isolated stores, IDs, timestamps, and disposable stacks. HTTP, WebSocket, and Messaging use nested scopes in both; gRPC uses one. Two overlapping audit operations verify context isolation and propagation across an asynchronous boundary and handler cleanup before completion. This is not parity for failure, cancellation, or outer HTTP cleanup; see the [feature parity guide](./README.md#feature-parity).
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
| HTTP      | Bare       |  34,143 (-54.35%) |  **74,795 (baseline)** |       65,382 (-12.59%) |
| HTTP      | Middleware |  21,874 (-39.76%) |  **36,311 (baseline)** |       32,019 (-11.82%) |
| HTTP      | DI         |  21,669 (-52.60%) |  **45,719 (baseline)** |       35,617 (-22.10%) |
| WebSocket | Bare       |  34,264 (-62.19%) |        90,297 (-0.36%) |  **90,620 (baseline)** |
| WebSocket | Middleware |  28,037 (-18.74%) |  **34,501 (baseline)** |        34,134 (-1.06%) |
| WebSocket | DI         |  28,068 (-48.48%) |        51,764 (-4.98%) |  **54,478 (baseline)** |
| gRPC      | Bare       |  22,067 (-10.80%) |        24,381 (-1.44%) |  **24,738 (baseline)** |
| gRPC      | Middleware |   18,338 (-4.46%) |        19,061 (-0.69%) |  **19,193 (baseline)** |
| gRPC      | DI         |  18,804 (-10.99%) |        21,086 (-0.18%) |  **21,125 (baseline)** |
| Messaging | Bare       |  76,059 (-79.46%) |       369,628 (-0.18%) | **370,302 (baseline)** |
| Messaging | Middleware |  50,998 (-12.45%) |        58,201 (-0.08%) |  **58,250 (baseline)** |
| Messaging | DI         |  50,224 (-57.16%) | **117,243 (baseline)** |       117,078 (-0.14%) |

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
| HTTP      | Bare       | Effex/uWS    |       34,143 |   33,555-34,402 |  0.192 |  0.944 |       33,562 / 34,150 / 34,409 |
| HTTP      | Bare       | Nest/Fastify |       74,795 |   74,247-76,161 |  0.105 |  0.223 |       76,166 / 74,800 / 74,251 |
| HTTP      | Bare       | Nest/Express |       65,382 |   64,667-66,120 |  0.094 |  0.270 |       65,392 / 66,127 / 64,673 |
| HTTP      | Middleware | Effex/uWS    |       21,874 |   21,723-21,989 |  0.297 |  1.393 |       21,880 / 21,997 / 21,730 |
| HTTP      | Middleware | Nest/Fastify |       36,311 |   36,138-36,351 |  0.190 |  0.457 |       36,317 / 36,144 / 36,359 |
| HTTP      | Middleware | Nest/Express |       32,019 |   31,702-32,580 |  0.216 |  0.505 |       32,026 / 31,709 / 32,587 |
| HTTP      | DI         | Effex/uWS    |       21,669 |   21,649-21,861 |  0.293 |  2.063 |       21,868 / 21,677 / 21,656 |
| HTTP      | DI         | Nest/Fastify |       45,719 |   45,469-46,492 |  0.144 |  0.362 |       45,476 / 45,726 / 46,500 |
| HTTP      | DI         | Nest/Express |       35,617 |   35,190-36,374 |  0.192 |  0.459 |       35,198 / 35,626 / 36,381 |
| WebSocket | Bare       | Effex/uWS    |       34,264 |   33,987-34,493 |  0.198 |  0.694 |       33,994 / 34,272 / 34,500 |
| WebSocket | Bare       | Nest/Fastify |       90,297 |   89,367-91,441 |  0.070 |  0.194 |       91,448 / 89,374 / 90,304 |
| WebSocket | Bare       | Nest/Express |       90,620 |   85,047-91,346 |  0.071 |  0.194 |       91,353 / 90,627 / 85,054 |
| WebSocket | Middleware | Effex/uWS    |       28,037 |   26,861-28,148 |  0.236 |  0.713 |       28,156 / 28,044 / 27,217 |
| WebSocket | Middleware | Nest/Fastify |       34,501 |   33,524-34,523 |  0.201 |  0.463 |       33,532 / 34,565 / 34,508 |
| WebSocket | Middleware | Nest/Express |       34,134 |   34,031-34,529 |  0.203 |  0.464 |       34,141 / 34,537 / 34,038 |
| WebSocket | DI         | Effex/uWS    |       28,068 |   27,884-28,172 |  0.229 |  1.458 |       27,891 / 28,075 / 28,209 |
| WebSocket | DI         | Nest/Fastify |       51,764 |   51,699-54,589 |  0.125 |  0.330 |       54,598 / 51,706 / 51,771 |
| WebSocket | DI         | Nest/Express |       54,478 |   53,755-55,169 |  0.123 |  0.303 |       55,177 / 53,763 / 54,485 |
| gRPC      | Bare       | Effex/uWS    |       22,067 |   21,158-22,548 |  0.316 |  1.514 |       21,160 / 22,072 / 22,552 |
| gRPC      | Bare       | Nest/Fastify |       24,381 |   24,039-24,815 |  0.281 |  1.729 |       24,040 / 24,856 / 24,384 |
| gRPC      | Bare       | Nest/Express |       24,738 |   24,561-24,927 |  0.279 |  1.708 |       24,565 / 24,744 / 24,928 |
| gRPC      | Middleware | Effex/uWS    |       18,338 |   18,060-18,450 |  0.395 |  1.348 |       18,456 / 18,064 / 18,343 |
| gRPC      | Middleware | Nest/Fastify |       19,061 |   18,882-19,510 |  0.367 |  1.273 |       19,064 / 18,887 / 19,512 |
| gRPC      | Middleware | Nest/Express |       19,193 |   19,134-19,251 |  0.365 |  1.180 |       19,136 / 19,197 / 19,256 |
| gRPC      | DI         | Effex/uWS    |       18,804 |   18,605-19,076 |  0.379 |  1.989 |       18,608 / 18,808 / 19,080 |
| gRPC      | DI         | Nest/Fastify |       21,086 |   21,062-21,278 |  0.328 |  1.251 |       21,064 / 21,296 / 21,089 |
| gRPC      | DI         | Nest/Express |       21,125 |   21,111-21,170 |  0.329 |  1.272 |       21,128 / 21,112 / 21,176 |
| Messaging | Bare       | Effex/uWS    |       76,059 |   75,397-76,839 |  0.099 |  0.154 |       76,061 / 76,841 / 75,398 |
| Messaging | Bare       | Nest/Fastify |      369,628 | 364,283-371,859 |  0.021 |  0.036 |    371,866 / 369,638 / 364,296 |
| Messaging | Bare       | Nest/Express |      370,302 | 369,914-370,883 |  0.021 |  0.037 |    370,891 / 370,312 / 369,924 |
| Messaging | Middleware | Effex/uWS    |       50,998 |   50,779-51,138 |  0.149 |  0.229 |       50,780 / 51,139 / 50,999 |
| Messaging | Middleware | Nest/Fastify |       58,201 |   57,951-58,299 |  0.132 |  0.302 |       57,952 / 58,304 / 58,208 |
| Messaging | Middleware | Nest/Express |       58,250 |   57,567-58,782 |  0.131 |  0.295 |       58,784 / 58,256 / 57,568 |
| Messaging | DI         | Effex/uWS    |       50,224 |   48,756-50,453 |  0.142 |  0.234 |       50,225 / 50,454 / 48,757 |
| Messaging | DI         | Nest/Fastify |      117,243 | 117,035-117,877 |  0.065 |  0.136 |    117,040 / 117,248 / 117,880 |
| Messaging | DI         | Nest/Express |      117,078 | 109,930-117,282 |  0.065 |  0.137 |    117,288 / 117,080 / 109,952 |
