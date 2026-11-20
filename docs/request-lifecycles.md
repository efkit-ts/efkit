# Nested event lifecycles

Every processing layer uses the same [EventBus](../packages/events/src/services/event-bus.ts)
and scoped [lifecycle executor](../packages/core/src/runtime/compile-lifecycle.ts).
A module declares `before` and `after`; `handle` can dispatch a child event.
There is no second HTTP/message execution engine.

| Layer           | Before              | Handle                        | After      |
| --------------- | ------------------- | ----------------------------- | ---------- |
| HTTP Request    | `request`, `parse`  | Route through the HTTP router | `response` |
| HTTP Route      | `guard`, `validate` | Application route handler     | `result`   |
| gRPC Call       | `guard`, `validate` | Application RPC handler       | `result`   |
| CLI Invocation  | `command`           | Effect CLI selects a command  | `out`      |
| CLI Command     | `validate`          | Application command handler   | `result`   |
| Broker delivery | `parse`             | Message dispatch              | —          |
| WebSocket frame | `parse`             | Message dispatch              | `return`   |
| Message         | `validate`          | Application message handler   | `result`   |
| Error event     | —                   | Module-owned error handler    | —          |

Stage names are module policy, not magic names in core. Parsing, encoding and output
transformation are ordinary stage hooks. Native writes and broker acknowledgement
remain protected transport operations, after successful processing-scope cleanup.

## Context inheritance

A child event inherits its parent's context through its prototype, not by copying the
whole context or consulting a global registry. Context types express the same relation,
for example `HttpEventContext extends RequestContext`. Fields produced on the outer
context are readable in the route/message context.

Each child owns its own `input`, `result`, `metadata` and `store`. `context.parent`
points to the parent; `causationId` defaults to its invocation ID, and correlation
continues across the chain. Closing a child scope releases child resources before
the parent continues. Concurrent requests never share contexts or mutable stores.

The shared timing records are deliberately inherited too: they describe the whole
operation without reconstructing relationships from separate log lines.

## HTTP: Request → Route

[HttpModule](../packages/http/src/http.module.ts) prepares the outer request event and
router once at startup. [UseHttp](../packages/http/src/decorators/use-http.ts)
registers route handlers and their lifecycle.

```mermaid
flowchart TD
    recv["uWS callback → request snapshot<br/>Start request timing"]
    subgraph requestEvent["Request event · context + scope"]
        request["request · request-wide authentication"]
        parse["parse · request preparation"]
        router["handle · HttpRouter selects a route"]
        subgraph routeEvent["Route event · inherits RequestContext"]
            guard["guard · owning route/module authorization"]
            validate["validate · payload read, parse and typed transformation"]
            handler["handle · application route handler"]
            result["result · transform logical output"]
            routeCleanup["Close route scope"]
            guard --> validate --> handler --> result --> routeCleanup
        end
        response["response · status, headers and final response validation"]
        request --> parse --> router --> guard
        routeCleanup --> response
    end
    cleanup["Close request processing scope"]
    write["Protected HTTP response write<br/>No second response after headers are sent"]
    finish["Native request cleanup; finish timing"]
    error["Owning module's error event<br/>Unexpected uncaught error → empty 500"]
    recv --> request
    response --> cleanup --> write --> finish
    requestEvent -.->|escaped error or cleanup failure| error
    error -->|can still send a response| write
```

Pre-routing authentication can only use request-wide/root/global policy. A feature's
local guard runs after routing identifies its owner; it must not affect sibling
features. Native request snapshotting necessarily happens before either stage.
An upstream proxy is needed to reject traffic before it reaches the listener.

Typed body decoding remains in [HttpPayloadMiddleware](../packages/http/src/middleware/payload.ts).
Only declared payload locations are read. The result stage can turn a logical value
into an HTTP response. The final wire-type guard and "already started" checks remain
non-bypassable even if hooks are reordered.

Manual/static routes need not dispatch an application Route event, but still pass
through the request/transport boundary. A deliberately returned 404 is a controlled
response, not an error event. A real missing route is eligible for `OnHttpError(404)`.

## gRPC: one lifecycle per call

[`UseGrpc`](../packages/grpc/README.md) registers unary handlers through `EventModule`.
`grpc-js` selects the method before Effex runs `GrpcLifecycle`.
`guard` hooks can use `context.request.metadata` before `@Payload` decodes the
protobuf message in `validate`. `result` hooks can transform the handler's reply
before the call scope closes.

Module-local hooks apply only to methods owned by that module. Use global
middleware for app-wide guards and result hooks, including for methods in
imported modules. Unknown RPC paths never enter the lifecycle.

