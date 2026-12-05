# Framework dispatch benchmark

Compare Efkit/uWebSockets.js, NestJS/Fastify and NestJS/Express on HTTP,
WebSocket, unary gRPC and inbound messages from an in-memory adapter.

From the workspace root:

```sh
pnpm install --frozen-lockfile
pnpm benchmark:verify
pnpm benchmark
```

The verification command exercises all 36 cells without taking timings. The full
run takes a few minutes and writes [REPORT.md](./REPORT.md) only after all cells
pass. Both commands build the workspace packages so the Efkit cases use current
code. Run timings on an otherwise idle machine.

[REPORT-before-after.md](./REPORT-before-after.md) compares one release
against the one before it, against NestJS in the same runs.
[REPORT-module-settings.md](./REPORT-module-settings.md) records the module
settings plan against its baseline: component gates, the opt-in cost of
`events.timeout` and transport throughput.
Measurement history lives in [REPORT.md](./REPORT.md): the uWS routing
experiment, the DI-only resolution batches and the per-cell server-CPU
columns, with decisions recorded in the repository history. Select-once
dispatch, dynamic event patterns, the common payload contract
and the flat WS/messaging topology are all shipped and measured here.

Fixtures register actual framework endpoints, not local functions pretending to
be handlers. [workload.ts](./suite/workload.ts) defines the common payload, hook
and DI workload. The audit fails on missing or out-of-order hooks, unequal
input, incorrect token identities, or unexpected replies. Timed runs still check
the replies. Nest tests use real guards, pipes and result interceptors. Efkit
uses route/gRPC/message lifecycle stages with corresponding hooks.

## Feature parity

| Behavior                                                   | Efkit                                                                                                         | NestJS with Fastify or Express                                                                                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Generated ID, timestamp, isolated store and resource scope | Native lifecycle context and Effect scope                                                                     | `nestjs-cls` `ClsModule` plus a per-operation disposable stack                                                                                   |
| Application scopes                                         | One for HTTP and unary gRPC; one flat operation per WS frame / messaging record (no enclosing delivery scope) | One HTTP CLS scope (closed by the handler interceptor) or one unary gRPC interceptor scope; nested transport and handler scopes for WS/messaging |
| HTTP matching and query parsing                            | Case-sensitive, trailing slash significant; router parses the query                                           | Fastify defaults; Express is configured before the router is created and its lazy query is read once per request                                 |
| HTTP body and response                                     | No body in Bare; otherwise JSON up to 1 MiB; HTTP 200 JSON reply                                              | Same workload, native JSON parser in loaded cases; Express ETag and powered-by header disabled                                                   |
| WebSocket, gRPC and messaging                              | JSON text WS, protobuf unary and JSON mock delivery                                                           | Same wire formats and mock delivery semantics; both Nest stacks share the transport adapters outside HTTP                                        |

Two overlapping operations in each cell verify distinct IDs and stores,
context propagation across an asynchronous boundary, and handler finalization
before a reply or mock delivery completion. The handler remains synchronous in
timed runs. Verification also checks HTTP path misses and JSON 400/413 statuses.

The benchmark does not claim identical failure, interruption, or shutdown
semantics. Nest guards run before its handler interceptor; HTTP uses the native
response finish or close events as a cleanup fallback. Engine
internals, error body shapes, JSON parser hardening edge cases, and safety checks
retain native behavior. Schema validation, compression, auth, CORS, and other
optional features are not included. **Bare** means no added workload hooks,
DI lookups, or HTTP body parsing; the parity scopes remain enabled.
