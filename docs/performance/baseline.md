# HTTP dispatch benchmark baseline

> For agents and contributors measuring HTTP performance. Kind: reference.

This document defines the two HTTP benchmark test sets, checks candidate feature parity, records
baseline measurements and summarizes current results after optimization. Gap analysis and the
optimization record are in [analysis.md](./analysis.md). The harness lives in
[apps/benchmark](../../apps/benchmark/README.md) and writes the raw report to
[REPORT.md](../../apps/benchmark/REPORT.md).

## Test sets

| Set | Runtime         | Candidate A                                                                | Candidate B                                      |
| --- | --------------- | -------------------------------------------------------------------------- | ------------------------------------------------ |
| 1   | Node.js 24.17.0 | Efkit with uWebSockets.js (`@efkit/http-uws`)                              | NestJS with Fastify (`@nestjs/platform-fastify`) |
| 2   | Bun 1.5.0       | Efkit with Effect's Bun HTTP server (`@effect/platform-bun/BunHttpServer`) | Hono on Bun                                      |

Both sets run the same HTTP workload, the same Bare and Middleware profiles, and the same event-count batches. The suite measures HTTP dispatch only; DI lookups and container resolution are not part of the workload. Each set runs on its own runtime with a client process and a server process on loopback.

## Feature parity

Every candidate implements the same endpoint and lifecycle behavior. The framework-specific mechanism differs, but the observable workload does not.

| Capability                | Efkit/uWS (Node.js)                                                                                                                                                                                       | NestJS/Fastify (Node.js)                                                                                                                                                              | Efkit/Bun (Bun)                                        | Hono/Bun (Bun)                                                                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP server               | Node.js `uWebSockets.js` layer from `@efkit/http-uws`                                                                                                                                                     | Fastify adapter from `@nestjs/platform-fastify`                                                                                                                                       | Effect `BunHttpServer` layer over `Bun.serve`          | Hono `app.fetch` served by `Bun.serve`                                                                                                                                          |
| Route matching            | `POST /invoke`; `HttpRouter.RouterConfig` with case-sensitive matching and significant trailing slash                                                                                                     | `POST /invoke`; Fastify defaults (case-sensitive, significant trailing slash)                                                                                                         | `POST /invoke`; same `HttpRouter.RouterConfig` as Node | `POST /invoke`; Hono strict routing (case-sensitive, significant trailing slash)                                                                                                |
| Query parsing             | Router parses `?trial=benchmark` into `HttpServerRequest.ParsedSearchParams`; checked in the audit                                                                                                        | `request.query` read once in the Fastify `onRequest` hook; checked in the audit                                                                                                       | Same router behavior as Efkit/uWS                      | `c.req.query()` read once in the scope middleware; checked in the audit                                                                                                         |
| Request body and response | Bare sends no body and installs no payload parser. Middleware parses JSON with `Payload({ body: Schema.Unknown })` up to 1 MiB, returns 400 for invalid JSON and 413 over the limit, and answers 200 JSON | Bare removes all Fastify content-type parsers. Middleware uses Fastify's JSON parser with `bodyLimit: 1 MiB`, the same 400/413 statuses, and answers 200 JSON                         | Same as Efkit/uWS on Bun's HTTP server                 | Bare sends no body. Middleware uses Hono `bodyLimit({ maxSize: 1 MiB })` and `c.req.json()`, returns 400 for invalid JSON and 413 over the limit, and answers 200 with `c.json` |
| Request scope and context | Native Effect lifecycle context and Effect scope; each request has an ID, timestamp, isolated store and disposable resources finalized before the reply                                                   | `nestjs-cls` `ClsModule` plus `NestScope`: per-request CLS scope, isolated store, ID, timestamp and `DisposableStack`, closed by the interceptor and response `finish`/`close` events | Native Effect lifecycle context and Effect scope       | Hono `contextStorage()` AsyncLocalStorage middleware plus a per-request context variable, ID, timestamp, isolated store and `DisposableStack`, disposed after `next()`          |
| Workload middleware       | 48 independent hooks across `guard`/`validate`/`result` (16 each) using `@Middleware` and `@OnStage` on `HttpRequestLifecycle`                                                                            | 16 guards (`UseGuards`), 16 pipes (`UsePipes`) and 16 result interceptors (`UseInterceptors`) in the same order                                                                       | Same 48 hooks as Efkit/uWS                             | 48 route middleware handlers registered on `/invoke`: 16 guard and 16 validate handlers before the route handler, 16 result handlers after it in declaration order              |
| Event-count batches       | Bare profile with 1/32/512 routes: literal `/eN` routes for `map`, parameterized `/eN/:id` routes for `pattern`                                                                                           | Same routes as decorated controller methods                                                                                                                                           | Same routes and mixes as Efkit/uWS                     | Same routes and mixes registered with `app.post`                                                                                                                                |
| Audit                     | Input equality, hook count and order, query, status/body, two overlapping requests with distinct IDs/stores, context propagation across an await, and resource cleanup before completion                  | Same audit                                                                                                                                                                            | Same audit                                             | Same audit                                                                                                                                                                      |
| Excluded                  | No application logging, schema validation, auth, compression, CORS, or business logic                                                                                                                     | Same                                                                                                                                                                                  | Same                                                   | Same                                                                                                                                                                            |

