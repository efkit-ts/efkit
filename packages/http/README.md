# @effex/http

Transport-independent HTTP routes backed by `@effex/events`. Requires Effect
4.1.4. The host supplies Effect's `HttpServer`; this package neither selects a
transport nor opens a listener by itself.

On startup, the server address is logged at info level without a scheme, since
Effect's server address does not identify whether TLS is enabled. A debug log reports
registered route and endpoint counts and whether manual routes, CORS, rate
limiting and static files are enabled, without logging their configuration.

```ts
import { Module, UseModule } from "@effex/core";
import { Get, UseHttp } from "@effex/http";
import { HttpServerResponse } from "effect/http";
import type { HttpEventContext, HttpEventHandler } from "@effex/http";

@Get("/user")
class GetUserHandler implements HttpEventHandler {
  handle(context: HttpEventContext) {
    return HttpServerResponse.jsonUnsafe({ url: context.request.url });
  }
}

@Module()
@UseHttp({ handlers: [GetUserHandler], server: { url: "/api" } })
class UsersModule {}

@Module()
@UseModule(UsersModule)
class AppModule {}
```

Provide a concrete HTTP Layer at the entrypoint, for example
`UwsHttpService.layer({ port: 3000 })` from `@effex/http-uws`. See the
[runnable uWS example](../../examples/uws/README.md).

`UseHttp` composes the existing module registrations and an internal, module-owned
request handler. Route-only longhand registrations remain supported:

```ts
import { UseModule } from "@effex/core";
import { EventModule } from "@effex/events";
import { HttpModule, HttpRouteLifecycle } from "@effex/http";

@UseModule(
  EventModule,
  {
    handlers: [GetUserHandler],
    lifecycle: HttpRouteLifecycle,
  },
  { shared: true },
)
@UseModule(HttpModule, { server: { url: "/api" } })
class UsersModule {}
```

`HttpModule` still requires an explicitly registered, visible `EventModule` when
used without the shorthand. Handlers stay owned by their registering module.
HTTP dispatch nests two ordinary events, using the same lifecycle runner,
admission, drain and scoped cleanup as other events:

- The outer **Request** uses `HttpRequestLifecycle`: before `"request"`, then
  `"parse"`; its handler runs the router; after `"response"`.
- A matched decorated **Route** uses `HttpRouteLifecycle`: before `"guard"`,
  then `"validate"`; its handler runs application code; after `"result"`.

Hooks must name their lifecycle: `@OnStage(HttpRequestLifecycle, "request")`
or `@OnStage(HttpRouteLifecycle, "guard", { priority: 10, prepend: true })`.
The stage argument is restricted to that lifecycle's literal before/after tuples;
string-only declarations are not supported. Matching uses lifecycle **object
identity**, not equal stage names or equal-shaped objects. Register the exact
same lifecycle constant used by its decorators. A shared method that handles two
lifecycles needs two `@OnStage` declarations, one for each object.

Only root-module and global middleware participates in Request stages
(`request`, `parse`, `response`). Request hooks run before routing, including for
manual/static routes and misses. Put request-wide authentication, such as JWT
verification, there. Use `@UseHttp({ handlers: [] })` on the root when only
imported features declare routes but root-local request/response hooks are needed.
Global request/response middleware also runs when the root only imports features.
Feature-local middleware is never promoted to request-wide policy: move former
feature-local `request` hooks to `guard`, which runs only after its owner matches.
Attach handler-local policy to `guard`, not `request`. Route guards run before
schema validation; use `validate` hooks ordered after payload decoding when
decoded input is required. Move handler- or feature-local response transformations to
`result`; request-wide status/header work belongs to root/global `response`.

`UseHttp` attaches `HttpResponseMiddleware` to the outer request handler. Its
low-priority response hook checks the type after user response transformations;
both the HTTP boundary and transport retain defensive response-type checks.
Ordinary application events retain their own lifecycle; shared middleware runs
only in stages present in each event.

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

Capability integrations may register `endpoints` through `HttpModule` options.
Each endpoint declares a method, path and dispatch function receiving the
request, event bus and registering module. Endpoints share route collision checks
with decorated HTTP handlers and are not affected by `server.url`.
An endpoint that dispatches its own errors (such as a WebSocket upgrade)
declares `errorBoundary: "endpoint"` so HTTP does not report them a second time.
Dispatch Effects can use host-provided Effect services; their dynamic service
requirements are not inferred by `createApplication`.

