# Lifecycles

> For contributors changing a transport, a lifecycle or middleware. Kind: reference.

Every transport and outbound extension runs its work as one event on one engine. This document gives the common model, then the stages of each transport. The engine is described in [architecture.md](./architecture.md). Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Event

Every transport below brings the **event** of [GLOSSARY.md](../GLOSSARY.md) to one engine: an HTTP request, a gRPC call, a CLI command, a WebSocket frame, a broker record or a task run. Each one is dispatched by `EventBus` (packages/core/event-bus/src/services/event-bus.ts) and runs through a `LifecycleRunner` in a fresh scope and store. `@efkit/events` adds `EventModule` and re-exports the engine; `@efkit/ui` exposes `createEventBus` for UI buses.

- **Declaration.** `@On(name, options?)` takes a non-empty string, optionally in `${namespace}:${event}` form. The namespace is a plain identifier such as `chat` or `orders.v1`. An event part with `{name}` or `*` is a pattern, unless it contains `/`, which makes it an exact, path-shaped key whose parameters belong to the router. `@On` records one declaration: a unique symbol key, a matcher and an order, and with `timeout` a budget in milliseconds.
- **Selection.** A string matches a literal or pattern declaration, a symbol matches by identity, and an object matches the route keyed by its constructor. Group selection tries priorities highest first. Within a priority, an exact name beats a pattern; two handlers with the same exact name and priority fail with `Multiple handlers match the event`. No match fails with `No handler registered for <event>`.
- **Patterns.** A pattern match adds a frozen `params` object to the context, one entry per `{name}` segment. Within a priority, patterns compile into one trie per namespace that tries a static segment before the parameter child before the wildcard child, so the first terminal reached is the most specific match. Two declarations with the same shape in one trie fail with `Ambiguous event patterns`.
- **Envelope handlers.** A handler without `@On` is keyed by its class and is never selected by a group. HTTP and CLI use such handlers for their request and invocation envelopes.
- **Context.** `EventContext` (packages/core/event-bus/src/types/events.ts) extends the lifecycle context with `input`, `event`, `module` and the optional `params`, `payload` and `actor`. `payload` is written by validation middleware, and `actor`, an `EventActor` of `id` and optional `displayname`, by the stage that authenticates. A child context inherits both from its parent. `actor` is not a CloudEvents attribute: a publisher that needs it on the wire copies it into the outbound envelope. `input` stays unchanged.
- **Event.** Each dispatch gets a [CloudEvents](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md) 1.0 event, `context.event` (`DispatchEvent`, packages/core/event-bus/src/events/dispatch-event.ts), built from the trigger's data whatever brought it in. `id` is a new UUID, `time` is the Effect clock's time as RFC 3339, `source` is the name of the module the event belongs to (`events` when none; a received event keeps its own), `subject` is the exact routed identity and `data` is the context's current `input`. `type` is `<prefix>.<namespace>.<event>`: the prefix is `com.` plus `app.name` (`com.efkit` when unset); a routed identity `<namespace>:<event>` supplies the namespace and the event, and an identity of another form, such as the HTTP route `GET:/users/{id}`, takes the dispatch `source` option (the transport: `http`, `tasks`, ...) as its namespace and becomes a sanitized event (`com.acme.http.get_users_id`). `type` and `time` are derived when read. `correlationid` comes from the dispatch options, the received event or the parent context, and is the event's own `id` for the first event of a chain, so every event nested in it shares one `correlationid`; `causationid` is the parent's `id` unless the options name one. `context.module` comes from the options only; for ordinary dispatch it is `EventModule`.
- **Received events.** A transport that carries envelopes (messaging and WebSocket) decodes the envelope once and dispatches it as `options.event`: the context's `event` keeps its `id`, `type`, `time`, `subject` and extension attributes, `type` selects the handler as `<namespace>:<event>` (the prefix never reaches a handler) and `data` is the context's `input`.
- **Nesting.** A dispatch made inside a lifecycle inherits the parent context through its prototype and gets its own `event`, `module`, `params` and `parent` property. `event.causationid` defaults to the parent's `event.id`, and the parent's correlation continues. The child runs in a fresh scope and store, which close before the parent continues, and shares the parent's operation. Concurrent dispatches share neither contexts nor stores.

## Lifecycle and stages

