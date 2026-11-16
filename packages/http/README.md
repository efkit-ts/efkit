# @effex/http

Transport-independent HTTP routes backed by `@effex/events`. Requires Effect
4.1.4. The host supplies Effect's `HttpServer`; this package neither selects a
transport nor opens a listener by itself.

```ts
import { Module, UseModule } from "@effex/core";
import { EventModule } from "@effex/events";
import { Get, HttpModule } from "@effex/http";
import { HttpServerResponse } from "effect/http";
import type { EventHandler } from "@effex/events";
import type { HttpEventContext } from "@effex/http";

@Get("/user/:id")
class GetUserHandler implements EventHandler<HttpEventContext> {
  handle(context: HttpEventContext) {
    return HttpServerResponse.jsonUnsafe({ id: context.params.id });
  }
}

@Module()
@UseModule(EventModule, { handlers: [GetUserHandler] })
class UsersModule {}

@Module()
@UseModule(UsersModule)
@UseModule(EventModule, {}, { shared: true })
@UseModule(HttpModule)
class AppModule {}
```

Provide a concrete HTTP Layer at the entrypoint, for example
`UwsHttpService.layer({ port: 3000 })` from `@effex/platform-uws`. See the
[runnable uWS example](../../examples/uws/README.md).

`HttpModule` requires an explicitly registered, visible `EventModule`. Sharing
the root's registration makes it accessible to HTTP and its other descendants.
It does not implicitly import or reconfigure the event capability. Handlers stay
owned by the module that registers them, including `UsersModule` above.

## Routes and requests

`@On({ method: "GET", path: "/user/:id" })` is equivalent to `@Get("/user/:id")`.
Both decorators come from `@effex/http`; the existing `@effex/events` `On(Event)`
API remains unchanged. Shorthands are `Get`, `Post`, `Put`, `Patch`, `Delete`,
`Head`, `Options`, `Trace`, and `Query`, covering the pinned Effect HTTP method
set. CONNECT is not supported.

Paths follow Effect HTTP router syntax: absolute paths, named parameters and
wildcards. GET routes also handle HEAD unless an explicit HEAD route matches.
Each handler has one route and must be explicitly registered in an
`EventModule`. Only registered handlers are served; decorators do not scan or
auto-register classes. Duplicate method/path pairs fail during bootstrap.

`HttpEventContext` extends the common `EventContext` and exposes:

- `request`: Effect's original `HttpServerRequest`, including URL, headers,
  cookies, body-decoding Effects and streams.
- `params`: the matched path parameters.
- `query`: parsed query parameters, preserving repeated values as arrays.
- `headers`: the request's normalized headers.
- `store` and `result`: the usual isolated event lifecycle state.
- `event`: an alias of the raw request, retaining the common context contract.

The same context object reaches before middleware, the handler and after
middleware. Every request has its own context and store. There is no synthetic
HTTP event payload class. Bodies remain lazy: use `context.request.json`,
`text`, multipart or streams explicitly. Requests are not automatically parsed
as JSON.

Constructor DI, owning-module visibility, global/module/handler middleware,
stage ordering, stop/drain and cancellation all reuse the event dispatch lifecycle.
Ordinary events and HTTP events share the same dispatcher. Handler and
middleware Effects execute in the current request fiber, not a second runtime.
The generic `EventBus.dispatchContextEffect(key, contextFactory)` entrypoint
supports capability-specific contexts; ordinary `dispatch(event)` and
`dispatchEffect(event)` remain compatible. `EventHandler<MyEvent>` keeps its
payload-based signature, while `EventHandler<HttpEventContext>` accepts the
extended context directly.

Use `@effex/compiler` for constructor wiring independently of decorators. The
older `HttpRequestEvent` DTO remains exported as deprecated, but HTTP no longer
constructs or dispatches it; migrate handlers to `HttpEventContext`.

## Responses and lifetime

Handlers return an Effect `HttpServerResponse`, directly or through a Promise,
Effect or generator. Use `HttpServerResponse.json` / `jsonUnsafe`, `text`,
`empty` or streaming responses explicitly. There is no implicit JSON conversion.
After-stage middleware may replace the response through `context.result`; the
final result must still be an `HttpServerResponse`.

Failures remain in the Effect HTTP error channel. Effect and the selected server
adapter own error responses, HEAD body suppression, streaming and request-scope
cleanup. Event-scoped resources remain alive through after stages, then release
when dispatch finishes; streaming bodies must not depend on resources already
released by the event lifecycle.

`HttpModule` contributes one long-lived execution after readiness. It registers
all declared HTTP event routes, serves the router, logs the address and waits
until interrupted. Effex currently executes capability contributions
sequentially; place any finite startup executions before this one.

## Manual routes

Existing router registration remains supported:

```ts
@UseModule(HttpModule, { routes: MyRoutes })
```

`MyRoutes` must be a registered service visible to `HttpModule` (for example,
provided by a global module), with
`register(router: HttpRouter.HttpRouter): Effect.Effect<void>`. Register manual
routes at most once. They may coexist with decorated routes, but must not claim
the same method/path; Effect's router validates route conflicts when registering.
