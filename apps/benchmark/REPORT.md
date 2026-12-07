# Efkit vs. NestJS: transport dispatch benchmark

Run on 2026-12-07 with Node v24.22.3 on
linux 7.0.0-1020-azure (x64, AMD EPYC 7763 64-Core Processor, 4 logical CPUs available).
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

| Transport | Profile    |     Efkit/uWS (ops/s) |   Nest/Fastify (ops/s) | Nest/Express (ops/s) |
| --------- | ---------- | --------------------: | ---------------------: | -------------------: |
| HTTP      | Bare       | **10,371 (baseline)** |        10,351 (-0.19%) |      7,955 (-23.30%) |
| HTTP      | Middleware |  **6,401 (baseline)** |         6,032 (-5.77%) |      4,866 (-23.99%) |
| HTTP      | DI         |        6,318 (-8.20%) |   **6,882 (baseline)** |      5,642 (-18.02%) |
| WebSocket | Bare       | **21,044 (baseline)** |       15,665 (-25.56%) |     16,197 (-23.03%) |
| WebSocket | Middleware | **15,185 (baseline)** |        7,340 (-51.67%) |      7,786 (-48.73%) |
| WebSocket | DI         | **13,083 (baseline)** |       10,280 (-21.43%) |     10,069 (-23.04%) |
| gRPC      | Bare       |        4,234 (-4.73%) |         4,359 (-1.91%) | **4,444 (baseline)** |
| gRPC      | Middleware |  **4,559 (baseline)** |        3,975 (-12.81%) |      3,990 (-12.49%) |
| gRPC      | DI         |  **4,420 (baseline)** |        3,923 (-11.24%) |       4,070 (-7.91%) |
| Messaging | Bare       |     102,452 (-19.54%) | **127,340 (baseline)** |     123,932 (-2.68%) |
| Messaging | Middleware | **45,756 (baseline)** |       19,986 (-56.32%) |     19,926 (-56.45%) |
| Messaging | DI         |      35,378 (-19.53%) |  **43,964 (baseline)** |      43,617 (-0.79%) |

## Per-cell detail

Throughput uses each round's actual elapsed time, including in-flight completion.
p50 and p99 are medians of the per-round latency percentiles, not pooled percentiles.
Latency includes the client/transport where applicable. Open-loop queueing,
startup, and dependency acquisition are not measured. Server CPU per operation
is the worker process's busy CPU (user + system) from the start of warm-up to
the end of the measured window, divided by the operations completed in the
measured window; it separates server cost from client and loopback load but
still includes idle-time bookkeeping between requests.
The rate range is min-max over three rounds, not a confidence interval. Don't treat small or overlapping differences as wins.
HTTP Bare omits parsing; subtracting it from a loaded HTTP result does not isolate middleware or DI.
The middleware and DI profiles also differ in hook count, so they do not isolate the cost of a token lookup.

