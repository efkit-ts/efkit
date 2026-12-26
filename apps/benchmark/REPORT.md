# Efkit vs. NestJS/Fastify and Hono: HTTP dispatch benchmark

Run on 2026-12-26 with Node 24.17.0 and Bun 1.5.0 on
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
| Bare       | **70,064 (baseline)** |      66,627 (-4.91%) |
| Middleware | **60,322 (baseline)** |     51,964 (-13.86%) |

### Per-cell detail

| Profile    | Stack        | Median ops/s |   Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| ---------- | ------------ | -----------: | ------------: | -----: | -----: | ---------------: | -----------------------------: |
| Bare       | Efkit/uWS    |       70,064 | 61,906-72,344 |  0.080 |  0.239 |            25.90 |       61,910 / 72,350 / 70,069 |
| Bare       | Nest/Fastify |       66,627 | 65,102-68,320 |  0.085 |  0.293 |            29.54 |       65,106 / 68,324 / 66,631 |
| Middleware | Efkit/uWS    |       60,322 | 59,666-61,025 |  0.101 |  0.290 |            33.91 |       60,328 / 61,031 / 59,674 |
| Middleware | Nest/Fastify |       51,964 | 50,769-52,788 |  0.110 |  0.814 |            38.11 |       52,796 / 51,972 / 50,776 |

### Cold startup

| Profile    | Stack        | Median startup ms |    Range ms |
| ---------- | ------------ | ----------------: | ----------: |
| Bare       | Efkit/uWS    |             165.1 | 154.5-182.3 |
| Bare       | Nest/Fastify |             249.1 | 246.1-295.2 |
| Middleware | Efkit/uWS    |             176.9 | 168.7-185.9 |
| Middleware | Nest/Fastify |             253.2 | 248.9-268.2 |

### Event-count batches (Bare)

| Count/Mix   |     Efkit/uWS (ops/s) | Nest/Fastify (ops/s) |
| ----------- | --------------------: | -------------------: |
| 1/map       | **71,234 (baseline)** |      66,240 (-7.01%) |
| 1/pattern   | **71,639 (baseline)** |      69,485 (-3.01%) |
| 32/map      | **71,714 (baseline)** |      69,418 (-3.20%) |
| 32/pattern  | **72,108 (baseline)** |      68,477 (-5.03%) |
| 512/map     | **72,178 (baseline)** |      68,432 (-5.19%) |
| 512/pattern | **69,921 (baseline)** |      68,474 (-2.07%) |

## Test set 2: Bun — Efkit vs. Hono

### Median throughput at a glance

| Profile    | Efkit/Bun (ops/s) |       Hono/Bun (ops/s) |
| ---------- | ----------------: | ---------------------: |
| Bare       | 116,931 (-12.03%) | **132,914 (baseline)** |
| Middleware |   67,634 (-6.23%) |  **72,131 (baseline)** |

### Per-cell detail

| Profile    | Stack     | Median ops/s |     Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| ---------- | --------- | -----------: | --------------: | -----: | -----: | ---------------: | -----------------------------: |
| Bare       | Efkit/Bun |      116,931 | 115,368-117,137 |  0.062 |  0.154 |            14.03 |    115,376 / 117,144 / 116,937 |
| Bare       | Hono/Bun  |      132,914 | 132,528-134,054 |  0.055 |  0.159 |            10.80 |    132,534 / 132,920 / 134,058 |
| Middleware | Efkit/Bun |       67,634 |   66,425-68,468 |  0.101 |  0.550 |            26.83 |       66,432 / 67,663 / 68,488 |
| Middleware | Hono/Bun  |       72,131 |   71,237-72,442 |  0.102 |  0.350 |            23.06 |       72,449 / 71,242 / 72,137 |

### Cold startup

| Profile    | Stack     | Median startup ms |  Range ms |
| ---------- | --------- | ----------------: | --------: |
| Bare       | Efkit/Bun |              92.2 | 87.0-92.7 |
| Bare       | Hono/Bun  |              25.7 | 25.7-25.9 |
| Middleware | Efkit/Bun |              95.7 | 87.6-96.1 |
| Middleware | Hono/Bun  |              26.2 | 24.7-30.8 |

### Event-count batches (Bare)

| Count/Mix   | Efkit/Bun (ops/s) |       Hono/Bun (ops/s) |
| ----------- | ----------------: | ---------------------: |
| 1/map       | 115,667 (-14.16%) | **134,741 (baseline)** |
| 1/pattern   | 113,480 (-15.10%) | **133,662 (baseline)** |
| 32/map      | 113,064 (-16.55%) | **135,490 (baseline)** |
| 32/pattern  | 112,330 (-15.20%) | **132,457 (baseline)** |
| 512/map     | 112,127 (-17.83%) | **136,462 (baseline)** |
| 512/pattern |  111,459 (-8.36%) | **121,627 (baseline)** |