HTTP options belong to the module using `UseHttp` or importing `HttpModule`. The optional
`server: { url: "/api" }` uses OpenAPI 3 Server Object terminology: its URL path
prefixes only routes whose handlers are registered by that module. For example,
`@Get("/user")` becomes `/api/user`, and `@Get("/")` becomes `/api/`.
Omitting `server`, or using `/`, leaves routes unprefixed. A trailing slash on
the server URL is normalized. Prefixes do not cascade into imported modules.
Each module currently supports one absolute-path reference; full URLs, query
strings, fragments, server variables, encoded reserved characters and multiple
servers are not supported.
Duplicate routes are checked after prefixes are applied.

All module registrations contribute to one router and one server.
This option configures routing, not listener addresses, TLS, or external OpenAPI
server metadata. Middleware and schema declarations can differ by handler or
owner module.

## CORS, static files and rate limiting

These features are opt-in HTTP-wide settings. Each can be configured at most
once across all `HttpModule` registrations; unlike `server.url`, they are not
scoped to the registering module.

```ts
@Module()
@UseHttp({
  handlers: [GetUserHandler],
  cors: {
    allowedOrigins: ["https://app.example.com"],
    credentials: true,
  },
  static: { root: "./public", prefix: "/assets", cacheControl: "public, max-age=3600" },
  rateLimit: { limit: 100, windowMs: 60_000 },
})
class UsersModule {}
```

`cors` uses Effect's HTTP CORS middleware, including OPTIONS preflight
responses. It wraps the router, including manual and static routes and HTTP
error responses. Empty `allowedOrigins` allows any origin; credentials require
an explicit non-wildcard origin list. OPTIONS requests are handled by CORS
rather than an explicitly registered OPTIONS route. Allowed methods, request
and exposed headers, max age and credentials are configurable.

`static` uses Effect's `HttpStaticServer`: `root` is the filesystem directory,
and `prefix` defaults to `/`. It supports `index`, `spa`, `cacheControl` and
`mimeTypes`. Effect handles MIME types, conditional requests and byte ranges.
The host must provide Effect's `FileSystem`, `Path` and `HttpPlatform` services.
Use a trusted asset directory: symbolic links inside it can point outside the
configured root and must not be writable by untrusted users. Static routes
participate in router collision checks and are not prefixed by `server.url`.

`rateLimit` runs before CORS, route matching, static serving and all event
middleware. It uses a fixed window per direct peer address, ignores forwarded
headers, and requires the transport to supply a peer address. Applications
behind a proxy therefore limit the proxy address unless the transport exposes
the original peer; forwarded addresses are not trusted automatically. Missing
peer addresses and store failures fail the request rather than bypassing the
limit. Exceeding the limit returns 429 with `Retry-After` and `Cache-Control:
no-store`. Responses include `X-RateLimit-Limit`, `X-RateLimit-Remaining` and
`X-RateLimit-Reset` (Unix seconds).

The host supplies Effect's `RateLimiter` service. For example, with the uWS
transport and an in-memory limiter:

```ts
import { createApplication } from "@effex/app";
import * as UwsHttpService from "@effex/http-uws";
import { NodeHttpPlatform, NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { RateLimiter } from "effect/persistence";

const limiter = RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreMemory));
NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([
      NodeServices.layer,
      NodeHttpPlatform.layer,
      UwsHttpService.layer({ port: 3000 }),
      limiter,
    ]),
  ),
);
```

The memory store keeps expiring counters in the process; they are not shared
between instances and disappear on restart. For shared limits, use Effect's
`RateLimiter.layerStoreRedis` with a host-provided Redis service instead.
Neither option replaces upstream network-level DDoS protection.

`RequestContext` extends the common `EventContext`; `RouteContext` extends
`RequestContext`, and `HttpEventContext` remains an alias of `RouteContext`.
They expose:

- `request`: Effect's original `HttpServerRequest`, including URL, headers,
  cookies, body-decoding Effects and streams.