| Transport | Profile    | Stack        | Median ops/s |     Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| --------- | ---------- | ------------ | -----------: | --------------: | -----: | -----: | ---------------: | -----------------------------: |
| HTTP      | Bare       | Efkit/uWS    |       10,371 |    8,516-10,693 |  0.666 |  3.458 |           188.09 |        8,517 / 10,373 / 10,702 |
| HTTP      | Bare       | Nest/Fastify |       10,351 |    9,768-10,538 |  0.609 |  2.539 |           204.50 |        9,770 / 10,355 / 10,540 |
| HTTP      | Bare       | Nest/Express |        7,955 |     7,292-8,242 |  0.795 |  2.938 |           255.03 |          7,298 / 8,252 / 7,963 |
| HTTP      | Middleware | Efkit/uWS    |        6,401 |     6,343-6,782 |  0.967 |  3.680 |           296.85 |          6,407 / 6,349 / 6,792 |
| HTTP      | Middleware | Nest/Fastify |        6,032 |     6,022-6,583 |  1.043 |  3.153 |           313.81 |          6,028 / 6,590 / 6,040 |
| HTTP      | Middleware | Nest/Express |        4,866 |     4,853-5,048 |  1.443 |  3.602 |           394.31 |          4,860 / 5,056 / 4,874 |
| HTTP      | DI         | Efkit/uWS    |        6,318 |     6,193-6,440 |  0.997 |  3.542 |           307.46 |          6,447 / 6,199 / 6,325 |
| HTTP      | DI         | Nest/Fastify |        6,882 |     6,305-7,275 |  0.960 |  2.763 |           282.05 |          6,311 / 7,281 / 6,889 |
| HTTP      | DI         | Nest/Express |        5,642 |     5,408-5,708 |  1.150 |  3.424 |           345.43 |          5,714 / 5,649 / 5,414 |
| WebSocket | Bare       | Efkit/uWS    |       21,044 |   20,636-21,309 |  0.295 |  1.411 |            86.75 |       21,316 / 21,053 / 20,670 |
| WebSocket | Bare       | Nest/Fastify |       15,665 |   13,782-16,281 |  0.436 |  1.679 |           126.70 |       13,787 / 16,287 / 15,671 |
| WebSocket | Bare       | Nest/Express |       16,197 |   14,377-17,003 |  0.422 |  1.503 |           120.82 |       17,009 / 16,202 / 14,387 |
| WebSocket | Middleware | Efkit/uWS    |       15,185 |   14,721-15,548 |  0.443 |  1.507 |           118.76 |       15,555 / 14,727 / 15,192 |
| WebSocket | Middleware | Nest/Fastify |        7,340 |     7,138-7,472 |  0.882 |  2.515 |           244.85 |          7,145 / 7,348 / 7,478 |
| WebSocket | Middleware | Nest/Express |        7,786 |     6,952-8,057 |  0.830 |  2.549 |           244.89 |          8,066 / 6,962 / 7,794 |
| WebSocket | DI         | Efkit/uWS    |       13,083 |   10,747-13,164 |  0.500 |  1.789 |           143.51 |       10,752 / 13,090 / 13,171 |
| WebSocket | DI         | Nest/Fastify |       10,280 |    9,388-10,707 |  0.621 |  2.033 |           194.41 |        10,713 / 9,392 / 10,285 |
| WebSocket | DI         | Nest/Express |       10,069 |    8,739-10,554 |  0.617 |  2.133 |           198.08 |        8,744 / 10,565 / 10,074 |
| gRPC      | Bare       | Efkit/uWS    |        4,234 |     4,096-4,777 |  1.594 |  8.170 |           301.01 |          4,128 / 4,781 / 4,237 |
| gRPC      | Bare       | Nest/Fastify |        4,359 |     3,852-4,407 |  1.671 |  7.436 |           307.91 |          3,856 / 4,368 / 4,408 |
| gRPC      | Bare       | Nest/Express |        4,444 |     3,958-4,504 |  1.655 |  5.882 |           305.25 |          3,960 / 4,448 / 4,508 |
| gRPC      | Middleware | Efkit/uWS    |        4,559 |     4,255-4,559 |  1.630 |  6.528 |           306.31 |          4,258 / 4,560 / 4,561 |
| gRPC      | Middleware | Nest/Fastify |        3,975 |     3,605-3,997 |  1.899 |  4.696 |           366.46 |          3,616 / 3,980 / 4,000 |
| gRPC      | Middleware | Nest/Express |        3,990 |     3,765-4,024 |  1.836 |  5.058 |           365.07 |          3,768 / 4,026 / 3,992 |
| gRPC      | DI         | Efkit/uWS    |        4,420 |     4,106-4,422 |  1.680 |  6.681 |           319.98 |          4,110 / 4,424 / 4,424 |
| gRPC      | DI         | Nest/Fastify |        3,923 |     3,877-4,313 |  1.858 |  5.010 |           373.74 |          3,880 / 4,316 / 3,928 |
| gRPC      | DI         | Nest/Express |        4,070 |     3,944-4,143 |  1.805 |  4.896 |           355.04 |          3,950 / 4,145 / 4,087 |
| Messaging | Bare       | Efkit/uWS    |      102,452 |  98,845-102,681 |  0.068 |  0.162 |            19.13 |     98,848 / 102,455 / 102,684 |
| Messaging | Bare       | Nest/Fastify |      127,340 | 120,848-128,506 |  0.059 |  0.156 |            14.83 |    120,856 / 127,344 / 128,512 |
| Messaging | Bare       | Nest/Express |      123,932 | 122,893-127,977 |  0.059 |  0.166 |            15.27 |    123,936 / 122,898 / 127,984 |
| Messaging | Middleware | Efkit/uWS    |       45,756 |   44,677-47,829 |  0.158 |  0.340 |            40.39 |       47,830 / 45,757 / 44,678 |
| Messaging | Middleware | Nest/Fastify |       19,986 |   19,726-20,021 |  0.355 |  0.992 |            94.02 |       19,728 / 20,024 / 19,992 |
| Messaging | Middleware | Nest/Express |       19,926 |   19,130-20,171 |  0.358 |  0.996 |            93.51 |       19,136 / 19,928 / 20,176 |
| Messaging | DI         | Efkit/uWS    |       35,378 |   34,886-36,281 |  0.207 |  0.441 |            51.68 |       35,379 / 34,887 / 36,282 |
| Messaging | DI         | Nest/Fastify |       43,964 |   43,166-45,483 |  0.170 |  0.406 |            43.73 |       45,488 / 43,968 / 43,168 |
| Messaging | DI         | Nest/Express |       43,617 |   42,613-44,756 |  0.174 |  0.406 |            43.33 |       42,616 / 44,760 / 43,624 |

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

