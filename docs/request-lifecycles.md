# Event lifecycles

Every processing layer uses the same [EventBus](../packages/events/src/services/event-bus.ts)
and scoped [lifecycle executor](../packages/core/src/runtime/compile-lifecycle.ts).
A module declares `before` and `after`; `handle` can dispatch a child event.

The application model treats every execution as an event, regardless of transport.
Receive, validation, handling and output are stages of that execution. WebSocket
frames and broker records each run **one** admitted event (flat topology); only
the CLI still nests a command event inside its invocation. The descriptions
below document the current runtime.

| Layer           | Before                         | Handle                       | After                |
| --------------- | ------------------------------ | ---------------------------- | -------------------- |
| HTTP Route      | `request`, `guard`, `validate` | Application route handler    | `result`, `response` |
| gRPC Call       | `guard`, `validate`            | Application RPC handler      | `result`             |
| CLI Invocation  | `command`                      | Effect CLI selects a command | `out`                |
| CLI Command     | `validate`                     | Application command handler  | `result`             |
| WebSocket frame | `validate`                     | Application message handler  | `result`             |
| Broker record   | `validate`                     | Application message handler  | `result`             |
| Task run        | `validate`                     | Application task handler     | `result`             |
| Error handler   | —                              | Module-owned error handler   | —                    |

Stage names are module policy, not magic names in core. Wire decoding and reply
encoding are **transport boundaries**, not registered stage hooks: they run
inside the admitted Effect operation before selection and after the result
stage, so cancellation, drain and error reporting observe them without turning
codecs into events. Native writes and broker acknowledgement remain protected
transport operations, after successful processing-scope cleanup.

## Context and identity

`@On(name)` is the only public declaration: a plain string, either an exact
identity (`chat:room.join`) or a pattern when the event part carries `{name}`
or `*` (`orders.{region}.created`). Transport decorators declare through it —
HTTP `GET:/users/:user_id`, CLI `cmd:greet`, gRPC `greeter.v1:Greeter.SayHello`.
Pattern matches expose their captures once as a frozen `context.params`
(`{ roomId: "5" }`); hooks never re-parse the event name. A `payload` property
carries application data with one semantic: the schema-parsed output when a
payload schema is configured, else the decoded application value on transports
that decode one (WebSocket, messaging, CLI). HTTP and task contexts start
without a payload until `@Payload` validates.

A child event inherits its parent's context through its prototype, not by
copying the whole context or consulting a global registry. Fields produced on
the outer context are readable in the child context. In the current runtime the
CLI command event is the one nested topology: it inherits the invocation
context, `context.parent` points to it, `causationId` defaults to its
invocation ID and correlation continues across the chain. HTTP routes and
WS/messaging events are **top-level operations** — `context.parent` is
undefined and correlation/causation start fresh, because the adapter plumbing
that admits them is not an application event. Closing a child scope releases
child resources before the parent continues. Concurrent operations never share
contexts or mutable stores.

## HTTP: one lifecycle

[HttpModule](../packages/http/src/http.module.ts) prepares one dispatch plan per
route at startup. [UseHttp](../packages/http/src/decorators/use-http.ts)
registers route handlers under the single
[HttpRequestLifecycle](../packages/http/src/events/request-lifecycle.ts):
`request → guard → validate → handle → result → response`. Request-wide
policies attach through the app-wide `events.middleware` list and run on every
route; feature-local hooks attach to the feature's own module and run only on
its routes. The built-in payload decoding and response validation attach per
handler.

`HttpModule` serves one Effect HTTP application through Effect's `HttpRouter`.
Any `HttpServer` implementation can host it, including `NodeHttpServer` and
the [uWS adapter](../packages/http-uws/src/server/layer.ts).

```mermaid
flowchart TD
    recv["HttpServer request → HttpRouter match"]
    subgraph routeEvent["One HTTP event · context + scope"]
        request["request · global policy and optional parsing"]
        guard["guard · owning route/module authorization"]
        validate["validate · typed payload decoding"]
        handler["handle · application route handler"]
        result["result · transform logical output"]
        response["response · status, headers and final response validation"]
        request --> guard --> validate --> handler --> result --> response
    end
    cleanup["Close request processing scope"]
    write["Protected HTTP response write<br/>No second response after headers are sent"]
    finish["Server request cleanup"]
    error["Owning module's error handler<br/>Unexpected uncaught error → empty 500"]
    recv --> request
    response --> cleanup --> write --> finish
    routeEvent -.->|escaped error or cleanup failure| error
    error -->|can still send a response| write
```

A feature's local `request`-stage hook runs on its own routes only; one from
the app-wide `events.middleware` list runs on every route. Request-wide parsing runs in `request`.
Resources acquired in the route remain open
through `response`. An upstream proxy is needed to reject traffic before it
reaches the listener.

