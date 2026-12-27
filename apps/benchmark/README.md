# HTTP framework dispatch benchmark

Compare two HTTP test sets:

1. **Node.js:** Efkit with uWebSockets.js versus NestJS with Fastify.
2. **Bun:** Efkit with Effect's Bun HTTP server versus Hono on Bun.

Both sets run the same HTTP workload, the same Bare and Middleware profiles and
the same event-count batches. The suite measures HTTP dispatch only; DI lookups
and container resolution are outside the workload.

From the workspace root:

```sh
pnpm install --frozen-lockfile
pnpm benchmark:verify
pnpm benchmark
```

`pnpm benchmark:verify` exercises all 32 cells (16 per test set) without taking
timings. `pnpm benchmark` runs three rounds of every cell, writes
[REPORT.md](./REPORT.md) only after all cells pass, and formats it. Both commands
build the workspace packages so the Efkit cases use current code. Run timings on
an otherwise idle machine.

The baseline and candidate feature matrix are in
[docs/performance/baseline.md](../../docs/performance/baseline.md), with the gap
analysis in [docs/performance/analysis.md](../../docs/performance/analysis.md).
The schema compiler self-benchmark is separate from the HTTP comparison:
`pnpm benchmark:schema` compares interpreter, JIT, AOT and mixed decoding on
Node.js and Bun and reports warmed decode cost; see
[docs/performance/schema.md](../../docs/performance/schema.md).
Each worker also reports cold startup, measured from process spawn to the
listening-port message; the report lists startup separately from throughput and
server CPU.
[REPORT-before-after.md](./REPORT-before-after.md) and
[REPORT-module-settings.md](./REPORT-module-settings.md) are historical reports
from the earlier transport suite.

Fixtures register actual framework endpoints, not local functions pretending to
be handlers. [workload.ts](./suite/workload.ts) defines the common payload and
hook workload. [efkit.ts](./suite/efkit.ts), [nest.ts](./suite/nest.ts) and
[hono.ts](./suite/hono.ts) build the candidates; the Efkit fixture selects the
uWS layer on Node.js and the Effect Bun HTTP layer on Bun. The audit fails on
missing or out-of-order hooks, unequal input, an incorrect query, or an
unexpected reply. Timed runs still check replies. Nest tests use real guards,
pipes and result interceptors; Hono uses its `contextStorage()` middleware and
route middleware handlers.

## Feature parity

| Behavior                  | Efkit (Node uWS / Bun)                                                                                              | NestJS with Fastify                                                                                                | Hono on Bun                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| HTTP server               | `@efkit/http-uws` on Node.js; Effect `BunHttpServer` over `Bun.serve` on Bun                                        | Fastify via `@nestjs/platform-fastify`                                                                             | Hono `app.fetch` served by `Bun.serve`                                                                              |
| Route matching and query  | `POST /invoke`; case-sensitive, trailing slash significant; router parses `trial=benchmark`                         | `POST /invoke`; Fastify defaults; `request.query` read in `onRequest`                                              | `POST /invoke`; Hono strict case-sensitive routing; `c.req.query()` read once                                       |
| Request body and response | Bare sends no body and installs no parser; Middleware parses JSON up to 1 MiB with 400/413 statuses; 200 JSON reply | Bare removes content-type parsers; Middleware uses Fastify's JSON parser with 1 MiB limit; same statuses and reply | Bare sends no body; Middleware uses `bodyLimit` (1 MiB) and `c.req.json()`; same statuses and reply                 |
| Request scope and context | Native Effect lifecycle context and scope with ID, timestamp, isolated store and disposable resources               | `nestjs-cls` `ClsModule` plus per-request scope and `DisposableStack`, closed by interceptor and response events   | `contextStorage()` AsyncLocalStorage plus per-request context, store and `DisposableStack`, disposed after `next()` |
| Workload middleware       | 48 independent hooks: 16 guard, 16 validate, 16 result via `@OnStage`                                               | 16 guards, 16 pipes, 16 result interceptors                                                                        | 48 route middleware handlers: 16 guard, 16 validate, 16 result in order                                             |
| Event-count batches       | Bare profile: 1/32/512 literal (`map`) or parameterized (`pattern`) routes                                          | Same routes as decorated controller methods                                                                        | Same routes registered with `app.post`                                                                              |

Two overlapping operations in each cell verify distinct IDs and stores,
context propagation across an asynchronous boundary, and resource finalization
before a reply. Verification also checks uppercase and trailing-slash path
misses (404) and, in Middleware, invalid JSON (400) and oversized bodies (413).

The benchmark does not claim identical failure, interruption, or shutdown
semantics. Engine internals, error body shapes, JSON parser hardening edge
cases, and safety checks retain native behavior. Schema validation, compression,
auth, CORS, and other optional features are not included. **Bare** means no
added workload hooks or HTTP body parsing; the request-scope parity above stays
enabled.