| Transport | Count/Mix   |     Efkit/uWS (ops/s) |   Nest/Fastify (ops/s) |   Nest/Express (ops/s) |
| --------- | ----------- | --------------------: | ---------------------: | ---------------------: |
| HTTP      | 1/map       |       10,091 (-1.78%) |  **10,274 (baseline)** |        8,210 (-20.09%) |
| WebSocket | 1/map       | **20,947 (baseline)** |       15,327 (-26.83%) |       15,635 (-25.36%) |
| gRPC      | 1/map       |        4,335 (-4.35%) |   **4,532 (baseline)** |         4,392 (-3.08%) |
| Messaging | 1/map       |     100,926 (-20.97%) |       125,983 (-1.35%) | **127,712 (baseline)** |
| HTTP      | 1/pattern   |        9,763 (-1.10%) |   **9,872 (baseline)** |        8,010 (-18.87%) |
| WebSocket | 1/pattern   | **19,787 (baseline)** |       13,094 (-33.82%) |       14,263 (-27.92%) |
| gRPC      | 1/pattern   |  **4,476 (baseline)** |         4,123 (-7.89%) |         4,231 (-5.46%) |
| Messaging | 1/pattern   |      87,213 (-27.91%) |       120,539 (-0.37%) | **120,983 (baseline)** |
| HTTP      | 32/map      |       10,269 (-1.27%) |  **10,401 (baseline)** |        7,818 (-24.83%) |
| WebSocket | 32/map      | **21,186 (baseline)** |       16,016 (-24.40%) |       14,880 (-29.76%) |
| gRPC      | 32/map      |  **4,675 (baseline)** |         4,401 (-5.86%) |         4,484 (-4.09%) |
| Messaging | 32/map      |      99,162 (-21.97%) | **127,084 (baseline)** |       126,247 (-0.66%) |
| HTTP      | 32/pattern  | **10,276 (baseline)** |        10,014 (-2.55%) |        7,981 (-22.33%) |
| WebSocket | 32/pattern  | **19,703 (baseline)** |       14,458 (-26.62%) |       14,807 (-24.85%) |
| gRPC      | 32/pattern  |  **4,705 (baseline)** |        4,202 (-10.68%) |         4,239 (-9.91%) |
| Messaging | 32/pattern  |      92,380 (-24.20%) | **121,869 (baseline)** |       118,287 (-2.94%) |
| HTTP      | 512/map     |        9,842 (-4.55%) |  **10,311 (baseline)** |        6,053 (-41.30%) |
| WebSocket | 512/map     | **19,138 (baseline)** |       14,458 (-24.45%) |       16,674 (-12.87%) |
| gRPC      | 512/map     |        4,207 (-8.39%) |   **4,592 (baseline)** |         4,507 (-1.87%) |
| Messaging | 512/map     |      95,099 (-26.11%) |       127,281 (-1.10%) | **128,696 (baseline)** |
| HTTP      | 512/pattern |       10,032 (-4.74%) |  **10,531 (baseline)** |        5,850 (-44.45%) |
| WebSocket | 512/pattern | **18,373 (baseline)** |       15,763 (-14.21%) |       15,224 (-17.14%) |
| gRPC      | 512/pattern |  **4,670 (baseline)** |         4,457 (-4.56%) |         4,207 (-9.90%) |
| Messaging | 512/pattern |      90,553 (-26.70%) | **123,535 (baseline)** |       122,289 (-1.01%) |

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
| di=128/0  | Efkit/uWS    |       25,893 |   25,404-26,071 |  0.290 |  0.710 |            67.18 |        302 |       25,894 / 26,072 / 25,405 |
| di=128/0  | Nest/Fastify |       95,209 |   93,294-95,999 |  0.077 |  0.194 |            16.85 |         82 |       96,002 / 95,212 / 93,297 |
| di=0/32   | Efkit/uWS    |      155,740 | 152,603-160,377 |  0.047 |  0.098 |            11.65 | scope only |    152,608 / 155,747 / 160,381 |
| di=0/32   | Nest/Fastify |        9,569 |     8,338-9,843 |  0.715 |  3.744 |           213.95 |       3266 |          8,344 / 9,576 / 9,848 |
| di=128/32 | Efkit/uWS    |       24,747 |   24,595-25,388 |  0.302 |  0.712 |            70.05 |        316 |       24,596 / 24,748 / 25,389 |
| di=128/32 | Nest/Fastify |        8,299 |     8,263-8,503 |  0.810 |  3.634 |           241.68 |        753 |          8,264 / 8,504 / 8,304 |