Reply encoding and the native gRPC write run after the call scope closes.
Client cancellation interrupts scoped execution rather than reporting an
application error.

## CLI: one lifecycle per command

[`UseCli`](../packages/cli/README.md) registers commands through `EventModule`.
`CliInvocationLifecycle` runs `command` before handing `argv` to Effect CLI.
Root-local and global hooks can run even for `--help` or invalid arguments.
Effect CLI selects the command and parses flags; the child `CommandLifecycle`
decodes the typed payload in `validate`, runs the handler, then `result`.
After the child scope closes, the invocation's `out` hooks decide how to
present the final command result. Returning a value does not print it
automatically. Successful help has no command result; prompts and progress
still belong in the handler.

Once processing scopes close, invocation failures (including parser and `out`
failures) go to the root error handler, and failures inside the child event go
to the command's owner.
The original failure still propagates. Successful help and ordinary cancellation
are not error events.

## WebSocket: frame → Message

The adapter still owns upgrade, frame buffering, reader/writer acquisition and
connection cleanup. These socket primitives are not business handlers. Each frame
is a bounded operation with its own nested processing events.

```mermaid
flowchart TD
    recv["uWS frame → WebSocketConnection.message<br/>reader.pull yields a batch"]
    subgraph frameEvent["Frame processing event"]
        parse["parse · codec.decode(rawMessage)"]
        filter["handle · endpoint's On filters select decoded input"]
        subgraph messageEvent["Message event · inherits frame context"]
            validate["validate · optional envelope schema and typed transformation"]
            handler["handle · application message handler"]
            result["result · transform logical reply"]
            childClose["Close message scope"]
            validate --> handler --> result --> childClose
        end
        encode["return · codec.encode if result is defined"]
        parse --> filter --> validate
        childClose --> encode
    end
    scope["Close frame processing scope"]
    send["Protected writer.write<br/>Validate frame kind; respect backpressure"]
    next["Finish frame timing; process next frame"]
    error["Module-owned error event<br/>Propagate failure; attempt 1011 close"]
    recv --> parse
    encode --> scope
    scope -->|reply defined| send --> next
    scope -->|no reply| next
    frameEvent -.->|escaped failure| error
    send -.->|write failure| error
```

Wire decoding precedes matching; typed schema transformation happens afterward in
`validate`. Matchers therefore see the original decoded value, not a normalized
`eventName`. `rawMessage` remains unchanged. Encoding follows result middleware.
There is no automatic frame retry. A reporting handler's return value is not a reply.
Normal closes and pure cancellation are not error events.

## Messaging: delivery → Message → protected commit

[MessagingModule](../packages/messaging/src/messaging.module.ts) prepares each consumer;
[dispatchMessage](../packages/messaging/src/events/dispatch-message.ts) composes the
outer delivery with inner message dispatch.

```mermaid
flowchart TD
    recv["Adapter receives raw record<br/>Wait for readiness; start delivery timing"]
    subgraph delivery["Delivery event"]
        parse["parse · codec.decode once"]
        filter["handle · consumer's On filters"]
        subgraph message["Message event"]
            validate["validate · optional typed envelope conversion"]
            handler["handle · application message handler"]
            result["result · controlled output processing"]
            close["Close message scope and run finalizers"]
            validate --> handler --> result --> close
        end
        parse --> filter --> validate
    end
    cleanup["Close delivery processing scope"]
    commit["Protected Kafka commitOffsets<br/>Same topic/partition; offset + 1"]
    done["Finish delivery timing"]
    error["Module-owned error event once<br/>Delivery remains failed; no commit"]
    recv --> parse
    close -->|success| cleanup --> commit --> done
    message -.->|escaped failure| error
    parse -.->|decode failure; not retried| error
    cleanup -.->|release failure| error
    commit -.->|commit failure; never rerun business work| error
```

There are no automatic dispatch retries. An escaped failure reaches the owning module's
error handler after processing cleanup, without re-running business work.
Use an explicit named `@Retry` policy on safe operations when repetition is intended.
Broker redelivery is a separate transport concern. Each dispatch gets a fresh scope/store
and inherits the delivery context. There is
no delivery `return` stage because consumption has no implicit reply or output
encoding. Explicit publication is separate; no dead-letter publication is added.

Acknowledgement is **not** a reorderable lifecycle hook. The
[Kafka adapter](../packages/messaging-kafka/src/services/kafka-messaging-adapter.ts)
commits only after all processing and processing finalizers succeed. Error handlers
cannot turn a failed delivery into an acknowledgement. Once an acknowledgement is
sent, transport teardown cannot roll it back.

