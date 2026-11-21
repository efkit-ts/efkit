# Event lifecycles

Every processing layer uses the same [EventBus](../packages/events/src/services/event-bus.ts)
and scoped [lifecycle executor](../packages/core/src/runtime/compile-lifecycle.ts).
A module declares `before` and `after`; `handle` can dispatch a child event.
There is no second HTTP/message execution engine.

The application model treats every execution as an event, regardless of transport.
Receive, validation, handling and output are stages of that execution; this does
not require a separate event dispatch or scope for every hook or native operation.
The descriptions below document the current runtime, not the planned refactoring.

| Layer           | Before                         | Handle                       | After                |
| --------------- | ------------------------------ | ---------------------------- | -------------------- |
| HTTP Route      | `request`, `guard`, `validate` | Application route handler    | `result`, `response` |
| gRPC Call       | `guard`, `validate`            | Application RPC handler      | `result`             |
| CLI Invocation  | `command`                      | Effect CLI selects a command | `out`                |
| CLI Command     | `validate`                     | Application command handler  | `result`             |
| Broker delivery | `parse`                        | Message dispatch             | —                    |
| WebSocket frame | `parse`                        | Message dispatch             | `return`             |
| Message         | `validate`                     | Application message handler  | `result`             |
| Error event     | —                              | Module-owned error handler   | —                    |

Stage names are module policy, not magic names in core. Parsing, encoding and output
transformation are ordinary stage hooks. Native writes and broker acknowledgement
remain protected transport operations, after successful processing-scope cleanup.

## Context inheritance

A child event inherits its parent's context through its prototype, not by copying the
whole context or consulting a global registry. Fields produced on the outer
context are readable in the child context. HTTP does not create a child event
for its matched route.

In the current runtime, each child owns its own `input`, `result`, `metadata` and
`store`. `context.parent`
points to the parent; `causationId` defaults to its invocation ID, and correlation
continues across the chain. Closing a child scope releases child resources before
the parent continues. Concurrent requests never share contexts or mutable stores.

## HTTP: one lifecycle after routing

[HttpModule](../packages/http/src/http.module.ts) prepares one dispatch plan per
route at startup. [UseHttp](../packages/http/src/decorators/use-http.ts) registers
both the route handlers and the request/response policy.

The [uWS adapter](../packages/http-uws/src/server/layer.ts) currently installs
`app.any("/*")`; Effect's `HttpRouter` performs method/path selection. Preparing
one lifecycle per route does not register that route with native uWS methods.

```mermaid
flowchart TD
    recv["uWS callback → request snapshot"]
    router["HttpRouter selects a route"]
    subgraph requestEvent["One HTTP event · context + scope"]
        request["request · request-wide policy and optional parsing"]
        guard["guard · owning route/module authorization"]
        validate["validate · typed payload decoding"]
        handler["handle · application route handler"]
        result["result · transform logical output"]
        response["response · status, headers and final response validation"]
        request --> guard --> validate --> handler --> result --> response
    end
    cleanup["Close request processing scope"]
    write["Protected HTTP response write<br/>No second response after headers are sent"]
    finish["Native request cleanup"]
    error["Owning module's error event<br/>Unexpected uncaught error → empty 500"]
    recv --> router --> request
    response --> cleanup --> write --> finish
    requestEvent -.->|escaped error or cleanup failure| error
    error -->|can still send a response| write
```

The `request` stage runs root/global policy after route selection, including
before reporting a miss. A feature's local guard only runs for its own routes.
Request-wide parsing can also run in `request`; there is no separate HTTP
`parse` stage. Resources acquired in the route remain open through `response`.
An upstream proxy is needed to reject traffic before it reaches the listener.

Typed body decoding remains in [HttpPayloadMiddleware](../packages/http/src/middleware/payload.ts).
Only declared payload locations are read. The result stage can turn a logical value
into an HTTP response. The final wire-type guard and "already started" checks remain
non-bypassable even if hooks are reordered.

Manual/static routes run request/response policy without route-specific stages.
A deliberately returned 404 is a controlled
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
    next["Process next frame"]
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
    recv["Adapter receives raw record<br/>Wait for readiness"]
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
    done["Delivery complete"]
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

## Required refactoring, not current behavior

The [transport optimization plan](../packages/benchmark/TRANSPORT-OPTIMIZATION-PLAN.md)
requires all three changes below, implemented and verified one at a time.
Benchmarks measure the results; all three remain mandatory regardless of gains:

1. Select-once dispatch, dynamic event patterns and the common payload
   contract. The selector returns the prepared pipeline directly; bootstrap
   already resolves, orders and binds `@OnStage` hooks into one flattened step
   loop, so stages are not routing keys and need no separate runtime lookup.
   Opt-in event patterns (`messaging:topic:orders.*.created`) give declared
   parameter/wildcard routing one dimension — like router paths, but for
   events — without hand-written predicates; literals stay exact and
   predicates stay ordered. Shared `payload` carries only successfully
   schema-parsed output when a schema is configured, or the decoded
   application value otherwise; transport property names are unchanged.
2. Native uWS method/path registration that selects prepared Effect lifecycles
   without a second router lookup, while preserving routing and transport safety.
3. One scoped event per incoming WS frame or messaging delivery:
   `transport decode -> identify/select -> receive -> validate -> handle -> result
   -> transport encode (WS reply) -> cleanup -> protected commit/write`.
   Decode/encode are not registered receive/result hooks. Configured result hooks
   are retained even without a reply; writes still follow successful cleanup.

The earlier structured-identity/context-restructure draft was split: dynamic
event patterns survive as declared parameter/wildcard routing over one
dimension, while the context renames (`input` removal, `message`→`payload`
migration, `wsclient`, `route`) were dropped — handler pipelines already
flatten at bootstrap, so those renames add a public migration without a
dispatch win. The known remaining waste — the selected action being
re-resolved to its route on every owned-child dispatch — is what item 1 removes.

WS must decode before extracting the application event name and selecting a
handler. KafkaJS handles broker protocol decoding, but the current Kafka adapter
still supplies raw message-value bytes; application codecs remain necessary unless
an adapter explicitly delivers already-decoded application data. These boundary
steps stay in the admitted Effect operation for cancellation, error reporting and
drain, without becoming separately dispatched child events.

Flattening would remove the current transport-parent/message-child topology and
change observable context, metadata and resource lifetime. It is not implemented
or a compatibility-preserving replacement. Connection resources retain their own
lifetime, and a genuine enclosing application event remains a parent. Commit is
still a protected transport operation, not a reorderable stage hook; there is no
new automatic WS acknowledgement.