An `EventLifecycle` names its `before` and `after` stages. Stage names must be nonempty and unique. The runner executes the `before` stages, `handle`, then the `after` stages. `handle` stores the handler's result in `context.result`. A failure stops the sequence and skips the later stages. After hooks are not finalizers: resources acquired in the lifecycle scope stay alive through them and release when the scope closes.

A module registers handlers with a lifecycle. A registration that declares a `lifecycle` without `handlers` declares the fallback for handlers whose registration names none; two different fallbacks fail with `Conflicting EventModule lifecycle declarations`. One handler registered with two lifecycles fails with `Conflicting event lifecycles for <handler>`.

| Lifecycle             | Constant                 | Before                         | After                  |
| --------------------- | ------------------------ | ------------------------------ | ---------------------- |
| Local dispatcher      | `DispatcherLifecycle`    | `validate`                     | —                      |
| HTTP                  | `HttpRequestLifecycle`   | `request`, `guard`, `validate` | `result`, `response`   |
| RPC                   | `RpcLifecycle`           | `guard`, `validate`            | `result`               |
| CLI invocation        | `CliInvocationLifecycle` | `command`                      | `out`                  |
| CLI command           | `CommandLifecycle`       | `validate`                     | `result`               |
| WebSocket, messaging  | `MessageLifecycle`       | `validate`                     | `result`               |
| Task                  | `TaskLifecycle`          | `validate`                     | `result`               |
| Extension client call | `ClientLifecycle`        | `auth`, `envelope`             | `result`               |
| Upload request        | `UploadLifecycle`        | `file-name`                    | `uploaded`, `response` |
| Notified change       | `ChangeLifecycle`        | `match`                        | `notified`             |

gRPC, tRPC, JSON-RPC and GraphQL handlers all use `RpcLifecycle`. `ClientLifecycle` (packages/extensions/client/src/events/client-lifecycle.ts) is the outbound lifecycle of a client call that `UseClient` runs through its `middleware`.
`UseDispatcher` registers schema validation at `validate`; a custom dispatcher lifecycle must include that before stage.

A stage that Debug logging or a tracer observes opens the span `efkit.lifecycle.stage` and logs its start and its outcome at Debug level. A lifecycle opens the span `efkit.lifecycle` and a dispatch the span `efkit.event.dispatch`. Spans record neither results nor original errors; a failed span reports `Efkit operation failed`.

Wire decoding and reply encoding are transport boundaries, not stages. They run before selection and after the lifecycle, so codecs add no events and stay outside stage order.
Messaging transports use the framework-free `MessagingCodec` and
`JsonMessageCodec` from `@efkit/utils`; `@efkit/client` re-exports them for
outbound-client compatibility.

## Middleware scopes and order

Middleware is a class marked with `@Middleware()`. Its `@OnStage(Lifecycle, stage, options?)` methods select stages. `OnStage` requires a public instance method, rejects a stage the lifecycle does not name with `Unknown middleware stage`, and rejects a second registration of the same method for one lifecycle and stage. Methods of a marked base class count.

