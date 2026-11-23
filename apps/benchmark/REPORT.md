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
- Every sample audits one real operation before warm-up: the input, exact order and number of hooks, token identity, and response or completed mock delivery. The audit is off during measurement. Each of the 36 cells ran 5 times in rotating order, one cell at a time, with 500 ms warm-up and 1000 ms measured per sample.
- 8 closed-loop lanes, at most one operation per lane: HTTP/1.1 keep-alive connections, persistent WebSockets, and unary calls on a shared gRPC channel. Network clients and servers run in separate processes on loopback. Messaging measures in-process delivery from raw JSON bytes through dispatch completion; there is no broker, network, reply, retry, or publication.

## Median throughput at a glance

Higher is better. These are synthetic workloads, not estimates of application capacity.
The highest median throughput in each row is the baseline. Percentages show how
far each other stack falls below it (`(stack - baseline) / baseline × 100`).

| Transport | Profile    |     Effex/uWS (ops/s) |  Nest/Fastify (ops/s) |   Nest/Express (ops/s) |
| --------- | ---------- | --------------------: | --------------------: | ---------------------: |
| HTTP      | Bare       |      56,884 (-19.46%) | **70,631 (baseline)** |        63,706 (-9.80%) |
| HTTP      | Middleware |      32,764 (-11.16%) | **36,879 (baseline)** |       32,282 (-12.46%) |
| HTTP      | DI         |      36,275 (-16.01%) | **43,192 (baseline)** |       36,037 (-16.57%) |
| WebSocket | Bare       |      75,594 (-11.43%) |       85,177 (-0.20%) |  **85,350 (baseline)** |
| WebSocket | Middleware | **48,760 (baseline)** |      33,839 (-30.60%) |       33,309 (-31.69%) |
| WebSocket | DI         | **55,349 (baseline)** |      48,993 (-11.48%) |        53,192 (-3.90%) |
| gRPC      | Bare       |      19,986 (-15.39%) |       23,278 (-1.46%) |  **23,623 (baseline)** |
| gRPC      | Middleware |       18,540 (-1.55%) |       18,732 (-0.53%) |  **18,831 (baseline)** |
| gRPC      | DI         |       19,725 (-2.21%) |       19,909 (-1.29%) |  **20,170 (baseline)** |
| Messaging | Bare       |     185,872 (-47.50%) |      351,154 (-0.81%) | **354,031 (baseline)** |
| Messaging | Middleware | **88,699 (baseline)** |      57,818 (-34.81%) |       57,435 (-35.25%) |
| Messaging | DI         |     102,551 (-11.81%) |      110,006 (-5.40%) | **116,279 (baseline)** |

## Per-cell detail

Throughput uses each round's actual elapsed time, including in-flight completion.
p50 and p99 are medians of the per-round latency percentiles, not pooled percentiles.
Latency includes the client/transport where applicable. Open-loop queueing,
startup, and dependency acquisition are not measured. The rate range is min-max
over three rounds, not a confidence interval. Don't treat small or overlapping differences as wins.
HTTP Bare omits parsing; subtracting it from a loaded HTTP result does not isolate middleware or DI.
The middleware and DI profiles also differ in hook count, so they do not isolate the cost of a token lookup.

