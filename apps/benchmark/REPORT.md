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

| Transport | Profile    |     Effex/uWS (ops/s) |   Nest/Fastify (ops/s) |   Nest/Express (ops/s) |
| --------- | ---------- | --------------------: | ---------------------: | ---------------------: |
| HTTP      | Bare       |       65,407 (-9.96%) |  **72,645 (baseline)** |        66,395 (-8.60%) |
| HTTP      | Middleware |      33,025 (-11.26%) |  **37,216 (baseline)** |       32,168 (-13.56%) |
| HTTP      | DI         |      36,597 (-23.73%) |  **47,985 (baseline)** |       37,219 (-22.44%) |
| WebSocket | Bare       |      73,970 (-16.34%) |  **88,416 (baseline)** |        85,581 (-3.21%) |
| WebSocket | Middleware | **47,005 (baseline)** |       34,242 (-27.15%) |       33,889 (-27.90%) |
| WebSocket | DI         | **58,442 (baseline)** |        53,506 (-8.45%) |       51,405 (-12.04%) |
| gRPC      | Bare       |      20,744 (-14.51%) |        24,127 (-0.57%) |  **24,265 (baseline)** |
| gRPC      | Middleware |       18,548 (-3.31%) |  **19,182 (baseline)** |        19,113 (-0.36%) |
| gRPC      | DI         |       20,271 (-3.40%) |  **20,984 (baseline)** |        20,639 (-1.64%) |
| Messaging | Bare       |     189,501 (-47.76%) |       357,413 (-1.47%) | **362,739 (baseline)** |
| Messaging | Middleware | **89,610 (baseline)** |       58,242 (-35.01%) |       58,170 (-35.09%) |
| Messaging | DI         |      110,161 (-3.46%) | **114,114 (baseline)** |       112,625 (-1.30%) |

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
| HTTP      | Bare       | Effex/uWS    |       65,407 |   55,581-66,848 |  0.106 |  0.303 |       55,586 / 66,855 / 65,414 |
| HTTP      | Bare       | Nest/Fastify |       72,645 |   71,796-73,743 |  0.103 |  0.325 |       73,749 / 71,800 / 72,649 |
| HTTP      | Bare       | Nest/Express |       66,395 |   63,163-66,973 |  0.099 |  0.273 |       66,981 / 63,169 / 66,403 |
| HTTP      | Middleware | Effex/uWS    |       33,025 |   32,776-33,116 |  0.202 |  0.658 |       33,125 / 33,033 / 32,783 |
| HTTP      | Middleware | Nest/Fastify |       37,216 |   37,206-37,917 |  0.185 |  0.442 |       37,216 / 37,926 / 37,224 |
| HTTP      | Middleware | Nest/Express |       32,168 |   31,553-32,913 |  0.213 |  0.506 |       32,176 / 32,921 / 31,560 |
| HTTP      | DI         | Effex/uWS    |       36,597 |   35,952-37,592 |  0.183 |  0.528 |       36,603 / 37,599 / 35,961 |
| HTTP      | DI         | Nest/Fastify |       47,985 |   46,418-48,343 |  0.135 |  0.368 |       46,426 / 48,350 / 47,992 |
| HTTP      | DI         | Nest/Express |       37,219 |   37,071-37,766 |  0.186 |  0.449 |       37,079 / 37,774 / 37,227 |
| WebSocket | Bare       | Effex/uWS    |       73,970 |   73,585-76,634 |  0.084 |  0.298 |       76,641 / 73,592 / 73,976 |
| WebSocket | Bare       | Nest/Fastify |       88,416 |   85,284-89,391 |  0.072 |  0.203 |       88,423 / 89,399 / 85,288 |
| WebSocket | Bare       | Nest/Express |       85,581 |   83,055-87,259 |  0.073 |  0.220 |       85,587 / 87,266 / 83,062 |
| WebSocket | Middleware | Effex/uWS    |       47,005 |   46,737-50,693 |  0.132 |  0.397 |       46,744 / 50,700 / 47,012 |
| WebSocket | Middleware | Nest/Fastify |       34,242 |   33,651-34,678 |  0.201 |  0.478 |       33,658 / 34,684 / 34,249 |
| WebSocket | Middleware | Nest/Express |       33,889 |   33,686-34,239 |  0.201 |  0.469 |       34,246 / 33,693 / 33,893 |
| WebSocket | DI         | Effex/uWS    |       58,442 |   57,976-59,445 |  0.111 |  0.320 |       59,459 / 58,449 / 57,983 |
| WebSocket | DI         | Nest/Fastify |       53,506 |   49,157-54,704 |  0.124 |  0.319 |       54,711 / 53,514 / 49,167 |
| WebSocket | DI         | Nest/Express |       51,405 |   49,841-52,963 |  0.124 |  0.351 |       51,413 / 52,970 / 49,848 |
| gRPC      | Bare       | Effex/uWS    |       20,744 |   20,638-22,664 |  0.313 |  1.581 |       20,747 / 20,640 / 22,668 |
| gRPC      | Bare       | Nest/Fastify |       24,127 |   23,532-24,146 |  0.282 |  1.738 |       24,130 / 24,150 / 23,536 |
| gRPC      | Bare       | Nest/Express |       24,265 |   24,105-24,523 |  0.278 |  1.719 |       24,109 / 24,528 / 24,271 |
| gRPC      | Middleware | Effex/uWS    |       18,548 |   18,249-19,060 |  0.387 |  1.329 |       18,552 / 19,096 / 18,254 |
| gRPC      | Middleware | Nest/Fastify |       19,182 |   17,801-19,225 |  0.363 |  1.373 |       19,184 / 17,808 / 19,229 |
| gRPC      | Middleware | Nest/Express |       19,113 |   18,928-19,528 |  0.365 |  1.206 |       19,136 / 19,532 / 18,932 |
| gRPC      | DI         | Effex/uWS    |       20,271 |   18,872-20,468 |  0.350 |  1.413 |       20,272 / 20,504 / 18,875 |
| gRPC      | DI         | Nest/Fastify |       20,984 |   20,251-21,112 |  0.330 |  1.316 |       21,115 / 20,256 / 20,988 |
| gRPC      | DI         | Nest/Express |       20,639 |   19,574-20,746 |  0.334 |  1.323 |       20,640 / 20,752 / 19,576 |
| Messaging | Bare       | Effex/uWS    |      189,501 | 186,657-190,783 |  0.040 |  0.066 |    190,786 / 186,661 / 189,505 |
| Messaging | Bare       | Nest/Fastify |      357,413 | 347,159-364,086 |  0.022 |  0.044 |    364,104 / 347,183 / 357,424 |
| Messaging | Bare       | Nest/Express |      362,739 | 352,533-363,429 |  0.021 |  0.040 |    362,747 / 363,440 / 352,544 |
| Messaging | Middleware | Effex/uWS    |       89,610 |   88,618-90,320 |  0.084 |  0.139 |       90,322 / 89,612 / 88,620 |
| Messaging | Middleware | Nest/Fastify |       58,242 |   58,237-58,349 |  0.131 |  0.294 |       58,240 / 58,248 / 58,352 |
| Messaging | Middleware | Nest/Express |       58,170 |   57,936-59,100 |  0.131 |  0.292 |       58,176 / 57,944 / 59,104 |
| Messaging | DI         | Effex/uWS    |      110,161 | 109,562-111,282 |  0.070 |  0.110 |    109,564 / 110,163 / 111,285 |
| Messaging | DI         | Nest/Fastify |      114,114 | 112,916-114,760 |  0.067 |  0.140 |    114,768 / 114,120 / 112,920 |
| Messaging | DI         | Nest/Express |      112,625 | 108,421-112,895 |  0.069 |  0.136 |    108,425 / 112,904 / 112,632 |