The benchmark does not claim identical error body shapes, JSON parser hardening edge cases, interruption, or shutdown semantics. Each stack keeps its native parser and server behavior.

## Workload and method

- **Bare:** no workload middleware and no request body. The request scope/context above stays enabled.
- **Middleware:** 48 independent no-op hooks across `guard`/`validate`/`result` (16 each) and a JSON body of `{ "value": "benchmark-input" }`.
- **Event-count batches:** Bare profile with 1, 32 and 512 routes, each in a literal (`map`) and parameterized (`pattern`) mix. The client targets the middle route (`/eN` or `/eN/42`) with the same query string.
- **Audits:** Every cell runs one audited operation before warm-up. Audits verify input, exact hook order and count, query parsing, HTTP 200 JSON reply, uppercase and trailing-slash 404s, and (in Middleware) invalid JSON 400 and oversized body 413. A second pair of overlapping requests verifies distinct IDs and stores, context propagation across an asynchronous boundary, and cleanup before completion. Audits are disabled during timing.
- **Load:** 8 closed-loop lanes, one in-flight operation per lane, HTTP/1.1 keep-alive on loopback. Clients and servers run in separate processes: Node's `node:http` client for set 1 and Bun's `fetch` for set 2.
- **Sampling:** 3 rounds in rotating order, one cell at a time, 500 ms warm-up and 1000 ms measured per sample. Server CPU per operation is the worker process's busy CPU (user + system) over the measured window divided by completed operations.
- **Environment:** 2026-12-26, darwin 27.2.0 (arm64, Apple M5, 10 logical CPUs), Node.js 24.17.0, Bun 1.5.0. Versions are pinned in the lockfile.

Reproduce from the workspace root:

```sh
pnpm benchmark:verify
pnpm benchmark
```

## Baseline results (before optimization)

Higher is better for throughput. Percentages compare the candidate with the faster candidate in the same row. These are synthetic loopback results from one machine, not application capacity estimates.

### Test set 1: Node.js — Efkit/uWS vs. NestJS/Fastify

| Profile    |        Efkit/uWS ops/s |     Nest/Fastify ops/s | Efkit vs. Nest | Efkit CPU µs/op | Nest CPU µs/op |
| ---------- | ---------------------: | ---------------------: | -------------: | --------------: | -------------: |
| Bare       | 68,577 (66,022–68,901) | 64,961 (58,337–67,777) |          +5.6% |           27.31 |          30.14 |
| Middleware | 43,804 (42,999–44,289) | 50,954 (50,815–51,431) |         -14.0% |           44.00 |          38.89 |

The Bare medians favor Efkit slightly, but the Nest range overlaps it because one round dropped to 58,337 ops/s; treat the Bare difference as unresolved until more rounds. The Middleware ranges do not overlap, and Nest/Fastify leads by 14.0% throughput while using 13.1% less server CPU per operation.

| Profile    | Stack        | p50 ms | p99 ms | Completed operations per round |
| ---------- | ------------ | -----: | -----: | -----------------------------: |
| Bare       | Efkit/uWS    |  0.108 |  0.290 |       66,027 / 68,905 / 68,581 |
| Bare       | Nest/Fastify |  0.085 |  0.336 |       68,053 / 58,411 / 64,965 |
| Middleware | Efkit/uWS    |  0.140 |  0.462 |       43,006 / 43,811 / 44,296 |
| Middleware | Nest/Fastify |  0.110 |  0.835 |       51,439 / 50,823 / 50,961 |

Event-count batches (Bare, ops/s):

| Count/Mix   | Efkit/uWS | Nest/Fastify | Efkit vs. Nest |
| ----------- | --------: | -----------: | -------------: |
| 1/map       |    67,637 |       66,114 |          +2.3% |
| 1/pattern   |    68,465 |       67,142 |          +2.0% |
| 32/map      |    69,169 |       66,362 |          +4.2% |
| 32/pattern  |    69,234 |       66,979 |          +3.4% |
| 512/map     |    67,822 |       66,727 |          +1.6% |
| 512/pattern |    68,376 |       63,813 |          +7.2% |

