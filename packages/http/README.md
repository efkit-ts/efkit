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

## Payload schemas

Request schemas are opt-in, using native models from
[`@effex/schema`](../schema/README.md):

```ts
import { Model, Operation, Response } from "@effex/schema";
import { EventModule } from "@effex/events";
import { Payload, Put } from "@effex/http";
import { Schema } from "effect";
import type { HttpPayloadContext, HttpPayloadOptions } from "@effex/http";

class UserPath extends Model<UserPath>("UserPath")({
  id: Schema.FiniteFromString,
}) {}
class UpdateUser extends Model<UpdateUser>("UpdateUser")({
  name: Schema.String.check(Schema.isMinLength(1)),
}) {}

const input = {
  path: UserPath,
  query: Schema.Struct({ notify: Schema.optionalKey(Schema.String) }),
  header: Schema.Struct({ "if-match": Schema.optionalKey(Schema.String) }),
  body: { model: UpdateUser, contentType: "application/json" },
} satisfies HttpPayloadOptions;

@Put("/users/:id")
@Payload(input)
@Operation({ operationId: "updateUser", summary: "Update a user" })
@Response(204, { description: "User updated" })
class UpdateUserHandler {
  handle(context: HttpPayloadContext<typeof input>) {
    const id = context.payload.path.id; // number
    const user = context.payload.body; // UpdateUser instance
    // Update the user, then return an HttpServerResponse.
  }
}

@Module()
@UseModule(EventModule, {
  handlers: [UpdateUserHandler],
  lifecycle: { before: ["validate", "guard"], after: [] },
})
class UsersModule {}
```

`Payload(input)` is exactly
`UseMiddleware(HttpPayloadMiddleware, input)`. Both forms retain identical
parameters in event middleware metadata. Configure the `"validate"` before
stage ahead of any middleware that consumes decoded inputs. Missing stages,
duplicate payload declarations and malformed schemas fail during bootstrap.
Payload middleware is handler-local; attaching it to a module is rejected.

Each declared location describes its complete input object: `path` reads
`params`, `query` reads parsed query parameters and `header` reads normalized
headers. Header model keys should be lowercase. Native Effect's default
excess-property policy ignores and removes unmodeled properties, including
unrelated headers. String-to-number coercion and repeated-value handling must
be explicit in the schema; repeated query values remain arrays.

Bodies require an explicit `contentType`. JSON media types (`application/json`
and concrete `application/*+json` types) and `text/plain` are supported, and
the request's media type must match. Undeclared bodies remain unread; multipart,
binary and streaming bodies remain available through the raw request.

The middleware publishes one `context.payload` envelope only after every
declared location succeeds. Failures skip the handler and expose no partially
decoded envelope. Only declared locations are included, and each dispatch gets
its own envelope and store. Raw `event`, `request`, `params`, `query` and `headers`
are unchanged. `HttpPayloadContext<typeof input>` gives handlers typed access
to the validated envelope; ordinary `HttpEventContext` keeps it optional.

Decoding and body-reading errors stay in the current request Effect; this
feature does not add an error-response or status-mapping policy.

`HttpModule.getRoutes(graph)` exposes registered routes and their handler
classes. `HttpModule.getPayload(handler, graph.metadata)` reads the original
model bindings through the graph's metadata snapshot, including longhand
registrations. Along with operation/response metadata from `@effex/schema`,
these declarations support a future OpenAPI generator without hand-authored
request or response JSON Schemas. No OpenAPI document generation runs now.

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