- `payload`: optional schema-decoded request locations, present after validation.
- `store` and `result`: isolated for each request and each nested route.
- `input`: an alias of the raw request, retaining the common context contract.
- `metadata`: event dispatch details including `invocationId`, `timestamp`,
  `eventName`, `source`, `correlationId`, `causationId` and `module`. `source`
  is `"http"`; `module` is the root module for Request and the registering owner
  for Route. A route inherits its request's correlation ID (or invocation ID)
  and uses the request invocation ID as its causation ID. IDs are not inferred
  from HTTP headers.
- `parent`: the outer lifecycle context for nested dispatch. A route's prototype
  is its Request context, so request-wide custom fields are inherited without
  copying. The route has its own `input`, `result`, `metadata` and fresh `store`.
- `timings`: when timing is enabled, the shared append-only, id-indexed records
  (`context.timings[record.id] === record`). Each record's `children` references
  the same nodes for tree rendering; the first root is at index zero.

The same context object reaches before middleware, the handler and after
middleware within one event; Request and Route use distinct contexts. There is no synthetic
HTTP event payload class. Bodies remain lazy: use `context.request.json`,
`text`, multipart or streams explicitly. A JSON or multipart content type alone
does not trigger decoding. `@Payload({ query: Model })` decodes only the query
and leaves the body unread. Effex does not copy matched path or query values into
the event store. For raw route data in an Effect handler, `HttpRouter.params` and
`HttpServerRequest.ParsedSearchParams` expose matched path and query parameters.

Constructor DI, owning-module visibility, global/module/handler middleware,
stage ordering, stop/drain and cancellation all reuse the event dispatch lifecycle.
Ordinary events and HTTP events share the same dispatcher. Handler and
middleware Effects execute in the current request fiber, not a second runtime.
Request and Route middleware resources close in their own event scopes, including
on cancellation. Manual-route and capability-endpoint resources retain the host
request scope, so their cleanup still follows the transport's response write.
The generic `EventBus.dispatchContextEffect(key, contextFactory)` entrypoint
supports capability-specific contexts. HTTP binds each known event key once
with `prepareContextDispatch` during route registration, and uses `prepareEvent`
for a low-level outer request when no shorthand request registration exists. Calling the prepared
function still checks admission on execution and creates a fresh context and
scope; it never reuses a previous request. Ordinary `dispatch(event)` and
`dispatchEffect(event)` remain compatible. `EventHandler<MyEvent>` keeps its
payload-based signature. `HttpEventHandler` extends `EventHandler` with
`HttpEventContext` by default; its context and result types can be specified
as `HttpEventHandler<CustomHttpContext, Result>`.

Use `@effex/compiler` for constructor wiring independently of decorators.

## Payload schemas

Request schemas are opt-in, using native models from
[`@effex/schema`](../schema/README.md):

```ts
import { Model, Operation, Response } from "@effex/schema";
import { Payload, Put, UseHttp } from "@effex/http";
import { Schema } from "effect";
import type { HttpEventHandler, HttpPayloadContext, HttpPayloadOptions } from "@effex/http";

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
class UpdateUserHandler implements HttpEventHandler<HttpPayloadContext<typeof input>> {
  handle(context: HttpPayloadContext<typeof input>) {
    const id = context.payload.path.id; // number
    const user = context.payload.body; // UpdateUser instance
    // Update the user, then return an HttpServerResponse.
  }
}

@Module()
@UseHttp({ handlers: [UpdateUserHandler] })
class UsersModule {}
```

`Payload(input)` is exactly
`UseMiddleware(HttpPayloadMiddleware, input)`. Both forms retain identical
parameters in event middleware metadata. Payload decoding binds specifically to
`HttpRouteLifecycle`; longhand registrations must use that exact lifecycle
constant, not a copied object. `UseHttp` places `"guard"` before
`"validate"`; guards can reject a request before decoding its body. Put middleware
that consumes decoded inputs in a later validation hook or after validation in
custom event lifecycles. Missing stages,
duplicate payload declarations and malformed schemas fail during bootstrap.
Payload middleware is handler-local; attaching it to a module is rejected.

Each declared location describes its complete input object: `path` reads
the matched path parameters, `query` reads parsed query parameters and `header`
reads normalized headers. Header model keys should be lowercase. Native Effect's default
excess-property policy ignores and removes unmodeled properties, including
unrelated headers. String-to-number coercion and repeated-value handling must
be explicit in the schema; repeated query values remain arrays.