Typed body decoding remains in [HttpPayloadMiddleware](../packages/http/src/middleware/payload.ts),
composed by [`@Payload`](../packages/schema/src/events/http/payload.ts) from
`@efkit/schema/http`. Only declared payload locations are read. The result
stage can turn a logical value into an HTTP response, and
[`@Response(status, Model)`](../packages/schema/src/events/http/response.ts)
lets handlers return plain data that the serialization middleware validates
and writes. The final wire-type guard and "already started" checks remain
non-bypassable even if hooks are reordered.

Manual/static routes and capability endpoints keep the request envelope event
(the class-keyed `HttpRequestHandler`) and run under the composed router; a
deliberately returned 404 is a controlled response, not an error event.

## gRPC: one lifecycle per call

[`UseGrpc`](../packages/rpc-grpc/README.md) registers unary handlers through `EventModule`.
`grpc-js` selects the method before Efkit runs `RpcLifecycle`.
`guard` hooks can use `context.request.metadata` before `@Payload` decodes the
protobuf message in `validate`. `result` hooks can transform the handler's reply
before the call scope closes.

Module-local hooks apply only to methods owned by that module. Use the
`events.middleware` list for app-wide guards and result hooks, including for
methods in imported modules. Unknown RPC paths never enter the lifecycle.

Reply encoding and the native gRPC write run after the call scope closes.
Client cancellation interrupts scoped execution rather than reporting an
application error.

## CLI: one lifecycle per command

[`UseCli`](../packages/cli/README.md) registers commands through `EventModule`.
`CliInvocationLifecycle` runs `command` before handing `argv` to Effect CLI.
Root-local and app-wide hooks can run even for `--help` or invalid arguments.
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

## WebSocket: one event per frame

The adapter owns upgrade, frame buffering, reader/writer acquisition and
connection cleanup; those socket primitives are not business handlers. Each
frame is one admitted operation: the codec decodes the raw frame as a transport
boundary, the decoded envelope's event name selects the handler
([dispatchMessageContextEffect](../packages/messaging-ws/src/events/prepare-frame-dispatch.ts)
on the bus), and the selected lifecycle runs `validate → handle → result` in a
fresh scope. Reply encoding follows the result stage; the writer only writes
after the dispatch completes.

```mermaid
flowchart TD
    recv["uWS frame → WebSocketConnection.message<br/>reader.pull yields a batch"]
    decode["codec.decode(rawMessage)<br/>transport boundary, before selection"]
    select["eventRoutingKey on the decoded envelope<br/>pattern declarations capture params"]
    subgraph messageEvent["One WS event · context + scope · top-level"]
        validate["validate · optional envelope schema and typed transformation"]
        handler["handle · application message handler"]
        result["result · transform logical reply"]
        close["Close processing scope"]
        validate --> handler --> result --> close
    end
    encode["codec.encode if result is defined"]
    send["Protected writer.write<br/>Validate frame kind; respect backpressure"]
    next["Process next frame"]
    error["Module-owned error handler<br/>Propagate failure; attempt 1011 close"]
    recv --> decode --> select --> validate
    close --> encode
    encode -->|reply defined| send --> next
    close -->|no reply| next
    messageEvent -.->|escaped failure| error
    decode -.->|decode failure; not retried| error
    send -.->|write failure| error
```

Wire decoding precedes matching; typed schema transformation happens afterward
in `validate`, and `context.payload` carries the decoded (or schema-parsed)
message while `rawMessage` keeps the wire value. A reporting handler's return
value is not a reply; an undefined result means no reply. There is no automatic
frame retry. Normal closes and pure cancellation are not error events.

## Messaging: one event per record, protected commit

[MessagingModule](../packages/messaging/src/messaging.module.ts) prepares each
consumer; [dispatchMessage](../packages/messaging/src/events/dispatch-message.ts)
admits one operation per record: decode as a transport boundary, derive the
routing key from the decoded envelope, run the selected lifecycle's
`validate → handle → result` stages in a fresh scope, then commit.

```mermaid
flowchart TD
    recv["Adapter receives raw record<br/>Wait for readiness"]
    decode["codec.decode once<br/>transport boundary"]
    select["eventRoutingKey on the decoded envelope"]
    subgraph message["One message event · context + scope · top-level"]
        validate["validate · optional typed envelope conversion"]
        handler["handle · application message handler"]
        result["result · controlled output processing"]
        close["Close scope and run finalizers"]
        validate --> handler --> result --> close
    end
    commit["Protected Kafka commitOffsets<br/>Same topic/partition; offset + 1"]
    done["Record complete"]
    error["Module-owned error handler once<br/>Record stays failed; no commit"]
    recv --> decode --> select --> validate
    close -->|success| commit --> done
    message -.->|escaped failure| error
    decode -.->|decode failure; not retried| error
    close -.->|release failure| error
    commit -.->|commit failure; never rerun business work| error
```