## Lifecycle-scoped middleware

The only registration form is `OnStage(Lifecycle, stage, options?)`. The stage argument
is a literal union from that lifecycle's `before` and `after` arrays:

```ts
import { Middleware, OnStage } from "@effex/events";
import { RequestLifecycle, RouteLifecycle } from "@effex/http";
import type { RequestContext, RouteContext } from "@effex/http";

@Middleware()
class Authorization {
  @OnStage(RequestLifecycle, "response")
  response(context: RequestContext) {}

  @OnStage(RouteLifecycle, "guard", { priority: 100 })
  authorize(context: RouteContext) {}
}
```

Default priority is `0`. Larger priorities execute first; `prepend: true` inserts
at the beginning among equal-priority registrations. Very low finite priorities can
place final checks last. Stage order still comes exclusively from `before`/`after`.
Middleware class/method declaration and attachment-scope order remain the default
when no ordering options are supplied.

Lifecycle identity is explicit: a Request `parse` hook cannot match a Message `parse`
stage, even if both strings are identical. A middleware class may declare hooks for
several lifecycles; only hooks matching the current lifecycle run. Import and reuse
the **same lifecycle constant** in both decorators and module registration. For custom
lifecycles, use `as const satisfies EventLifecycle` instead of widening it to
`EventLifecycle`, so the stage parameter stays strictly typed. This matching and hook
ordering happen at bootstrap, not by scanning metadata during each event.

## Reading the timing structure

Enable the existing flag **before bootstrap**:

```sh
EFFEX_TRACE_TIMING=1 node dist/main.js
```

Set the application's minimum log level to `Debug` to emit timing diagnostics.
With the flag disabled, no timing records, timing IDs, child arrays or monotonic
timer reads are created. Normal tracing and ordinary non-timing logs are unaffected.

Every automatically invoked stage and hook is measured, including inherited
middleware, inner handlers, codec stages, cleanup and error handling. A decorator
is unnecessary for these calls, so handlers cannot accidentally omit instrumentation.

```ts
// Inside a lifecycle hook:
const records = context.timings; // undefined when timing is disabled
const root = records?.[0];
const children = root?.children;

// Fast lookup: records are indexed by their numeric id.
const parent = record.parentId === undefined ? undefined : records?.[record.parentId];

// Serialize the hierarchy once, not the flat index plus every nested subtree.
const report = JSON.stringify(root);
```

`EventTiming.read` from `@effex/core/runtime` exposes the same record array to code
running inside the operation. Keep the array reference if it is needed after dispatch:
it fills in place, and after completion every finished record has a duration/outcome.
An after hook cannot see the final duration of itself or its still-running parent.

| Record field     | Meaning                                                    |
| ---------------- | ---------------------------------------------------------- |
| `id`, `parentId` | O(1) lookup within this operation's array                  |
| `kind`           | `event`, `stage`, `hook`, `phase` or `step`                |
| `name`           | Event, lifecycle stage, registered method or adapter step  |
| `durationMs`     | Inclusive elapsed milliseconds; absent while running       |
| `outcome`        | `completed`, `failed`, `interrupted`; absent while running |
| `children`       | References to the same records, already arranged as a tree |

Appending a record, looking up an ID and reading `context.timings` are O(1).
Timing collection performs no sorting or tree reconstruction on the hot path and keeps no global history.
Separate requests/deliveries use separate arrays. Each WS frame has a bounded array
instead of accumulating all frames in a long-lived connection's record list.
Timing data contains names/durations, not payloads, results or original errors.

### Logs and percentages

Existing `Lifecycle ...` logs include stage names and durations; `Lifecycle hook ...`
adds method name and hook index. `Event step ...` covers transport steps, and
`Event total ...` covers the operation. Structured log IDs correlate parent/child
operations; the in-context records describe nested handler work directly.

Use `100 × record.durationMs / operation.durationMs` for an inclusive share.
Do not sum a parent handler with its contained child events/stages: that double-counts
time. Average per-operation shares across the **same route/workload**. Timing includes
waiting and measurement overhead, not exclusive CPU.

## Measured default-middleware breakdown

Measured on **2026-11-19**, Node **24.17.0**, with `EFFEX_TRACE_TIMING=1` and
`Debug` logging. These are measurements of the **current compiled working tree**
(based on `b105509`, with the uncommitted nested-lifecycle changes), not the old
flat-lifecycle benchmark.

Only built-in middleware was enabled:

