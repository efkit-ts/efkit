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
| HTTP      | Bare       |       65,484 (-9.50%) | **72,357 (baseline)** |        65,503 (-9.47%) |
| HTTP      | Middleware |      33,253 (-10.69%) | **37,234 (baseline)** |       32,243 (-13.40%) |
| HTTP      | DI         |      37,294 (-18.77%) | **45,910 (baseline)** |       37,858 (-17.54%) |
| WebSocket | Bare       |      71,803 (-17.07%) | **86,582 (baseline)** |        84,300 (-2.64%) |
| WebSocket | Middleware | **48,717 (baseline)** |      33,422 (-31.39%) |       33,714 (-30.80%) |
| WebSocket | DI         | **57,792 (baseline)** |       52,410 (-9.31%) |        52,118 (-9.82%) |
| gRPC      | Bare       |      21,238 (-11.72%) | **24,059 (baseline)** |        23,470 (-2.45%) |
| gRPC      | Middleware |       17,979 (-6.17%) | **19,162 (baseline)** |        19,086 (-0.40%) |
| gRPC      | DI         |       19,927 (-3.26%) |       20,514 (-0.40%) |  **20,597 (baseline)** |
| Messaging | Bare       |     192,085 (-47.11%) |      362,640 (-0.16%) | **363,208 (baseline)** |
| Messaging | Middleware | **88,806 (baseline)** |      58,480 (-34.15%) |       58,037 (-34.65%) |
| Messaging | DI         |      108,525 (-5.33%) |      113,767 (-0.76%) | **114,640 (baseline)** |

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
| HTTP      | Bare       | Effex/uWS    |       65,484 |   51,148-65,729 |  0.104 |  0.310 |       51,152 / 65,492 / 65,735 |
| HTTP      | Bare       | Nest/Fastify |       72,357 |   71,767-75,912 |  0.102 |  0.282 |       75,917 / 72,364 / 71,788 |
| HTTP      | Bare       | Nest/Express |       65,503 |   64,653-65,866 |  0.096 |  0.280 |       65,510 / 64,659 / 65,873 |
| HTTP      | Middleware | Effex/uWS    |       33,253 |   32,402-33,973 |  0.197 |  0.747 |       32,409 / 33,980 / 33,260 |
| HTTP      | Middleware | Nest/Fastify |       37,234 |   35,870-37,610 |  0.185 |  0.448 |       35,878 / 37,244 / 37,618 |
| HTTP      | Middleware | Nest/Express |       32,243 |   30,785-32,801 |  0.213 |  0.516 |       30,792 / 32,250 / 32,808 |
| HTTP      | DI         | Effex/uWS    |       37,294 |   35,331-38,967 |  0.167 |  0.629 |       35,338 / 38,975 / 37,301 |
| HTTP      | DI         | Nest/Fastify |       45,910 |   45,132-46,995 |  0.139 |  0.427 |       45,139 / 47,002 / 45,917 |
| HTTP      | DI         | Nest/Express |       37,858 |   35,914-38,015 |  0.185 |  0.445 |       35,925 / 37,867 / 38,023 |
| WebSocket | Bare       | Effex/uWS    |       71,803 |   70,846-74,010 |  0.085 |  0.358 |       74,017 / 70,853 / 71,810 |
| WebSocket | Bare       | Nest/Fastify |       86,582 |   86,479-86,864 |  0.072 |  0.248 |       86,871 / 86,487 / 86,590 |
| WebSocket | Bare       | Nest/Express |       84,300 |   80,083-85,225 |  0.073 |  0.256 |       84,307 / 80,089 / 85,233 |
| WebSocket | Middleware | Effex/uWS    |       48,717 |   42,000-49,724 |  0.133 |  0.433 |       48,726 / 49,731 / 42,009 |
| WebSocket | Middleware | Nest/Fastify |       33,422 |   33,354-33,496 |  0.202 |  0.518 |       33,504 / 33,429 / 33,361 |
| WebSocket | Middleware | Nest/Express |       33,714 |   32,914-34,290 |  0.201 |  0.504 |       33,720 / 32,921 / 34,297 |
| WebSocket | DI         | Effex/uWS    |       57,792 |   56,776-58,154 |  0.111 |  0.371 |       58,161 / 57,804 / 56,782 |
| WebSocket | DI         | Nest/Fastify |       52,410 |   51,345-54,162 |  0.125 |  0.345 |       54,175 / 52,417 / 51,349 |
| WebSocket | DI         | Nest/Express |       52,118 |   51,198-52,865 |  0.124 |  0.369 |       52,869 / 51,205 / 52,129 |
| gRPC      | Bare       | Effex/uWS    |       21,238 |   19,864-21,844 |  0.318 |  1.633 |       19,868 / 21,240 / 21,848 |
| gRPC      | Bare       | Nest/Fastify |       24,059 |   23,894-24,138 |  0.279 |  1.796 |       23,897 / 24,064 / 24,142 |
| gRPC      | Bare       | Nest/Express |       23,470 |   23,353-24,065 |  0.283 |  1.843 |       24,068 / 23,357 / 23,472 |
| gRPC      | Middleware | Effex/uWS    |       17,979 |   17,269-18,996 |  0.388 |  1.352 |       19,000 / 17,984 / 17,272 |
| gRPC      | Middleware | Nest/Fastify |       19,162 |   19,071-19,234 |  0.362 |  1.296 |       19,167 / 19,239 / 19,077 |
| gRPC      | Middleware | Nest/Express |       19,086 |   18,918-19,190 |  0.364 |  1.227 |       19,192 / 19,088 / 18,920 |
| gRPC      | DI         | Effex/uWS    |       19,927 |   19,838-20,458 |  0.350 |  1.380 |       19,928 / 19,840 / 20,464 |
| gRPC      | DI         | Nest/Fastify |       20,514 |   20,504-20,822 |  0.331 |  1.441 |       20,507 / 20,519 / 20,824 |
| gRPC      | DI         | Nest/Express |       20,597 |   20,105-20,801 |  0.331 |  1.452 |       20,805 / 20,600 / 20,110 |
| Messaging | Bare       | Effex/uWS    |      192,085 | 187,053-201,960 |  0.039 |  0.064 |    201,964 / 187,056 / 192,089 |
| Messaging | Bare       | Nest/Fastify |      362,640 | 352,956-368,168 |  0.021 |  0.039 |    368,176 / 362,648 / 352,967 |
| Messaging | Bare       | Nest/Express |      363,208 | 351,657-366,655 |  0.021 |  0.038 |    366,664 / 363,216 / 351,664 |
| Messaging | Middleware | Effex/uWS    |       88,806 |   85,455-90,955 |  0.085 |  0.145 |       90,958 / 88,808 / 85,457 |
| Messaging | Middleware | Nest/Fastify |       58,480 |   58,167-58,865 |  0.131 |  0.298 |       58,486 / 58,872 / 58,176 |
| Messaging | Middleware | Nest/Express |       58,037 |   57,645-58,416 |  0.131 |  0.303 |       58,040 / 58,424 / 57,648 |
| Messaging | DI         | Effex/uWS    |      108,525 | 105,294-111,925 |  0.071 |  0.112 |    111,927 / 105,296 / 108,527 |
| Messaging | DI         | Nest/Fastify |      113,767 | 113,658-114,686 |  0.067 |  0.139 |    114,688 / 113,664 / 113,774 |
| Messaging | DI         | Nest/Express |      114,640 | 114,005-116,268 |  0.067 |  0.141 |    116,272 / 114,648 / 114,008 |
