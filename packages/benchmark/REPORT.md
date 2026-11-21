# Effex vs. NestJS: transport dispatch benchmark

Run on 2026-11-20 with Node v24.17.0 on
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

| Transport | Profile    | Effex/uWS (ops/s) |   Nest/Fastify (ops/s) |  Nest/Express (ops/s) |
| --------- | ---------- | ----------------: | ---------------------: | --------------------: |
| HTTP      | Bare       |  70,922 (-13.24%) |  **81,743 (baseline)** |      72,205 (-11.67%) |
| HTTP      | Middleware |   34,445 (-9.34%) |  **37,992 (baseline)** |      32,720 (-13.88%) |
| HTTP      | DI         |  35,246 (-25.86%) |  **47,537 (baseline)** |      37,679 (-20.74%) |
| WebSocket | Bare       |  34,394 (-63.40%) |  **93,977 (baseline)** |      83,028 (-11.65%) |
| WebSocket | Middleware |  27,928 (-20.15%) |  **34,976 (baseline)** |       34,024 (-2.72%) |
| WebSocket | DI         |  29,429 (-48.77%) |        55,098 (-4.09%) | **57,446 (baseline)** |
| gRPC      | Bare       |  22,959 (-13.45%) |        25,947 (-2.18%) | **26,525 (baseline)** |
| gRPC      | Middleware |   19,123 (-4.75%) |  **20,077 (baseline)** |       19,976 (-0.51%) |
| gRPC      | DI         |  19,714 (-12.37%) |  **22,497 (baseline)** |       22,447 (-0.22%) |
| Messaging | Bare       |  82,241 (-78.30%) | **379,072 (baseline)** |      376,139 (-0.77%) |
| Messaging | Middleware |  54,107 (-11.14%) |        60,679 (-0.34%) | **60,887 (baseline)** |
| Messaging | DI         |  53,930 (-55.20%) | **120,372 (baseline)** |      119,769 (-0.50%) |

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
| HTTP      | Bare       | Effex/uWS    |       70,922 |   40,021-73,542 |  0.105 |  0.243 |       70,928 / 73,548 / 40,055 |
| HTTP      | Bare       | Nest/Fastify |       81,743 |   48,160-83,593 |  0.097 |  0.170 |       83,598 / 81,748 / 48,165 |
| HTTP      | Bare       | Nest/Express |       72,205 |   43,592-72,241 |  0.085 |  0.226 |       72,214 / 72,249 / 43,599 |
| HTTP      | Middleware | Effex/uWS    |       34,445 |   25,404-34,762 |  0.197 |  0.468 |       34,452 / 34,769 / 25,411 |
| HTTP      | Middleware | Nest/Fastify |       37,992 |   26,599-38,294 |  0.183 |  0.408 |       38,302 / 38,000 / 26,607 |
| HTTP      | Middleware | Nest/Express |       32,720 |   23,986-33,204 |  0.211 |  0.487 |       33,212 / 32,727 / 23,993 |
| HTTP      | DI         | Effex/uWS    |       35,246 |   25,751-35,666 |  0.187 |  0.433 |       35,253 / 35,673 / 25,759 |
| HTTP      | DI         | Nest/Fastify |       47,537 |   31,454-49,396 |  0.148 |  0.320 |       47,545 / 49,404 / 31,461 |
| HTTP      | DI         | Nest/Express |       37,679 |   25,523-37,819 |  0.185 |  0.401 |       37,827 / 37,687 / 25,530 |
| WebSocket | Bare       | Effex/uWS    |       34,394 |   26,771-34,642 |  0.199 |  0.642 |       34,401 / 34,649 / 26,778 |
| WebSocket | Bare       | Nest/Fastify |       93,977 |   60,807-95,891 |  0.067 |  0.180 |       95,898 / 93,988 / 60,815 |
| WebSocket | Bare       | Nest/Express |       83,028 |   62,436-93,833 |  0.068 |  0.248 |       93,841 / 83,035 / 62,445 |
| WebSocket | Middleware | Effex/uWS    |       27,928 |   22,142-29,735 |  0.229 |  0.679 |       27,935 / 29,742 / 22,149 |
| WebSocket | Middleware | Nest/Fastify |       34,976 |   27,212-35,105 |  0.199 |  0.453 |       35,112 / 34,983 / 27,219 |
| WebSocket | Middleware | Nest/Express |       34,024 |   25,812-34,838 |  0.199 |  0.477 |       34,847 / 34,031 / 25,819 |
| WebSocket | DI         | Effex/uWS    |       29,429 |   21,175-29,612 |  0.223 |  1.489 |       29,437 / 29,620 / 21,190 |
| WebSocket | DI         | Nest/Fastify |       55,098 |   37,688-57,767 |  0.119 |  0.287 |       57,775 / 55,105 / 37,695 |
| WebSocket | DI         | Nest/Express |       57,446 |   38,776-58,240 |  0.120 |  0.263 |       57,454 / 58,248 / 38,783 |
| gRPC      | Bare       | Effex/uWS    |       22,959 |   18,709-24,091 |  0.304 |  1.436 |       22,960 / 24,096 / 18,712 |
| gRPC      | Bare       | Nest/Fastify |       25,947 |   20,622-26,701 |  0.270 |  1.544 |       25,952 / 26,704 / 20,624 |
| gRPC      | Bare       | Nest/Express |       26,525 |   20,315-26,929 |  0.267 |  1.542 |       26,528 / 26,933 / 20,320 |
| gRPC      | Middleware | Effex/uWS    |       19,123 |   16,157-19,278 |  0.382 |  1.222 |       19,280 / 19,128 / 16,160 |
| gRPC      | Middleware | Nest/Fastify |       20,077 |   15,748-20,246 |  0.351 |  1.198 |       20,248 / 20,112 / 15,752 |
| gRPC      | Middleware | Nest/Express |       19,976 |   14,032-20,225 |  0.355 |  1.102 |       19,980 / 20,230 / 14,036 |
| gRPC      | DI         | Effex/uWS    |       19,714 |   18,141-19,941 |  0.359 |  1.853 |       19,720 / 19,944 / 18,144 |
| gRPC      | DI         | Nest/Fastify |       22,497 |   18,404-22,551 |  0.314 |  1.128 |       22,512 / 22,552 / 18,408 |
| gRPC      | DI         | Nest/Express |       22,447 |   20,214-22,566 |  0.315 |  1.085 |       22,568 / 22,451 / 20,216 |
| Messaging | Bare       | Effex/uWS    |       82,241 |   75,099-82,869 |  0.093 |  0.123 |       82,243 / 82,879 / 75,101 |
| Messaging | Bare       | Nest/Fastify |      379,072 | 328,215-383,462 |  0.021 |  0.027 |    379,080 / 383,472 / 328,224 |
| Messaging | Bare       | Nest/Express |      376,139 | 323,781-378,175 |  0.021 |  0.031 |    376,149 / 378,184 / 323,792 |
| Messaging | Middleware | Effex/uWS    |       54,107 |   45,380-54,426 |  0.142 |  0.185 |       54,108 / 54,427 / 45,381 |
| Messaging | Middleware | Nest/Fastify |       60,679 |   47,293-60,907 |  0.129 |  0.250 |       60,912 / 60,681 / 47,296 |
| Messaging | Middleware | Nest/Express |       60,887 |   50,295-61,210 |  0.129 |  0.248 |       60,888 / 61,216 / 50,296 |
| Messaging | DI         | Effex/uWS    |       53,930 |   28,510-54,070 |  0.136 |  0.208 |       53,931 / 54,071 / 28,511 |
| Messaging | DI         | Nest/Fastify |      120,372 |  98,997-122,833 |  0.065 |  0.130 |     120,376 / 122,840 / 99,000 |
| Messaging | DI         | Nest/Express |      119,769 |  97,758-121,598 |  0.065 |  0.127 |     121,600 / 119,776 / 97,761 |