[Module authoring](./module-authoring.md#middleware) shows a middleware class.

`AnyLifecycle` from `@efkit/events` is a planning-only lifecycle with one `before` and one `after` stage. A hook declared with `@OnStage(AnyLifecycle, "before")` runs in every `before` stage of whatever lifecycle the handler runs in, and `"after"` in every `after` stage, after the same middleware's hooks for the dispatching lifecycle at equal priority. A hook that returns an Effect reads the running stage from `CurrentLifecycle` of `@efkit/core`. `@Metric` from `@efkit/metric` uses it to measure any handler.

**Scopes.** Middleware attaches at three levels:

- Handler: `@UseMiddleware(Middleware, parameters, options?)` attaches to one handler class. A class without a `handle` method is rejected.
- Module: the `middleware` option of an `EventModule` registration applies to the handlers that registration lists, not to imported modules. An entry is a class or `{ middleware, parameters, id, replace, scope }`.
- Application: the `events.middleware` setting applies to every handler. `EventModule` owns these instances, so a dependency they read must be visible to `EventModule`. An entry is a class or `{ middleware, parameters, id }`.

**Order.** Within each `before` stage, middleware runs app-wide, module, then handler. Within each `after` stage, it runs handler, module, then app-wide. Within one scope, handler attachments follow decorator order, methods follow declaration order, and the entries of `middleware` and `events.middleware` keep array order. `priority` sorts a stage's hooks, largest first; `prepend: true` puts a registration first among equal priorities. `EventPriority.FIRST` and `EventPriority.LAST` are the extremes. Options never change the stage order.

**Parameters.** An attachment passes its `parameters` object to each stage method as the second argument. One middleware instance serves attachments with different parameters.

**Replacement.** An attachment with `id` can be replaced by a declaration with the same `id` and `replace: true`. The replacement keeps the target's scope and position; its own `@OnStage` priorities apply. A module or handler replacement can target an app-wide slot or a slot in its own scope, never a more specific one; the reverse direction fails with `Middleware replacement "<id>" from <scope> scope cannot replace <scope> middleware on <handler>`. A duplicate id, two replacements of one slot, a replacement without a target and a replacement without hooks for the handler's lifecycle each fail during init.

**Construction.** Middleware and routes are validated and built in `EventModule.onStartupInit`, not per event. Stage selections of the app-wide list and of each module are computed once per lifecycle and reused by every handler. Hook wrappers are bound once per middleware instance, method and parameters, and replacing a method after init does not rewire the application. A stage method that is not callable fails with `TypeError`. A middleware class cannot be declared both in `events.middleware` and on a module, nor in two scopes of one handler.

**Built-in attachments.** These decorators and shorthands attach middleware under a fixed id:

| Package           | Constant                    | Id                    | Attached by                                       |
| ----------------- | --------------------------- | --------------------- | ------------------------------------------------- |
| `@efkit/http`     | `HttpMiddlewareId.payload`  | `efkit.http.payload`  | `@Payload` from `@efkit/schema/http`              |
| `@efkit/http`     | `HttpMiddlewareId.response` | `efkit.http.response` | `UseHttp`, unless `responseValidation` is `false` |
| `@efkit/cli`      | `CliMiddlewareId.payload`   | `efkit.cli.payload`   | `@Payload` from `@efkit/schema/cli`               |
| `@efkit/rpc-grpc` | `GrpcMiddlewareId.payload`  | `efkit.grpc.payload`  | `@Payload` from `@efkit/schema/grpc`              |

## Error handlers

An error handler is a handler registered in a module's `errorHandlers`. It runs as its own lifecycle, named `error:<Handler>` with one `handle` stage, in its own module's context, after the failed context has unwound. Its context is an `EventErrorContext`: `input` is the failure, `cause` is the complete Effect cause and `step` names the failed operation. It reports the failure; the HTTP boundary can also use its returned response before writing starts.

- **Matchers.** `@OnError(Class)` matches a failure that is an `instanceof` the class or a tagged failure whose `_tag` equals the class name. `@OnHttpError(status?)` matches an HTTP server or client protocol failure with that status, with serve errors as 503; without a status it matches any HTTP protocol failure. A handler without a matcher matches every failure, including a thrown string.
- **Order.** Within a list, the first handler whose matcher accepts the failure runs. The failing module's list is tried first, then the root module's. A class that declares `@OnError` is rejected in `handlers`.
- **Reporting.** A failure of a dispatched event is reported after its scope closed. Pure interruption reports nothing, and reporting does not recurse into error handlers. A failing error handler keeps both causes. The original failure still propagates; HTTP alone can answer a reported failure with a returned `HttpServerResponse`.
- **Sources and steps.** `source` tells protocols apart; `step` names the boundary in flight.

| Transport | `source`    | `step`                                                                                                                                                            |
| --------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP      | `http`      | `route` before dispatch, `dispatch` for a matched route or request envelope, `response` for response handling, and uWebSockets.js `write` or `cleanup`            |
| gRPC      | `grpc`      | `grpc.request` for the call, `grpc.encode` for reply encoding                                                                                                     |
| JSON-RPC  | `jsonrpc`   | `rpc.request` for the call                                                                                                                                        |
| CLI       | `cli`       | `cli.invocation` outside a command, `cli.command` inside one                                                                                                      |
| WebSocket | `ws`        | `ws.decode`, `ws.dispatch`, `ws.encode` for a frame; `ws.prepare`, `ws.upgrade`, `ws.reader`, `ws.writer`, `ws.read`, `ws.write`, `ws.cleanup` for the connection |
| Messaging | `messaging` | `message.ready`, `message.decode`, `message.dispatch`, `message.commit`                                                                                           |
| Tasks     | `tasks`     | `task.handle`, `task.schedule` for a run; `task.worker`, `task.worker.error` for the adapter                                                                      |
| Changes   | `change`    | `change.handle` for a notified handler                                                                                                                            |

## Execution budgets

A dispatch runs without a budget unless one is set. A budget is any `Duration.Input`. An infinite one installs no timer; any other value that is not a non-negative duration throws `<label> must be a non-negative duration`.

- **Dispatch.** The `timeout` option of `dispatch` or `dispatchEffect` bounds that dispatch. An invalid value fails the dispatch before its handler runs.
- **Handler.** `@On(event, { timeout })` gives one handler a budget for its middleware stages and its work, on every dispatch of that handler. It is validated at decoration.
- **Application.** `events.timeout` sets one ceiling for every route on the application's bus. It is read in `EventModule.onStartupInit`, so an invalid value fails startup.

When a budget runs out, Efkit interrupts the work, waits for the scoped cleanup of the dispatch, and then fails with `EventTimeoutError` (packages/core/event-bus/src/errors/event-timeout-error.ts), whose `event` and `timeout` fields name the route and the remaining milliseconds. The error reaches the module's error handlers through the ordinary path. Error handlers are not bounded.

A nested dispatch never extends a budget. Each route takes the earliest deadline of the inherited one and its own budgets (`applyDeadline`, packages/core/event-bus/src/events/apply-deadline.ts), and a child may pass only a shorter `timeout`. The caller receives the `EventTimeoutError` of the dispatch that expired.

## Lifecycle identity

`@OnStage` stores the lifecycle object itself. In init, the stage methods of a middleware are indexed by that object, and the middleware of a registration counts only for stages of the same object. A `validate` hook declared for `MessageLifecycle` therefore never runs for the `validate` stage of `CommandLifecycle`, although the names are equal. A middleware class may declare hooks for several lifecycles; only the hooks of the dispatching lifecycle run.

The exported lifecycle constant is therefore the identity to pass to both `@OnStage` and the registration. `OnStage` is generic over its lifecycle argument, so declare a custom lifecycle with `as const satisfies EventLifecycle` to keep `stage` a union of literals. Matching and ordering are computed in `EventModule.onStartupInit`, not while an event runs.

## HTTP: one lifecycle

`UseHttp` (packages/http/http/src/decorators/use-http.ts) registers route handlers under `HttpRequestLifecycle` (packages/http/http/src/events/request-lifecycle.ts). One request runs one lifecycle on the handler of the matched route.

```mermaid
flowchart TD
    recv["HttpRouter matches a route"]
    subgraph routeEvent["One HTTP event · context + scope"]
        request["request"]
        guard["guard"]
        validate["validate"]
        handler["handle · application route handler"]
        result["result"]
        response["response"]
        request --> guard --> validate --> handler --> result --> response
    end
    cleanup["Close request processing scope"]
    write["HttpServer writes the response"]
    error["Error handler of the route's module<br/>Unanswered unexpected error → empty 500"]
    recv --> request
    response --> cleanup --> write
    routeEvent -.->|escaped error| error
    error -->|returned HttpServerResponse| write
    error -->|no response returned| write
```

### Stages

| Stage      | Runs                                                                                                                                                                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `request`  | Hooks before route policy. `HttpCsrfMiddleware.issue` (packages/http/http/src/middleware/csrf.ts) issues a CSRF cookie on safe methods.                                                                                                       |
| `guard`    | Authorization hooks. `HttpCsrfMiddleware.verify` and `HttpJwtBearerMiddleware` (packages/http/http/src/middleware/jwt-bearer.ts).                                                                                                             |
| `validate` | `HttpPayloadMiddleware` (packages/http/http/src/middleware/payload.ts) decodes the declared `path`, `query`, `header` and `body` into `context.payload`.                                                                                      |
| `handle`   | The application route handler.                                                                                                                                                                                                                |
| `result`   | Hooks that turn the handler's value into a response: `HttpResponseSerializationMiddleware` (packages/schemas/schema/src/events/http/response-serialization-middleware.ts) and `HttpSseMiddleware` (packages/http/http/src/middleware/sse.ts). |
| `response` | `HttpResponseMiddleware` (packages/http/http/src/middleware/response.ts) runs with `EventPriority.LAST` and requires an `HttpServerResponse` in `context.result`.                                                                             |

`@Payload` from `@efkit/schema/http` attaches `HttpPayloadMiddleware`. `@Response(Model, { status, contentType })` attaches `HttpResponseSerializationMiddleware`, which validates plain data against `Model` and writes it as JSON with that status, or writes a string, bytes or a byte stream as it is when the content type is not JSON; an `HttpServerResponse` passes through untouched.

REST decorators reuse the payload middleware and add
`RestResponseMiddleware` (packages/extensions/rest/src/middleware/serialization.ts). At
`result`, it encodes the handler's result with its codec, which is separate
from the OpenAPI wire declaration, and leaves the encoded value in the current
lifecycle store. At `response`, the REST envelope runs with
`EventPriority.FIRST`, using the decoded query and that value. Later response hooks see the final body before the HTTP
response check. Native responses never receive a receipt and retain their
original status, headers and body.

### Scope

- One scope per request. Resources acquired in a route stay open through `response`.
- The request envelope is an event keyed by its handler class, with the same stages. Its `handle` runs a host handler with the lifetime of the server request. Manual routes, static files and capability endpoints run inside it. The envelope handler is the request handler of the root's `UseHttp`, else the shared `HttpRequestHandler` (packages/http/http/src/events/request-handler.ts).
- A router miss (`RouteNotFound` with no matched route context) runs through the envelope. Other failures are not dispatched a second time.
- Each route dispatch is one top-level operation. App-wide middleware runs on every route; module middleware runs on the routes its registration lists.

### Protected operations

- Before the lifecycle, one wrapper handles errors, waits for `ApplicationReadiness.ready`, then applies rate limiting or CORS (packages/http/http/src/features/serve-http.ts).
- After the lifecycle, the scope closes and `requireResponse` (packages/http/http/src/routing/require-response.ts) fails with `HTTP request must return an HttpServerResponse` when the result is not a response. Effect's `HttpServer` writes the response.
- `RequestErrors` (packages/http/http/src/routing/request-errors.ts) exists only when a module registers error handlers. Before writing starts, a returned `HttpServerResponse` from an error handler can answer a failure. Otherwise the original failure reaches HTTP error rendering. A failing error handler preserves both causes and renders an empty 500. An endpoint using the `endpoint` error boundary handles its own failures.
- A route that returns `HttpServerResponse.empty({ status: 404 })` completes normally. `@OnHttpError(404)` matches a failed operation carrying that status, not a returned response.
- In `@efkit/http-uws`, a native write failure can use a replacement response only before the response starts. If a response stream fails after headers are sent, the adapter closes the response rather than writing a second one. Request-scope cleanup failures are reported without changing the response.

### Specifics

- A route decorator declares a `METHOD:<path>` event, for example `@Get(path)` declares `GET:<path>` (packages/http/http/src/decorators/get.ts). `HttpModule` derives the method and path from it, and a second handler for the same method and path fails with `Multiple HTTP handlers for <method> <path>`.
- `server.url` in the `HttpModule` options prefixes every route of that registration's owner.
- `HttpModule` builds its plan in `onStartupInit` and serves in `onStartupStart` through `BackgroundWork`: one Effect HTTP application on Effect's `HttpRouter`, served by the `HttpServer` the host provides. It logs `Listening on <address>` and, at Debug level, `HTTP routes registered`.
- Serving waits for every module to be ready: the readiness gate is inside the request wrapper.

## gRPC: one lifecycle per call

`@Unary(method)` and `@Stream(method)` declare a `<package>:<service>.<rpc>` event (packages/rpc/rpc-grpc/src/decorators/declare-grpc-method.ts). `UseGrpc` registers the handlers through `UseRpc` with `grpcServer(options)` as the adapter, under `RpcLifecycle` (packages/rpc/rpc/src/events/lifecycle.ts). `grpc-js` selects the method, then one call runs one lifecycle.

### Stages

| Stage      | Runs                                                                                                                  |
| ---------- | --------------------------------------------------------------------------------------------------------------------- |
| `guard`    | Hooks that read `context.request.metadata` before the message is decoded.                                             |
| `validate` | `GrpcPayloadMiddleware` (packages/rpc/rpc-grpc/src/middleware/payload.ts) decodes the request into `context.payload`. |
| `handle`   | The application RPC handler.                                                                                          |
| `result`   | Hooks that transform the reply before it is encoded.                                                                  |

`context.payload` is `{ metadata, data }`: for a unary call, `data` is the decoded message; for a client-streaming call, `data` is a `Stream` of decoded messages. A decode failure is an `InvalidGrpcPayload`.

### Scope

One scope per call. Unary and client-streaming calls share the lifecycle. Each call is one top-level operation and runs in the Effect context of the module that owns the handler.

### Protected operations

- Method selection belongs to `grpc-js`: only declared methods have handlers, so an unknown path never enters the lifecycle.
- The call waits for readiness inside its handler, before the lifecycle starts (packages/rpc/rpc-grpc/src/services/unary-call.ts).
- Reply encoding and the callback write run after the call scope closes. The encoder requires every declared field of the response message; a failure is reported with step `grpc.encode`.
- A failure ends the call with status `INVALID_ARGUMENT` for an `InvalidGrpcPayload`, else `INTERNAL`. Client cancellation aborts the running call; no callback follows.

### Specifics

- Registrations that select the same adapter token share one adapter and one listener. `GrpcAdapter` (packages/rpc/rpc-grpc/src/services/grpc-adapter.ts) serves nothing when the plan has no service.
- `RpcModule` groups the registrations in `onStartupInit`, verifies in `onStartupStart` that each handler is registered and owned by its registration's module, and starts `adapter.serve` through `BackgroundWork`.
- Module middleware applies to the methods that module registered. Middleware in `events.middleware` applies to methods of imported modules too.

## CLI: one lifecycle per command

`@Command(model)` declares a `cmd:<command>` event (packages/cli/cli/src/decorators/command.ts). `UseCli` registers the command handlers under `CommandLifecycle` (packages/cli/cli/src/events/command-lifecycle.ts) and one invocation handler under `CliInvocationLifecycle` (packages/cli/cli/src/events/invocation-lifecycle.ts). One process invocation runs the invocation lifecycle, and each command runs its own inside it.

### Stages

| Lifecycle  | Stage      | Runs                                                                                                                 |
| ---------- | ---------- | -------------------------------------------------------------------------------------------------------------------- |
| Invocation | `command`  | Hooks that run before Effect CLI parses `argv`.                                                                      |
| Invocation | `handle`   | Effect CLI selects the command, parses its flags and runs the command's lifecycle.                                   |
| Invocation | `out`      | Hooks that present the final result.                                                                                 |
| Command    | `validate` | `CliPayloadMiddleware` (packages/cli/cli/src/middleware/payload.ts) decodes the parsed flags into `context.payload`. |
| Command    | `handle`   | The application command handler.                                                                                     |
| Command    | `result`   | Hooks that transform the command's result.                                                                           |

A payload decode error becomes a `CliError.ShowHelp` carrying the validation error. `CliPayloadMiddleware` runs with `EventPriority.FIRST` and `prepend`.

### Scope

- The invocation is a top-level operation. The command event is nested: it inherits the invocation context, `context.parent` is the invocation context, and it runs in its own scope and store, which close before the invocation continues.
- The invocation result is the result of the command that ran. A help run dispatches no command, so the result is `undefined`.

### Protected operations

- The invocation handler is a class keyed by its class. `UseCli` declares it; `CliModule` stages its execution in `onStartupInit` and runs it in `onApplicationExecute` (packages/cli/cli/src/cli.module.ts).
- Effect CLI owns flag parsing and help. The `command` stage runs before it, so its hooks also run for `--help` and for invalid arguments.
- Returning a value does not print it; presentation belongs to `out` hooks.
- After the scopes close, a failure goes to the error handlers of the root module, or of the command's owner when the failure happened inside a command (packages/cli/cli/src/commands/run.ts). The original failure still propagates.

### Specifics

- The host supplies `CliInvocation` (packages/cli/cli/src/services/cli-invocation.ts): the program name, version and arguments.
- `commandFlags` builds the flag definitions from `@Payload` fields.
- A second handler for one command name fails with `Multiple CLI handlers for <command>`.

## WebSocket: one event per frame

`UseWS` (packages/messaging/messaging-ws/src/decorators/use-ws.ts) registers message handlers through `UseMessaging` with the `ws()` adapter, under `MessageLifecycle`. Each frame is one admitted event.

```mermaid
flowchart TD
    recv["Socket reader.pull yields a batch of frames"]
    decode["codec.decode(rawMessage)<br/>transport boundary, before selection"]
    select["Routing key of the decoded message"]
    subgraph messageEvent["One WS event · context + scope · top-level"]
        validate["validate"]
        handler["handle · application message handler"]
        result["result"]
        close["Close processing scope"]
        validate --> handler --> result --> close
    end
    encode["codec.encode when the result is defined"]
    send["writer.write"]
    next["Process next frame"]
    error["Error handler of the module<br/>Connection failure → close with 1011"]
    recv --> decode --> select --> validate
    close --> encode
    encode -->|reply defined| send --> next
    close -->|no reply| next
    messageEvent -.->|escaped failure| error
    decode -.->|decode failure| error
    send -.->|write failure| error
```

### Stages

| Stage      | Runs                                                                             |
| ---------- | -------------------------------------------------------------------------------- |
| `validate` | `WsPayloadMiddleware` parses the message for `@Payload` from `@efkit/schema/ws`. |
| `handle`   | The application message handler.                                                 |
| `result`   | Hooks that transform the reply.                                                  |

### Scope

Each frame is one top-level operation: one admission, context, event `id`, store and scope, with no enclosing frame event and no parent context (packages/messaging/messaging-ws/src/events/prepare-frame-dispatch.ts). `context.parent` is undefined and correlation starts fresh. The connection outlives frames: the upgrade, reading frames in batches, the reader and writer, and the connection cleanup belong to the adapter.

### Protected operations

- The codec decodes the raw frame before selection. A decode failure is not retried and reaches the error handlers as the original thrown value.
- The decoded frame must be a CloudEvents envelope of this application and transport: `CloudEventCodec.decodeValue` validates it and the `type` must be `<prefix>.ws.<event>`. The event is the routing key. A malformed envelope, another application's prefix or another namespace fails at `ws.decode` like any decode failure.
- `writer.write` runs only after the dispatch completes. An undefined result means no reply; a defined one becomes a reply envelope (`<prefix>.ws.<event>.reply`, `data` the result, `correlationid` the request's chain, `causationid` the request's `id`), which is encoded and must be text or bytes.
- Frames are read in batches and processed one at a time. There is no automatic frame retry.
- A normal close (codes 1000, 1001 or 1005) and pure cancellation are not error events. Another failure of the connection attempts a close with code 1011 (packages/messaging/messaging-ws/src/events/serve-connection.ts).

### Specifics

- The context carries `message` (the envelope's `data`), `rawMessage` (the wire value), `socket`, the optional upgrade `request` and `processing.step`. `context.message`, `context.input` and `context.payload` start as the envelope's `data`.
- Without a `connection` Layer, `ws()` mounts an HTTP upgrade endpoint on the declaring module; with one, `WsAdapter` serves connections itself.
- `JsonCodec` is the provided codec and the default.

## Messaging: one event per record, protected commit

`@OnMessage(name)` declares a `messaging:<name>` event (packages/messaging/messaging/src/decorators/on-message.ts). `UseMessaging` registers the handlers under `MessageLifecycle`, and `MessagingModule` hands each adapter a dispatch built by `dispatchMessage` (packages/messaging/messaging/src/events/dispatch-message.ts). Each record is one admitted event.

```mermaid
flowchart TD
    recv["Adapter receives a raw record<br/>Wait for readiness"]
    decode["codec.decode(record.value)<br/>transport boundary, before selection"]
    select["Routing key of the decoded message"]
    subgraph message["One message event · context + scope · top-level"]
        validate["validate"]
        handler["handle · application message handler"]
        result["result"]
        close["Close scope and run finalizers"]
        validate --> handler --> result --> close
    end
    commit["Kafka: commitOffsets<br/>same topic and partition, offset + 1"]
    done["Record complete"]
    error["Error handler of the module<br/>Record stays failed, no commit"]
    recv --> decode --> select --> validate
    close -->|success| commit --> done
    message -.->|escaped failure| error
    decode -.->|decode failure| error
    commit -.->|commit failure| error
```

### Stages

| Stage      | Runs                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------- |
| `validate` | `MessagingPayloadMiddleware` parses the message for `@Payload` from `@efkit/schema/messaging`. |
| `handle`   | The application message handler.                                                               |
| `result`   | Hooks that process the output. There is no implicit reply.                                     |

### Scope

Each record is one top-level operation with no parent context: one admission, context, event `id`, store and scope. Each record starts a fresh correlation chain. Each consumer is gated on readiness: the adapter's dispatch waits for `ApplicationReadiness.ready` before decoding.

### Protected operations

- The codec decodes the record before selection. A decode failure is not retried and reaches the error handlers as the original thrown value.
- The decoded record must be a CloudEvents envelope of this application and transport: `CloudEventCodec.decodeValue` validates it and the `type` must be `<prefix>.messaging.<event>`. The event is the routing key; when the handlers declare `messaging:` names, a key without that prefix is also tried with it. A malformed envelope, another application's prefix or another namespace is a decode failure.
- A failed event is reported once, by the dispatch; the adapter does not report it again.
- The Kafka adapter (packages/messaging/messaging-kafka/src/services/kafka-adapter.ts) commits offsets with `autoCommit: false` only after the handler, after stages and processing finalizers succeed. A commit failure is reported as `message.commit` without rerunning the handler for that delivery. Shutdown stops and disconnects the consumer; a successful commit remains recorded. Broker redelivery is a separate delivery and can run the handler again.

### Specifics

- The context carries `message`, `record` and `processing.step`. `context.message`, `context.input` and `context.payload` start as the envelope's `data`.
- The codec comes from the `codec` option or from the adapter's `codec`. An adapter dispatched by `MessagingModule` needs one; a transport with its own dispatch needs none.
- `MessagingModule` freezes each registration's handlers so the bus caches its selection plan, starts `adapter.consume` through `BackgroundWork` in `onStartupStart`, and logs `Messaging consumers started`.

## Tasks: one event per run

`@OnTask(name)` declares a `task:<name>` event (packages/tasks/tasks/src/decorators/on-task.ts), and `@OnSchedule(cron, options?)` declares a `task:schedule:<id>` event (packages/tasks/tasks/src/decorators/on-schedule.ts). `UseTasks` registers the handlers under `TaskLifecycle` (packages/tasks/tasks/src/events/task-lifecycle.ts). `TaskModule` starts one worker per registration, and `dispatchTask` (packages/tasks/tasks/src/events/dispatch-task.ts) runs each task or schedule run as one event.

### Stages

| Stage      | Runs                                                                                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `validate` | `TaskPayloadMiddleware` (packages/tasks/tasks/src/middleware/task-payload.ts) decodes `context.input` with the handler's `@Payload` model into `context.payload`. |
| `handle`   | The application task handler.                                                                                                                                     |
| `result`   | Hooks that process the output.                                                                                                                                    |

A schedule run has no input and its handler takes no `@Payload`.

### Scope

One scope, store and event `id` per run. The key is `task:<name>` or `task:schedule:<id>`, and the dispatch selects only among the handlers of that registration. Each run is one top-level operation.

### Protected operations

- A persistent adapter acknowledges its job only after the handler, the after stages and the scope finalizers succeed: `dispatchToBackend` (packages/tasks/tasks/src/services/backend-dispatch.ts) rejects otherwise, so the backend does not acknowledge a failed job.
- A failure reaches the error handlers of the registration's owner with `source: "tasks"`, then fails the job.
- `TaskModule.onShutdownStop` runs before `EventModule` stops: it rejects new work, stops each worker, waits for accepted work, and then releases the task scope.

### Specifics

- `planTasks` (packages/tasks/tasks/src/events/plan-tasks.ts) validates a registration in init: each handler has exactly one of `@OnTask` or `@OnSchedule`, its `@Payload` is the registry schema of its task, and every registry task has a handler.
- The in-process adapter ships with `@efkit/tasks`; `@efkit/tasks-bullmq` and `@efkit/tasks-agenda` persist jobs.
- A failed job is retried only when the adapter is configured for it: the BullMQ `jobs` options `attempts` and `backoff` (one attempt by default), the Agenda `jobs` option `backoff` (none by default). The in-process adapter does not retry.
- In `app.cli.enable` mode tasks do not start: the worker rejects submissions with `TaskUnavailable`.