There are no automatic dispatch retries. An escaped failure reaches the owning
module's error handler after processing cleanup, without re-running business
work. Use an explicit named `@Retry` policy on safe operations when repetition
is intended. Broker redelivery is a separate transport concern. Each record
gets a fresh scope/store and a fresh correlation chain. Consumption has no
implicit reply or output encoding; explicit publication is separate and no
dead-letter publication is added.

Acknowledgement is **not** a reorderable lifecycle hook. The
[Kafka adapter](../packages/messaging-kafka/src/services/kafka-adapter.ts)
commits only after all processing and processing finalizers succeed. Error
handlers cannot turn a failed delivery into an acknowledgement. Once an
acknowledgement is sent, transport teardown cannot roll it back.

## Tasks: one event per run

[TaskModule](../packages/tasks/src/task.module.ts) starts one worker per
`UseTasks` registration; [dispatchTask](../packages/tasks/src/events/dispatch-task.ts)
runs each task or schedule run through `TaskLifecycle`
(`validate → handle → result`) in a fresh scope, selecting only that
registration's handlers. `@Payload` decodes the JSON input in `validate`; a
schedule run has no input. A persistent adapter acknowledges its backend job
only after the handler, the after stages and the scope finalizers succeeded.
A failure reaches the registration's error handlers (`source: "tasks"`) and
fails the job; whether the backend retries it is adapter configuration.

## Error handlers

[OnError](../packages/events/src/decorators/on-error.ts) takes one error
class: `@OnError(OrderFailed)` matches a reported failure that is an
`instanceof OrderFailed`, or a tagged failure whose `_tag` equals the class
name (Effect's identity for `Data.TaggedError` and plain tagged failures).
Error handlers register only in a module's `errorHandlers`. Within the owning
module the **first listed** matching handler runs, so list specific handlers
first; a failure the owning module does not match goes to the root module's
list, which is the place for app-wide reporting. A handler without `@OnError` matches every failure: put it last as the
catch-all, including for non-`Error` values. A class that declares `@OnError`
is rejected in `handlers`.

HTTP adds [`OnHttpError(status?)`](../packages/http/src/decorators/on-http-error.ts):
it matches protocol failures carrying that status (server, upstream client,
and serve errors as 503); the bare form matches any HTTP protocol failure.
Report a failure with `bus.reportError(cause, options)`; a failing error
handler terminates that branch and the original failure still propagates.

An expired execution budget takes the same path. A dispatch `timeout`, an
`@On(event, { timeout })` budget or the application-wide `events.timeout`
ceiling that runs out interrupts the handler, waits for the dispatch's scoped
cleanup, and then fails with
[`EventTimeoutError`](../packages/events/src/errors/event-timeout-error.ts),
which `@OnError(EventTimeoutError)` matches like any other error class.

## Lifecycle-scoped middleware

The only registration form is `OnStage(Lifecycle, stage, options?)`. The stage
argument is a literal union from that lifecycle's `before` and `after` arrays:

```ts
import type { RequestContext } from "@efkit/http";
import { Middleware, OnStage } from "@efkit/events";
import { HttpRequestLifecycle } from "@efkit/http";

@Middleware()
class Authorization {
  @OnStage(HttpRequestLifecycle, "request", { priority: 100 })
  authorize(context: RequestContext) {}

  @OnStage(HttpRequestLifecycle, "response")
  response(context: RequestContext) {}
}
```

Default priority is `0`. Larger priorities execute first; `prepend: true`
inserts at the beginning among equal-priority registrations. `EventPriority.FIRST` and
`EventPriority.LAST` (from `@efkit/events`) are the extremes for first and final checks. Stage order still comes exclusively
from `before`/`after`. Middleware class/method declaration and
attachment-scope order remain the default when no ordering options are
supplied. Declare request-wide policy that must span modules in the
application's `events.middleware` list; `@UseMiddleware` and a module's
`middleware` option are local to their handler or module.

Lifecycle identity is explicit: a CLI `validate` hook cannot match a Message
`validate` stage, even though both strings are identical. A middleware class
may declare hooks for several lifecycles; only hooks matching the current
lifecycle run. Import and reuse the **same lifecycle constant** in both
decorators and module registration. For custom lifecycles, use
`as const satisfies EventLifecycle` instead of widening it to
`EventLifecycle`, so the stage parameter stays strictly typed. This matching
and hook ordering happen at bootstrap, not by scanning metadata during each
event.
