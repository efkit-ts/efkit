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

| Profile    |     Efkit/uWS (ops/s) | Nest/Fastify (ops/s) |
| ---------- | --------------------: | -------------------: |
| Bare       | **68,793 (baseline)** |      65,860 (-4.26%) |
| Middleware | **59,438 (baseline)** |     51,260 (-13.76%) |

### Per-cell detail

| Profile    | Stack        | Median ops/s |   Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| ---------- | ------------ | -----------: | ------------: | -----: | -----: | ---------------: | -----------------------------: |
| Bare       | Efkit/uWS    |       68,793 | 46,759-69,200 |  0.081 |  0.271 |            26.67 |       46,762 / 68,911 / 69,204 |
| Bare       | Nest/Fastify |       65,860 | 59,105-66,178 |  0.083 |  0.346 |            29.91 |       59,145 / 65,924 / 66,182 |
| Middleware | Efkit/uWS    |       59,438 | 58,538-59,796 |  0.113 |  0.419 |            34.18 |       58,545 / 59,801 / 59,442 |
| Middleware | Nest/Fastify |       51,260 | 49,965-51,302 |  0.109 |  0.834 |            39.03 |       49,974 / 51,309 / 51,267 |

### Cold startup

| Profile    | Stack        | Median startup ms |    Range ms |
| ---------- | ------------ | ----------------: | ----------: |
| Bare       | Efkit/uWS    |             167.7 | 165.6-177.4 |
| Bare       | Nest/Fastify |             258.1 | 257.6-302.2 |
| Middleware | Efkit/uWS    |             179.1 | 169.2-186.0 |
| Middleware | Nest/Fastify |             252.4 | 248.7-272.2 |

### Event-count batches (Bare)

| Count/Mix   |     Efkit/uWS (ops/s) | Nest/Fastify (ops/s) |
| ----------- | --------------------: | -------------------: |
| 1/map       | **69,509 (baseline)** |      66,934 (-3.70%) |
| 1/pattern   | **68,094 (baseline)** |      65,671 (-3.56%) |
| 32/map      | **68,555 (baseline)** |      65,468 (-4.50%) |
| 32/pattern  | **68,771 (baseline)** |      65,315 (-5.03%) |
| 512/map     | **68,717 (baseline)** |      66,294 (-3.53%) |
| 512/pattern | **69,267 (baseline)** |      65,533 (-5.39%) |

## Test set 2: Bun — Efkit vs. Hono

### Median throughput at a glance

| Profile    |     Efkit/Bun (ops/s) |       Hono/Bun (ops/s) |
| ---------- | --------------------: | ---------------------: |
| Bare       |      121,981 (-9.31%) | **134,509 (baseline)** |
| Middleware | **76,233 (baseline)** |        69,740 (-8.52%) |

### Per-cell detail

| Profile    | Stack     | Median ops/s |     Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| ---------- | --------- | -----------: | --------------: | -----: | -----: | ---------------: | -----------------------------: |
| Bare       | Efkit/Bun |      121,981 | 121,408-122,723 |  0.059 |  0.177 |            13.27 |    121,415 / 121,987 / 122,730 |
| Bare       | Hono/Bun  |      134,509 | 129,568-137,600 |  0.055 |  0.183 |            10.71 |    129,573 / 134,517 / 137,606 |
| Middleware | Efkit/Bun |       76,233 |   75,264-77,284 |  0.099 |  0.518 |            23.09 |       75,271 / 76,240 / 77,292 |
| Middleware | Hono/Bun  |       69,740 |   65,474-70,505 |  0.106 |  0.365 |            23.57 |       70,513 / 65,480 / 69,747 |

### Cold startup

| Profile    | Stack     | Median startup ms |   Range ms |
| ---------- | --------- | ----------------: | ---------: |
| Bare       | Efkit/Bun |              91.9 | 89.9-110.3 |
| Bare       | Hono/Bun  |              24.5 |  23.5-26.1 |
| Middleware | Efkit/Bun |              95.7 | 91.1-108.4 |
| Middleware | Hono/Bun  |              24.0 |  23.3-25.9 |

### Event-count batches (Bare)

| Count/Mix   | Efkit/Bun (ops/s) |       Hono/Bun (ops/s) |
| ----------- | ----------------: | ---------------------: |
| 1/map       |  122,483 (-9.95%) | **136,023 (baseline)** |
| 1/pattern   |  121,637 (-8.24%) | **132,556 (baseline)** |
| 32/map      | 122,819 (-10.38%) | **137,048 (baseline)** |
| 32/pattern  |  118,919 (-9.94%) | **132,044 (baseline)** |
| 512/map     |  122,233 (-9.77%) | **135,467 (baseline)** |
| 512/pattern |  118,867 (-2.37%) | **121,755 (baseline)** |