- HTTP: `HttpPayloadMiddleware` for a declared JSON body, and `HttpResponseMiddleware`.
- WebSocket: `WsEnvelope` with the built-in JSON codec.
- Messaging: `MessagingEnvelope` with the built-in JSON message codec.
- Generic/error events: no middleware. Minimal application/error handlers capture
  their timing array; no custom audit, auth, timing or delay middleware is attached.

WS and messaging features use separate modules, so their schema hooks do not run
as no-ops on each other's events. Diagnostic records go to an in-memory logger,
not the console or a file during measurement. Timing/bookkeeping and nested log
emission affect the totals; a stage/hook excludes its own deferred log emission,
and the final total record is emitted after its timer stops.

### Workloads and sample counts

Three fresh processes ran the eight profiles in rotated order. Each process excluded
250 warmups and measured 500 operations per profile, except malformed WS input
(50 warmups and 100 measured operations per process, each on a new connection).
**10,800 measured operations** and **5,400 excluded warmups** completed with assertions
on the returned result/status, expected error count, completed timing records,
parent/child links and stable trace shape.

| Profile                                        | Measured operations | Mean operation (µs) | Range of the three run means (µs) |
| ---------------------------------------------- | ------------------: | ------------------: | --------------------------------: |
| HTTP POST success                              |               1,500 |              141.89 |                     138.86-143.72 |
| HTTP POST handler failure → empty 500          |               1,500 |              162.00 |                     148.17-175.22 |
| WS JSON message/reply                          |               1,500 |               65.46 |                       62.69-69.93 |
| WS malformed JSON → error event and 1011 close |                 300 |               78.27 |                       69.35-94.81 |
| Messaging success, in-memory consumer          |               1,500 |               71.67 |                       69.70-73.23 |
| Messaging handler failure, in-memory consumer  |               1,500 |               95.55 |                      90.76-101.70 |
| Generic event success                          |               1,500 |               22.77 |                       21.01-26.02 |
| Generic event handler failure                  |               1,500 |               51.09 |                       48.68-54.96 |

HTTP echoes a JSON numeric field with `count + 1`; failures use a negative count.
WS schema-converts a JSON string count and replies with `count + 1`; its error
profile deliberately fails **before matching**, with malformed JSON. Messaging
schema-converts the same small JSON shape, consumes it without a reply, and throws
on a negative count. The generic event increments a number or fails.
Error handlers report without recovering the operation or publishing anything.

HTTP and WS use real loopback uWS sockets and one outstanding operation at a time.
The HTTP timer covers native request snapshot through cleanup; WS timing covers
one frame after it is pulled, not the handshake, idle wait or receive queue.
Generic and messaging totals cover their server-side Effect execution.
**No live Kafka test broker was configured:** messaging uses an in-memory adapter,
so broker networking and durable offset-commit duration are **not measured**.

### How to read the percentages

Each cell is **`mean(100 × block duration / that operation's total duration)`**,
computed from records for that profile. It is not a ratio of two means.
`LC` identifies an event/lifecycle's inclusive dispatch interval, including its
scope cleanup and framework dispatch/tracing work; it is not just the sum of its stages.
`Handler` includes application methods, parent-event delegates and built-in middleware hooks.

**Rows are nested and overlap; do not add them to get 100%.** For example,
`Request.handle` contains the Route lifecycle, and a validate stage contains its
payload middleware. A stage/handler row omits enclosing framework overhead.
`—` means the block did not execute on that path, not zero duration.
Empty stages still have measured diagnostic/execution overhead.
Each `--` prefix marks one visible nesting level (`----` is two levels).
Transport helper steps are omitted from this hierarchy.

### HTTP Request → Route

Percentages use the whole HTTP request as denominator. The error column is the
handler-failure/500 profile; `result` and `response` are skipped on that path.

| Inclusive block                                      | Success % | Error % |
| ---------------------------------------------------- | --------: | ------: |
| Whole operation                                      |    100.00 |  100.00 |
| -- LC: Request                                       |     78.83 |   61.19 |
| ---- Request / request stage                         |      0.51 |    0.46 |
| ---- Request / parse stage                           |      0.42 |    0.38 |
| ---- Request / handle stage                          |     35.73 |   29.35 |
| ------ Handler: Request.handle                       |     34.72 |   28.40 |
| -------- LC: Route POST /measure                     |     29.91 |   24.13 |
| ---------- Route POST /measure / guard stage         |      0.48 |    0.42 |
| ---------- Route POST /measure / validate stage      |      9.88 |    7.33 |
| ------------ Handler: HttpPayloadMiddleware.validate |      9.23 |    6.81 |
| ---------- Route POST /measure / handle stage        |      2.39 |    2.00 |
| ------------ Handler: HttpEcho.handle                |      1.24 |    0.99 |
| ---------- Route POST /measure / result stage        |      0.41 |       — |
| ---- Request / response stage                        |      1.19 |       — |
| ------ Handler: HttpResponseMiddleware.validate      |      0.55 |       — |
| -- LC: Error dispatch                                |         — |   16.34 |
| ---- LC: ErrorHandler                                |         — |   11.66 |
| ------ ErrorHandler / handle stage                   |         — |    1.46 |
| -------- Handler: ErrorHandler.handle                |         — |    0.76 |

