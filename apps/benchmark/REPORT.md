# Efkit vs. NestJS/Fastify and Hono: HTTP dispatch benchmark

Run on 2026-12-27 with Node 24.17.0 and Bun 1.5.0 on
darwin 27.2.0 (arm64, Apple M5, 10 logical CPUs available).
Versions are pinned in the lockfile. See the [benchmark guide](./README.md) for reproduction and the [baseline feature comparison](../../docs/performance/baseline.md) for candidate parity.

## What ran

- **Test sets:** Node.js compares Efkit/uWebSockets.js with NestJS/Fastify; Bun compares Efkit with Hono. Each set runs the same HTTP workload and audits on its runtime.
- **Bare:** no workload middleware. The parity scopes below stay enabled. HTTP sends no request body.
- **Middleware:** 48 independent no-op handlers across guard/validate/result (16 each), with a JSON request body up to 1 MiB.
- **Request scope:** Efkit uses native Effect lifecycle scopes; Nest uses `nestjs-cls` (`ClsModule`); Hono uses its `contextStorage()` AsyncLocalStorage middleware with a per-request context and `DisposableStack`. One operation scope per request carries an isolated ID, timestamp, store and disposable resources. Two overlapping audit requests verify distinct IDs and stores, context propagation across an asynchronous boundary, and resource cleanup before completion.
- **HTTP matching and query parsing:** case-sensitive routing with significant trailing slashes and the query `trial=benchmark`. Efkit configures `HttpRouter.RouterConfig`; Nest/Fastify and Hono use their framework defaults with strict trailing-slash matching.
- **HTTP body and response:** Bare sends no body and does not parse one; Middleware parses JSON up to 1 MiB with no shape constraints, returning 400 for invalid JSON and 413 above the limit. Every stack returns HTTP 200 with a JSON reply. No application logging, validation schemas, auth, compression, CORS, or business logic were added.
- Every sample audits one real operation before warm-up: input, exact order and number of hooks, query, response status and body. The audit is off during measurement. Each of the 32 cells ran 3 times in rotating order, one cell at a time, with 500 ms warm-up and 1000 ms measured per sample.
- 8 closed-loop lanes, at most one operation per lane: HTTP/1.1 keep-alive connections on loopback. Network clients and servers run in separate processes using the runtime under test (Node's `node:http` client or Bun's `fetch`). Server CPU per operation is the worker process's busy CPU (user + system) from the start of warm-up to the end of the measured window, divided by completed operations; it separates server cost from client and loopback load but still includes idle-time bookkeeping between requests.
- Throughput uses each round's actual elapsed time, including in-flight completion. p50 and p99 are medians of the per-round latency percentiles, not pooled percentiles. Latency includes the client/transport where applicable. Open-loop queueing and dependency acquisition are not measured. Cold startup is the elapsed time from spawning a worker process to receiving its listening-port message, including runtime startup, module loading, app construction and server bind; it is reported separately from the throughput window. The rate range is min-max over the rounds, not a confidence interval; don't treat small or overlapping differences as wins.

## Test set 1: Node.js — Efkit/uWS vs. NestJS/Fastify

### Median throughput at a glance

| Profile    |     Efkit/uWS (ops/s) |  Nest/Fastify (ops/s) |
| ---------- | --------------------: | --------------------: |
| Bare       |       66,249 (-0.48%) | **66,566 (baseline)** |
| Middleware | **61,005 (baseline)** |      51,454 (-15.66%) |

### Per-cell detail

| Profile    | Stack        | Median ops/s |   Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| ---------- | ------------ | -----------: | ------------: | -----: | -----: | ---------------: | -----------------------------: |
| Bare       | Efkit/uWS    |       66,249 | 56,196-70,908 |  0.088 |  0.315 |            27.12 |       56,200 / 70,912 / 66,253 |
| Bare       | Nest/Fastify |       66,566 | 64,845-66,772 |  0.088 |  0.307 |            29.54 |       66,780 / 66,570 / 64,849 |
| Middleware | Efkit/uWS    |       61,005 | 59,551-61,067 |  0.112 |  0.367 |            33.23 |       61,014 / 61,073 / 59,558 |
| Middleware | Nest/Fastify |       51,454 | 51,186-51,497 |  0.110 |  0.833 |            38.57 |       51,504 / 51,194 / 51,461 |