| Transport | Profile    | Stack        | Median ops/s |     Range ops/s | p50 ms | p99 ms |                  Completed operations per round |
| --------- | ---------- | ------------ | -----------: | --------------: | -----: | -----: | ----------------------------------------------: |
| HTTP      | Bare       | Effex/uWS    |       56,884 |   54,283-67,831 |  0.108 |  0.552 |      56,546 / 63,407 / 56,888 / 54,288 / 67,837 |
| HTTP      | Bare       | Nest/Fastify |       70,631 |   66,327-76,889 |  0.105 |  0.378 |      72,150 / 67,191 / 70,635 / 66,331 / 76,894 |
| HTTP      | Bare       | Nest/Express |       63,706 |   48,948-67,271 |  0.098 |  0.364 |      63,712 / 64,513 / 48,954 / 56,159 / 67,278 |
| HTTP      | Middleware | Effex/uWS    |       32,764 |   31,849-33,270 |  0.201 |  0.689 |      32,324 / 31,855 / 33,029 / 33,278 / 32,771 |
| HTTP      | Middleware | Nest/Fastify |       36,879 |   34,456-37,389 |  0.185 |  0.498 |      36,047 / 37,397 / 34,463 / 36,886 / 37,290 |
| HTTP      | Middleware | Nest/Express |       32,282 |   30,108-32,311 |  0.213 |  0.552 |      30,118 / 32,318 / 31,070 / 32,321 / 32,290 |
| HTTP      | DI         | Effex/uWS    |       36,275 |   28,267-37,033 |  0.183 |  0.552 |      35,995 / 37,040 / 28,273 / 36,557 / 36,283 |
| HTTP      | DI         | Nest/Fastify |       43,192 |   36,673-47,790 |  0.144 |  0.531 |      44,389 / 42,054 / 36,678 / 43,199 / 47,798 |
| HTTP      | DI         | Nest/Express |       36,037 |   34,206-36,943 |  0.188 |  0.512 |      34,213 / 36,949 / 34,989 / 36,046 / 36,468 |
| WebSocket | Bare       | Effex/uWS    |       75,594 |   73,179-79,042 |  0.083 |  0.305 |      74,302 / 73,186 / 75,620 / 77,473 / 79,050 |
| WebSocket | Bare       | Nest/Fastify |       85,177 |   78,777-92,772 |  0.071 |  0.246 |      84,930 / 78,784 / 85,187 / 89,795 / 92,780 |
| WebSocket | Bare       | Nest/Express |       85,350 |   82,700-92,354 |  0.070 |  0.234 |      88,487 / 82,708 / 85,359 / 84,815 / 92,361 |
| WebSocket | Middleware | Effex/uWS    |       48,760 |   45,050-50,491 |  0.133 |  0.435 |      45,057 / 50,498 / 48,767 / 46,008 / 50,166 |
| WebSocket | Middleware | Nest/Fastify |       33,839 |   30,913-35,174 |  0.202 |  0.497 |      30,919 / 35,184 / 33,889 / 33,846 / 33,145 |
| WebSocket | Middleware | Nest/Express |       33,309 |   31,942-34,184 |  0.202 |  0.498 |      31,959 / 32,863 / 34,191 / 33,598 / 33,316 |
| WebSocket | DI         | Effex/uWS    |       55,349 |   49,937-56,921 |  0.112 |  0.400 |      56,353 / 56,928 / 49,945 / 51,169 / 55,356 |
| WebSocket | DI         | Nest/Fastify |       48,993 |   45,495-55,192 |  0.126 |  0.531 |      48,733 / 45,500 / 55,200 / 48,999 / 52,687 |
| WebSocket | DI         | Nest/Express |       53,192 |   41,575-53,721 |  0.126 |  0.338 |      48,417 / 53,690 / 53,728 / 41,579 / 53,199 |
| gRPC      | Bare       | Effex/uWS    |       19,986 |   17,446-21,438 |  0.326 |  1.794 |      19,991 / 17,929 / 17,448 / 21,440 / 21,377 |
| gRPC      | Bare       | Nest/Fastify |       23,278 |   21,415-24,145 |  0.287 |  1.865 |      23,280 / 22,677 / 21,416 / 23,461 / 24,160 |
| gRPC      | Bare       | Nest/Express |       23,623 |   20,893-24,299 |  0.284 |  1.797 |      24,256 / 23,620 / 23,624 / 20,896 / 24,336 |
| gRPC      | Middleware | Effex/uWS    |       18,540 |   17,926-18,692 |  0.390 |  1.376 |      18,440 / 18,696 / 18,544 / 17,928 / 18,664 |
| gRPC      | Middleware | Nest/Fastify |       18,732 |   18,074-19,637 |  0.363 |  1.294 |      18,648 / 18,080 / 19,640 / 18,769 / 19,336 |
| gRPC      | Middleware | Nest/Express |       18,831 |   17,548-19,332 |  0.369 |  1.301 |      17,552 / 18,424 / 18,832 / 19,336 / 19,048 |
| gRPC      | DI         | Effex/uWS    |       19,725 |   19,496-19,983 |  0.354 |  1.434 |      19,952 / 19,501 / 19,985 / 19,600 / 19,728 |
| gRPC      | DI         | Nest/Fastify |       19,909 |   18,132-20,596 |  0.338 |  1.388 |      18,136 / 19,912 / 19,850 / 19,952 / 20,600 |
| gRPC      | DI         | Nest/Express |       20,170 |   18,917-21,099 |  0.338 |  1.365 |      20,192 / 18,920 / 20,440 / 19,208 / 21,104 |
| Messaging | Bare       | Effex/uWS    |      185,872 | 179,032-203,601 |  0.039 |  0.090 | 179,035 / 185,875 / 181,157 / 197,139 / 203,604 |
| Messaging | Bare       | Nest/Fastify |      351,154 | 331,372-368,768 |  0.021 |  0.042 | 331,380 / 351,160 / 368,776 / 350,467 / 367,837 |
| Messaging | Bare       | Nest/Express |      354,031 | 336,929-376,430 |  0.021 |  0.042 | 336,936 / 354,040 / 376,440 / 350,936 / 369,568 |
| Messaging | Middleware | Effex/uWS    |       88,699 |   74,766-91,257 |  0.087 |  0.170 |      86,567 / 88,701 / 74,768 / 91,121 / 91,259 |
| Messaging | Middleware | Nest/Fastify |       57,818 |   54,898-58,677 |  0.131 |  0.298 |      56,000 / 57,824 / 58,488 / 54,904 / 58,680 |
| Messaging | Middleware | Nest/Express |       57,435 |   56,582-58,758 |  0.131 |  0.294 |      56,584 / 57,440 / 58,344 / 57,216 / 58,760 |
| Messaging | DI         | Effex/uWS    |      102,551 | 100,911-113,794 |  0.069 |  0.235 | 105,275 / 100,913 / 102,555 / 102,543 / 113,796 |
| Messaging | DI         | Nest/Fastify |      110,006 |  96,034-120,009 |  0.067 |  0.169 |  108,008 / 96,040 / 110,008 / 117,264 / 120,016 |
| Messaging | DI         | Nest/Express |      116,279 | 112,122-119,324 |  0.065 |  0.141 | 112,256 / 112,128 / 118,328 / 116,288 / 119,328 |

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