### WebSocket Frame → Message

Percentages use the complete frame-processing operation, including reply encoding
and native write on success. Malformed JSON never reaches the Message lifecycle.

| Inclusive block                           | Success % | Error % |
| ----------------------------------------- | --------: | ------: |
| Whole operation                           |    100.00 |  100.00 |
| -- LC: Frame                              |     90.22 |   47.67 |
| ---- Frame / parse stage                  |      3.37 |   14.01 |
| ------ Handler: codec.decode              |      1.73 |   11.45 |
| ---- Frame / handle stage                 |     51.75 |       — |
| ------ Handler: WsFrame.handle            |     49.62 |       — |
| -------- LC: Message                      |     42.24 |       — |
| ---------- Message / validate stage       |      7.02 |       — |
| ------------ Handler: WsEnvelope.validate |      4.58 |       — |
| ---------- Message / handle stage         |      4.47 |       — |
| ------------ Handler: WsEcho.handle       |      1.28 |       — |
| ---------- Message / result stage         |      1.84 |       — |
| ---- Frame / return stage                 |      3.07 |       — |
| ------ Handler: codec.encode              |      1.55 |       — |
| -- LC: Error dispatch                     |         — |   37.18 |
| ---- LC: WsErrorHandler                   |         — |   25.74 |
| ------ WsErrorHandler / handle stage      |         — |    3.98 |
| -------- Handler: WsErrorHandler.handle   |         — |    1.29 |

### Messaging Delivery → Message

Percentages use in-memory delivery processing as denominator, **excluding a broker
and commit**. The error profile reaches the handler and fails without retry or acknowledgement.

| Inclusive block                                  | Success % | Error % |
| ------------------------------------------------ | --------: | ------: |
| Whole operation                                  |    100.00 |  100.00 |
| -- LC: Delivery                                  |     93.40 |   66.72 |
| ---- Delivery / parse stage                      |      3.43 |    2.52 |
| ------ Handler: codec.decode                     |      2.10 |    1.52 |
| ---- Delivery / handle stage                     |     45.07 |   33.05 |
| ------ Handler: Messaging.handle                 |     43.13 |   31.52 |
| -------- LC: Message                             |     36.58 |   26.41 |
| ---------- Message / validate stage              |      4.94 |    3.44 |
| ------------ Handler: MessagingEnvelope.validate |      3.50 |    2.45 |
| ---------- Message / handle stage                |      3.05 |    3.06 |
| ------------ Handler: Message.handle             |      1.09 |    1.47 |
| ---------- Message / result stage                |      0.80 |       — |
| -- LC: Error dispatch                            |         — |   24.32 |
| ---- LC: MessageErrorHandler                     |         — |   17.17 |
| ------ MessageErrorHandler / handle stage        |         — |    1.85 |
| -------- Handler: MessageErrorHandler.handle     |         — |    0.66 |

### Generic and error events

The generic event uses EventModule's default handler-only lifecycle. Percentages
use its complete dispatch as denominator, including error dispatch on failure.

| Inclusive block                       | Success % | Error % |
| ------------------------------------- | --------: | ------: |
| Whole operation                       |    100.00 |  100.00 |
| -- LC: Query                          |     79.07 |   38.10 |
| ---- Query / handle stage             |      9.85 |    5.87 |
| ------ Handler: QueryHandler.handle   |      4.46 |    2.82 |
| -- LC: Error dispatch                 |         — |   45.56 |
| ---- LC: ErrorHandler                 |         — |   32.49 |
| ------ ErrorHandler / handle stage    |         — |    3.43 |
| -------- Handler: ErrorHandler.handle |         — |    1.20 |

These are synthetic, instrumentation-enabled elapsed timings, not production
latency, exclusive CPU cost, or an uninstrumented performance comparison.
The ranges above describe run-to-run variation, not confidence intervals.
The old flat-lifecycle greeting figures are not used in these tables.