### Cold startup

| Profile    | Stack        | Median startup ms |    Range ms |
| ---------- | ------------ | ----------------: | ----------: |
| Bare       | Efkit/uWS    |             176.9 | 167.9-615.0 |
| Bare       | Nest/Fastify |             268.5 | 256.1-366.1 |
| Middleware | Efkit/uWS    |             171.7 | 170.0-174.3 |
| Middleware | Nest/Fastify |             267.7 | 255.2-294.5 |

### Event-count batches (Bare)

| Count/Mix   |     Efkit/uWS (ops/s) | Nest/Fastify (ops/s) |
| ----------- | --------------------: | -------------------: |
| 1/map       | **71,318 (baseline)** |      67,063 (-5.97%) |
| 1/pattern   | **70,467 (baseline)** |      67,457 (-4.27%) |
| 32/map      | **70,809 (baseline)** |      68,264 (-3.59%) |
| 32/pattern  | **71,426 (baseline)** |      67,104 (-6.05%) |
| 512/map     | **68,169 (baseline)** |      66,218 (-2.86%) |
| 512/pattern | **68,386 (baseline)** |      64,847 (-5.17%) |

## Test set 2: Bun — Efkit vs. Hono

### Median throughput at a glance

| Profile    |     Efkit/Bun (ops/s) |       Hono/Bun (ops/s) |
| ---------- | --------------------: | ---------------------: |
| Bare       |      118,169 (-7.61%) | **127,899 (baseline)** |
| Middleware | **73,460 (baseline)** |        69,655 (-5.18%) |

### Per-cell detail

| Profile    | Stack     | Median ops/s |     Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| ---------- | --------- | -----------: | --------------: | -----: | -----: | ---------------: | -----------------------------: |
| Bare       | Efkit/Bun |      118,169 | 116,152-119,035 |  0.060 |  0.164 |            13.47 |    118,175 / 116,158 / 119,042 |
| Bare       | Hono/Bun  |      127,899 | 121,543-131,151 |  0.056 |  0.183 |            11.03 |    121,549 / 131,157 / 127,904 |
| Middleware | Efkit/Bun |       73,460 |   72,966-75,418 |  0.103 |  0.527 |            23.81 |       75,425 / 73,467 / 72,972 |
| Middleware | Hono/Bun  |       69,655 |   69,176-69,729 |  0.104 |  0.366 |            23.70 |       69,666 / 69,736 / 69,191 |

### Cold startup

| Profile    | Stack     | Median startup ms |  Range ms |
| ---------- | --------- | ----------------: | --------: |
| Bare       | Efkit/Bun |              92.4 | 91.0-93.9 |
| Bare       | Hono/Bun  |              24.0 | 21.9-26.4 |
| Middleware | Efkit/Bun |              96.6 | 95.4-99.8 |
| Middleware | Hono/Bun  |              24.0 | 22.8-39.0 |

### Event-count batches (Bare)

| Count/Mix   | Efkit/Bun (ops/s) |       Hono/Bun (ops/s) |
| ----------- | ----------------: | ---------------------: |
| 1/map       |  116,959 (-8.90%) | **128,383 (baseline)** |
| 1/pattern   |  117,794 (-8.71%) | **129,027 (baseline)** |
| 32/map      |  118,391 (-7.03%) | **127,338 (baseline)** |
| 32/pattern  |  116,760 (-7.76%) | **126,583 (baseline)** |
| 512/map     |  116,501 (-9.59%) | **128,852 (baseline)** |
| 512/pattern |  113,912 (-1.92%) | **116,146 (baseline)** |