| Transport | Count/Mix   | Effex/uWS (ops/s) |   Nest/Fastify (ops/s) |   Nest/Express (ops/s) |
| --------- | ----------- | ----------------: | ---------------------: | ---------------------: |
| HTTP      | 1/map       |  58,386 (-20.10%) |  **73,072 (baseline)** |       65,714 (-10.07%) |
| WebSocket | 1/map       |  72,033 (-15.82%) |  **85,569 (baseline)** |        85,244 (-0.38%) |
| gRPC      | 1/map       |   21,544 (-8.20%) |  **23,469 (baseline)** |        22,666 (-3.42%) |
| Messaging | 1/map       | 186,339 (-47.89%) |       346,477 (-3.10%) | **357,554 (baseline)** |
| HTTP      | 1/pattern   |  59,312 (-16.19%) |  **70,773 (baseline)** |        65,025 (-8.12%) |
| WebSocket | 1/pattern   |  73,148 (-15.90%) |  **86,980 (baseline)** |        85,625 (-1.56%) |
| gRPC      | 1/pattern   |  21,090 (-10.89%) |  **23,667 (baseline)** |        22,391 (-5.39%) |
| Messaging | 1/pattern   | 181,507 (-50.34%) | **365,520 (baseline)** |       354,983 (-2.88%) |
| HTTP      | 32/map      |  59,207 (-21.21%) |  **75,145 (baseline)** |       59,217 (-21.20%) |
| WebSocket | 32/map      |  75,451 (-10.15%) |  **83,971 (baseline)** |        83,666 (-0.36%) |
| gRPC      | 32/map      |   22,122 (-7.72%) |        23,669 (-1.26%) |  **23,972 (baseline)** |
| Messaging | 32/map      | 199,943 (-45.57%) | **367,344 (baseline)** |       365,191 (-0.59%) |
| HTTP      | 32/pattern  |  60,093 (-18.51%) |  **73,739 (baseline)** |       61,669 (-16.37%) |
| WebSocket | 32/pattern  |  75,493 (-10.87%) |  **84,699 (baseline)** |        81,194 (-4.14%) |
| gRPC      | 32/pattern  |   21,843 (-8.23%) |        22,876 (-3.89%) |  **23,803 (baseline)** |
| Messaging | 32/pattern  | 177,811 (-49.37%) | **351,229 (baseline)** |       347,500 (-1.06%) |
| HTTP      | 512/map     |  54,882 (-17.60%) |  **66,607 (baseline)** |       30,769 (-53.80%) |
| WebSocket | 512/map     |  72,315 (-11.87%) |  **82,055 (baseline)** |       71,550 (-12.80%) |
| gRPC      | 512/map     |  20,351 (-11.05%) |        22,330 (-2.40%) |  **22,878 (baseline)** |
| Messaging | 512/map     | 163,432 (-53.27%) |      313,912 (-10.25%) | **349,763 (baseline)** |
| HTTP      | 512/pattern |  53,370 (-21.06%) |  **67,610 (baseline)** |       29,856 (-55.84%) |
| WebSocket | 512/pattern |  65,485 (-20.00%) |        76,024 (-7.12%) |  **81,854 (baseline)** |
| gRPC      | 512/pattern |   21,156 (-7.43%) |        21,949 (-3.96%) |  **22,855 (baseline)** |
| Messaging | 512/pattern | 171,117 (-51.48%) |       340,569 (-3.43%) | **352,684 (baseline)** |