### Test set 2: Bun — Efkit vs. Hono

| Profile    |           Efkit/Bun ops/s |            Hono/Bun ops/s | Efkit vs. Hono | Efkit CPU µs/op | Hono CPU µs/op |
| ---------- | ------------------------: | ------------------------: | -------------: | --------------: | -------------: |
| Bare       | 102,085 (100,921–102,798) | 132,516 (131,017–132,739) |         -23.0% |           16.15 |          10.83 |
| Middleware |    48,857 (46,929–50,167) |    70,987 (70,334–71,567) |         -31.2% |           37.45 |          23.47 |

The Bun ranges do not overlap in either profile. Efkit uses 49.1% more server CPU per operation in Bare and 59.6% more in Middleware.

| Profile    | Stack     | p50 ms | p99 ms | Completed operations per round |
| ---------- | --------- | -----: | -----: | -----------------------------: |
| Bare       | Efkit/Bun |  0.072 |  0.229 |    100,927 / 102,090 / 102,804 |
| Bare       | Hono/Bun  |  0.055 |  0.188 |    132,746 / 131,022 / 132,525 |
| Middleware | Efkit/Bun |  0.123 |  0.684 |       48,864 / 46,953 / 50,175 |
| Middleware | Hono/Bun  |  0.102 |  0.355 |       70,994 / 70,340 / 71,591 |

Event-count batches (Bare, ops/s):

| Count/Mix   | Efkit/Bun | Hono/Bun | Efkit vs. Hono |
| ----------- | --------: | -------: | -------------: |
| 1/map       |    96,065 |  130,830 |         -26.6% |
| 1/pattern   |    94,600 |  131,238 |         -27.9% |
| 32/map      |    95,790 |  132,920 |         -27.9% |
| 32/pattern  |    95,152 |  130,960 |         -27.3% |
| 512/map     |    91,741 |  132,059 |         -30.5% |
| 512/pattern |    90,292 |  116,475 |         -22.5% |

## Current results (after optimization)

The same 32 cells, workload and audit were rerun after the optimization pass in [analysis.md](./analysis.md#optimization-record). Three-round medians:

| Runtime | Profile    | Efkit ops/s | Compared stack ops/s | Efkit vs. compared | Efkit CPU µs/op | Compared CPU µs/op | Efkit throughput vs. baseline | Efkit CPU vs. baseline |
| ------- | ---------- | ----------: | -------------------: | -----------------: | --------------: | -----------------: | ----------------------------: | ---------------------: |
| Node.js | Bare       |      68,793 |               65,860 |              +4.5% |           26.67 |              29.91 |                         +0.3% |                  -2.3% |
| Node.js | Middleware |      59,438 |               51,260 |             +16.0% |           34.18 |              39.03 |                        +35.7% |                 -22.3% |
| Bun     | Bare       |     121,981 |              134,509 |              -9.3% |           13.27 |              10.71 |                        +19.5% |                 -17.8% |
| Bun     | Middleware |      76,233 |               69,740 |              +9.3% |           23.09 |              23.57 |                        +56.0% |                 -38.3% |

These are the latest three-round medians after the request-path pass on 2026-12-27. Node.js leads both profiles (Bare +4.5%, Middleware +16.0%). On Bun, Efkit now leads Middleware by 9.3% in throughput with slightly lower server CPU per operation (23.09 vs 23.57 µs), while Bare still trails by 9.3% in throughput (13.27 vs 10.71 µs CPU per operation) after improving 19.5% in throughput and 17.8% in CPU over the baseline. Node.js Bare has one low outlier round (46,759 ops/s), so its throughput ranges overlap and the Bare difference is unresolved; the Middleware ranges do not overlap. Event-count batches remain flat for Efkit on both runtimes (Node.js 68.1k–69.5k ops/s; Bun 118.9k–122.8k ops/s); Bun's 512/pattern cell is within 2.4% of Hono.

### Cold startup (latest run)

Cold startup is measured from spawning a worker process to receiving its listening-port message, including runtime startup, module loading, app construction and server bind. Three-round medians from [REPORT.md](../../apps/benchmark/REPORT.md):

| Runtime | Profile    | Efkit startup ms | Compared startup ms |
| ------- | ---------- | ---------------: | ------------------: |
| Node.js | Bare       |            167.7 |               258.1 |
| Node.js | Middleware |            179.1 |               252.4 |
| Bun     | Bare       |             91.9 |                24.5 |
| Bun     | Middleware |             95.7 |                24.0 |

The startup optimization pass is recorded in [analysis.md](./analysis.md#startup-optimization).