`body: MyModel` selects a parser using the request's media type. Built-ins are
`JsonBodyParser` for `application/json` and concrete `application/*+json`,
`NoneParser` for `text/plain` (returns the text), and `FormBodyParser` for
`application/x-www-form-urlencoded`. URL-encoded fields are strings; repeated
names are arrays, as with query parameters. Missing or unsupported media types
fail validation. Undeclared bodies remain unread.

The existing `body: { model: MyModel, contentType: "application/json" }` form
also checks that the request has that media type before reading. An explicit
handler-level parser overrides media-type selection:

```ts
import { createToken, Module, UseLayer } from "@effex/core";
import { BodyParser, Payload, Post, UseHttp } from "@effex/http";
import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";
import type { HttpServerRequest } from "effect/http";
import type { HttpPayloadContext } from "@effex/http";

class UppercaseParser extends BodyParser {
  parse(request: HttpServerRequest.HttpServerRequest) {
    return request.text.pipe(Effect.map((value) => value.toUpperCase()));
  }
}

const parser = createToken<BodyParser>("uppercase-parser");
const input = { body: Schema.String };
const override = { body: { model: Schema.String, parser } };

@Post("/mapped")
@Payload(input)
class MappedHandler {
  handle(context: HttpPayloadContext<typeof input>) {
    return HttpServerResponse.text(context.payload.body);
  }
}

@Post("/override")
@Payload(override)
class OverrideHandler {
  handle(context: HttpPayloadContext<typeof override>) {
    return HttpServerResponse.text(context.payload.body);
  }
}

@Module()
@UseLayer({ token: parser, useClass: UppercaseParser })
@UseHttp({
  handlers: [MappedHandler, OverrideHandler],
  bodyParser: { "application/example": parser },
})
class ParserModule {}
```

Parser classes or tokens must be registered and visible to the handler's owning
module. Mappings belong to that module and override built-ins for exact media
types. Duplicate mappings for the same module fail at bootstrap. An explicit
parser can also be a registered class, and does not require a Content-Type
unless the declaration includes `contentType`. Parser failures propagate.

HTTP contexts start without a payload. After all declared locations succeed,
validation atomically publishes a payload containing only those decoded
locations. On failure, the handler is skipped and no partially decoded values
are published. Each dispatch has its own store. The original request remains
available through `input` and `request`. `HttpPayloadContext<typeof input>`
types only the declared locations, and is suitable after the validation stage.
Plain `HttpEventContext` does not assume a payload has been validated.

Decoding and body-reading failures enter the request's [error handler selection](#request-errors).
An Effect schema validation failure normally renders as 400, but is a schema
error, not an `HttpServerError`; `@OnHttpError(400)` does not match it.

With `EFFEX_TRACE_TIMING=1` set before bootstrap and `Debug` logging enabled,
`validate` remains the inclusive stage. Its `Lifecycle phase` outcome logs report
`body.read` (including waiting for native bytes), `body.parse` (including text
decoding), and `schema.decode` (one entry per declared location). An unread body
has no body phases. uWS exposes the read/parse boundary for the built-in parsers;
custom parsers and transports that expose only a single parse operation report
`body.read+parse` instead. Timing does not read a body twice.

## Multipart uploads

Multipart bodies remain opt-in and are not processed by the built-in body
parsers. For streaming uploads, use `MultipartUploads` in the handler, after
guards:

```ts
import { Module, UseLayer } from "@effex/core";
import { FileStorage, MultipartUploads, Post, UseHttp } from "@effex/http";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import type { HttpEventContext, HttpEventHandler } from "@effex/http";

@Post("/upload")
class UploadHandler implements HttpEventHandler {
  constructor(
    private readonly uploads: MultipartUploads,
    private readonly storage: FileStorage,
  ) {}

  handle(context: HttpEventContext) {
    return this.uploads
      .process({
        parts: context.request.multipartStream,
        storage: this.storage,
        limits: {
          maxFiles: 5,
          maxFileSize: 10 * 1024 * 1024,
          maxTotalSize: 50 * 1024 * 1024,
          allowedMimeTypes: ["image/jpeg", "image/png"],
        },
      })
      .pipe(
        Effect.map(({ fields, files }) =>
          HttpServerResponse.jsonUnsafe({ fields, count: files.length }),
        ),
      );
  }
}

@Module()
@UseLayer(MultipartUploads)
@UseLayer({ token: FileStorage, useFactory: () => new FileStorage("./uploads") })
@UseHttp({ handlers: [UploadHandler] })
class UploadModule {}
```

The host provides Effect's `FileSystem` and `Path` services, for example via
`NodeServices.layer`. The configured directory must already exist and must be
trusted: `FileStorage` creates a uniquely named subdirectory and writes its
file there, without using the client filename as a path. Its returned key is a
local filesystem path and should not be exposed to untrusted clients.

The result contains repeated fields as arrays and a list of files with their
field, original name, declared content type, storage key and, when MIME
validation is enabled, detected MIME type. MIME checks use a bounded prefix;
unknown and disallowed signatures are rejected before the file is written.
Signature detection does not prove a file is safe or fully valid. Optional
`maxFiles`, `maxFileSize`, `maxParts`, `maxFieldSize` and `maxTotalSize`
limits are in bytes where applicable. Effect's multipart parser defaults to a
10 MiB field limit even if `maxFieldSize` is omitted; set explicit limits for
untrusted requests.

`UploadStorage.save` consumes a byte stream within the processing scope.
Implementations must clean up partial and completed uploads if that scope
fails or is interrupted. `FileStorage` does this automatically. Files are
committed when `process` succeeds; failures in the handler afterward do not
roll them back. Fields and files may arrive in any order, so applications that
need field validation to roll back uploads must arrange their own transaction.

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

Effect and the selected server adapter own response writing, HEAD body suppression, streaming and request-scope
cleanup. Event-scoped resources remain alive through after stages, then release
when dispatch finishes; streaming bodies must not depend on resources already
released by the event lifecycle.

`HttpModule` registers routes and starts the server during the `moduleStart`
stage, before application readiness. Incoming requests wait until all modules
are ready before running the router, including its middleware and manual routes.
Readiness hooks must not wait for an HTTP request to complete. Startup failure
closes the server; it remains supervised until shutdown and does not block
other capabilities from starting.

## Request errors

`@OnHttpError(status?)` matches **failed requests**, not response status codes.
For example, the Effect router fails with `HttpServerError` / `RouteNotFound`
when no route matches. Returning `HttpServerResponse.empty({ status: 404 })`
from a route succeeds and does not run an error handler.

```ts
import { Module } from "@effex/core";
import { OnHttpError, UseHttp } from "@effex/http";
import { HttpServerResponse } from "effect/http";

@OnHttpError(404)
class NotFound {
  handle() {
    return HttpServerResponse.text("Not found", { status: 404 });
  }
}

@Module()
@UseHttp({ handlers: [], errorHandlers: [NotFound] })
class AppModule {}
```

Register handlers on the module that owns the route. An unmatched route or
pre-routing failure uses the **application root**, not the module with the
nearest URL prefix. WebSocket endpoints report their own failures.

The numeric form matches the status of an Effect server error (404 for
`RouteNotFound`, 400/413 for a request parse error, 500 for an internal or
response-write error) or the upstream response attached to an Effect client
error. `@OnHttpError()` also matches client errors without a response and
Effect's `ServeError`. A plain `{ status: 404 }` matches neither form.

A matching numeric handler has priority over the HTTP category handler,
followed by `@OnError()` from `@effex/events` for `Error` values, then the
module's `defaultErrorHandler` for any other unmatched failure. Shorthands can
also be registered in `handlers`. An ordinary `@On(...)` error matcher belongs
in `errorHandlers`. The error handler receives an `EventErrorContext` with
`input`, the original `cause`, `step`, and `metadata` (including `source: "http"`).

Return an `HttpServerResponse` to replace the response before the write starts.
Returning nothing leaves Effect's protocol response in place. Unexpected
uncaught exceptions and failures of the error handler produce an empty 500;
exception messages and stacks are not sent to clients. On uWS, native write
and request-scope cleanup failures are also reported. Once writing has
started, a handler's return value cannot replace the response. A client abort
is not an opportunity to write another response.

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
Manual routes specify their own paths and are not prefixed by `server`.
