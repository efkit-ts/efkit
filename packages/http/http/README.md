# @efkit/http

[![npm](https://img.shields.io/npm/v/@efkit/http/alpha)](https://www.npmjs.com/package/@efkit/http)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/http/http)

Transport-independent HTTP routes backed by `@efkit/events`. Requires Effect
4.2.0. The host supplies Effect's `HttpServer`; this package neither selects a
transport nor opens a listener by itself.

On startup, the server address is logged at info level without a scheme, since
Effect's server address does not identify whether TLS is enabled. A debug log reports
registered route and endpoint counts and whether manual routes, CORS, rate
limiting and static files are enabled, without logging their configuration.

```ts
import type { HttpEventContext, HttpEventHandler } from "@efkit/http";
import { Module, UseModule } from "@efkit/core";
import { Get, UseHttp } from "@efkit/http";
import { HttpServerResponse } from "effect/http";

@Get("/user")
class GetUserHandler implements HttpEventHandler {
  handle(context: HttpEventContext) {
    return HttpServerResponse.jsonUnsafe({ url: context.request.url });
  }
}

@Module()
@UseHttp({ handlers: [GetUserHandler] }, { server: { url: "/api" } })
class UsersModule {}

@Module()
@UseModule(UsersModule)
class AppModule {}
```

Provide a concrete HTTP Layer at the entrypoint, for example
`UwsHttpService.layer({ port: 3000 })` from `@efkit/http-uws`. See the
[runnable uWS example](../../../examples/example-uws/README.md).

`UseHttp` composes the existing module registrations and an internal, module-owned
request handler. `handlers`, `middleware`, `errorHandlers` and `responseValidation` are static;
the server options (`server`, `cors`, `static`, ...) are an object, or a generator
that reads owner-visible services with `yield*` and returns it at bootstrap:
`UseHttp({ handlers }, function* () { return { cors: { allowedOrigins: [...] } } })`.
The same `options | generator` form applies to `UseEvents`, `UseHealth` (probes),
`UseHealthService` and `UseCli`. Route-only longhand registrations remain supported:

```ts
import { UseModule } from "@efkit/core";
import { EventModule } from "@efkit/events";
import { HttpModule, HttpRequestLifecycle } from "@efkit/http";

@UseModule(
  EventModule.configure({
    handlers: [GetUserHandler],
    lifecycle: HttpRequestLifecycle,
  }),
  { shared: true },
)
@UseModule(HttpModule.configure({ server: { url: "/api" } }))
class UsersModule {}
```

`HttpModule` still requires an explicitly registered, visible `EventModule` when
used without the shorthand. Handlers stay owned by their registering module.
HTTP matches the route first, then runs one scoped event:
`request → guard → validate → handle → result → response`, declared by
`HttpRequestLifecycle`. Put request-wide parsing in `request` and route payload
decoding in `validate`.

Hooks must name their lifecycle: `@OnStage(HttpRequestLifecycle, "request")`
or `@OnStage(HttpRequestLifecycle, "guard", { priority: 10, prepend: true })`.
The stage argument is restricted to that lifecycle's literal before/after tuples;
string-only declarations are not supported. Matching uses lifecycle **object
identity**, not equal stage names or equal-shaped objects. Register the exact
same lifecycle constant used by its decorators. A shared method that handles two
lifecycles needs two `@OnStage` declarations, one for each object.

Feature-local middleware runs on its owner's routes; global middleware runs on
every route. The `request` stage runs after route lookup. Put request-wide
authentication, such as JWT verification, in global `request` middleware.
Route guards run before schema validation; use `validate` hooks ordered after payload decoding when
decoded input is required. Put handler- or feature-local response transformations in
`result`; request-wide status/header work belongs to global `response`.

`UseHttp` attaches `HttpResponseMiddleware` to the request policy. Its
low-priority response hook checks the type after user response transformations;
both the HTTP boundary and transport retain defensive response-type checks.
Set `responseValidation: false` on `UseHttp` to omit the response-stage hook
without disabling the checks at the HTTP boundary or transport.
`HttpMiddlewareId.response` identifies this attachment for replacement;
`HttpMiddlewareId.payload` identifies each HTTP `@Payload` attachment. See
[replacing middleware](https://github.com/efkit-ts/efkit/blob/main/apps/docs/src/content/docs/fundamentals/events.md#replacing-middleware) for scopes and
examples. The longhand HTTP fallback without `UseHttp` creates its response
check directly rather than attaching it as middleware.
Ordinary application events retain their own lifecycle; shared middleware runs
only in stages present in each event.

## Routes and requests

`@Get("/user/:id")` from `@efkit/http` declares the `GET:/user/:id` event through
`On` from `@efkit/events`. Route decorators are `Get`, `Post`, `Put`, `Patch`, `Delete`,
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

## REST resource handlers

Install `@efkit/rest` alongside `@efkit/http` and `@efkit/schema` to declare
CRUD routes from a shared resource schema. Register the decorated handlers
with `UseHttp`:

```ts
import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import {
  CreateQueryPayload,
  ReadMany,
  Resource,
  Result,
  type ReadManyContext,
  type RestGetManyHandler,
} from "@efkit/rest";
import { Schema } from "effect";

const Hotel = Resource(Schema.Struct({ id: Schema.Number }), {
  name: "hotel",
  plural: "hotels",
  idSchema: Schema.FiniteFromString,
});
const Room = Resource(Schema.Struct({ id: Schema.String, name: Schema.String }), {
  name: "room",
  plural: "rooms",
  parent: Hotel,
});
const Query = CreateQueryPayload(Schema.Struct({ role: Schema.ArrayEnsure(Schema.String) }));

@ReadMany(Room, Query)
class ListRooms implements RestGetManyHandler<typeof Room, typeof Query> {
  handle({ payload }: ReadManyContext<typeof Room, typeof Query>) {
    const hotelId = payload.path.hotel_id; // number
    return Result.multiple([{ id: `${hotelId}-1`, name: "Ada" }], 1);
  }
}

@Module()
@UseHttp({ handlers: [ListRooms] })
class RoomsModule {}
```

| Decorator         | Handler interface          | Context           | Result                  | Status |
| ----------------- | -------------------------- | ----------------- | ----------------------- | ------ |
| `ReadOne(R)`      | `RestGetOneHandler<R>`     | `ReadOneContext`  | `Result.single(data)`   | 200    |
| `ReadMany(R, Q?)` | `RestGetManyHandler<R, Q>` | `ReadManyContext` | `Result.multiple(data)` | 200    |
| `Create(R, B)`    | `RestCreateHandler<R, B>`  | `CreateContext`   | `Result.single(data)`   | 201    |
| `Update(R, B)`    | `RestUpdateHandler<R, B>`  | `UpdateContext`   | `Result.single(data)`   | 200    |
| `Delete(R)`       | `RestDeleteHandler<R>`     | `DeleteContext`   | `Result.empty()`        | 204    |

`ReadMany` and `Create` route to the collection (GET and POST); `ReadOne`,
`Update` and `Delete` route to the individual (GET, PUT and DELETE). The
example's collection is `/hotels/{hotel_id}/rooms`; the individual path is
`/hotels/{hotel_id}/room/{room_id}`. Every parent contributes its collection
name and ID. `Resource(schema, "room")` sets both names to `"room"`; the
`plural` option overrides the collection name. IDs default to strings.
The handler receives decoded IDs and, where declared, the decoded body or
query. A collection handler receives ancestor IDs only. Invalid payloads
normally return 400 before the handler runs.

For the predefined list query, repeat `filter[role]` to send multiple
roles, send both `page[index]` and `page[size]` as positive integers, and
use `sort=-age,name` for descending age and ascending name. These decode
to `payload.query.filter`, `payload.query.paging` and `payload.query.sort`.
Bracketed keys allow up to five nested levels; malformed encodings,
conflicting keys and deeper nesting are rejected. A custom query schema
instead decodes the router's usual search parameter record.

Single and multiple responses contain `data`, encoded with the resource
schema. For the predefined query, paging or sorting adds `metadata` with
`pageIndex` and `pageSize` when paged, and `orderBy` when sorted. Use
`Result.multiple(data, total)` to include the optional count of all
matching records in that metadata. Filters are not echoed. Delete returns
204 with no body.

To render a `new DomainError({ code, details })` as 422, explicitly register
`DomainErrorHandler` in `UseHttp({ handlers, errorHandlers: [DomainErrorHandler] })`.
The body is `{ error: { name: "DomainError", code, details? } }`.
Validation and unexpected failures use the ordinary HTTP error path.

Pass `{ response: false }` as the last action argument (use
`ReadMany(resource, undefined, { response: false })` without a query) to
keep routing and payload validation while declaring your own `@Response` or
returning a native `HttpServerResponse`. Use `HttpEventHandler` with the
same action context for a custom result. Headless OpenAPI reflects the
declared success schema, custom response declaration or empty 204.

## Authentication and authorization

Efkit turns on no auth scheme by default. It gives each decision a stage, and the split keeps
routes simple:

| Question                             | Where                                                 | Stage     | On failure |
| ------------------------------------ | ----------------------------------------------------- | --------- | ---------- |
| Who is calling? (authentication)     | global middleware on the root                         | `request` | `401`      |
| May they do this? (authorization)    | middleware attached to the route with `UseMiddleware` | `guard`   | `403`      |
| What may the handler read or return? | the handler, from the identity on `context.store`     | `handle`  | any        |

Authenticate in the `request` stage: read the credential, verify it (a JWT, an API key, a session),
and put the identity on `context.store` under a token. It runs for every request, so it should only
reject a credential that is present and wrong. A request with no credential passes through anonymous,
which keeps public routes public. Authorize in `guard`, per route: it runs only after the route
matches, before the body is decoded, and decides from the identity on the store.

```ts
const Current = createToken<Principal>("principal");

// A failure that answers itself. Throwing it from a stage ends the request with this response.
const reject = (status: number) =>
  class extends Error implements HttpServerRespondable.Respondable {
    readonly [HttpServerRespondable.symbol] = () =>
      Effect.succeed(HttpServerResponse.empty({ status }));
  };
const Unauthorized = reject(401);
const Forbidden = reject(403);

@Middleware()
class Authenticate {
  @OnStage(HttpRequestLifecycle, "request")
  identify(context: HttpEventContext) {
    const header = context.request.headers["authorization"];
    if (header === undefined) {
      return; // anonymous
    }
    const principal = verify(header.replace(/^Bearer /, "")); // your JWT or key check
    if (principal === undefined) {
      throw new Unauthorized();
    }
    context.store.set(Current, principal);
  }
}

@Middleware()
class RequireRole {
  @OnStage(HttpRequestLifecycle, "guard")
  check(context: HttpEventContext, options: { readonly role: string }) {
    if (!context.store.has(Current)) {
      throw new Unauthorized(); // authentication is required
    }
    if (!context.store.get(Current).roles.includes(options.role)) {
      throw new Forbidden(); // authenticated, not allowed
    }
  }
}

@Get("/admin")
@UseMiddleware(RequireRole, { role: "admin" })
class Admin {
  handle(context: HttpEventContext) {
    return HttpServerResponse.text(`hello ${context.store.get(Current).name}`);
  }
}

@Module()
@UseHttp({ handlers: [Open, Admin] })
class AppModule {}

// Application settings: Authenticate runs before every route.
createApplication(AppModule, { events: { middleware: [Authenticate] } });
```

Anonymous gets `200` on public routes and `401` on `/admin`; a bad credential gets `401` everywhere;
an authenticated caller without the role gets `403`. `UseHttp({}, {middleware})` attaches middleware
to a module's routes the same way, and a feature module can put its own `guard` on its handlers
without touching the root. Order several guards with `@OnStage`'s `priority`. Keep authorization
out of the `request` stage: only the root's hooks and app-wide middleware run there, and they run
before the route is known to the feature that owns it.

### Credential schemes

Read the credential with Effect's `HttpApiBuilder.securityDecode`, which parses it from the request
for you, then verify it. It returns a `Redacted` value (so it stays out of logs) and an empty one
when the credential is absent, so a missing and a wrong credential take the same path.

| Scheme  | Read with                                                                                    | Challenge on `401`                                     |
| ------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Bearer  | `securityDecode(HttpApiSecurity.bearer)`                                                     | `WWW-Authenticate: Bearer`                             |
| Basic   | `securityDecode(HttpApiSecurity.basic)` gives `{ username, password }`                       | `WWW-Authenticate: Basic realm="...", charset="UTF-8"` |
| API key | `securityDecode(HttpApiSecurity.apiKey({ key, in }))`, `in` is `header`, `query` or `cookie` | none required                                          |

Run it in a `guard` hook and fail with a self-answering error, as above. The hook may return an
Effect; give `securityDecode` the request from the context:

```ts
@Middleware()
class BasicAuth {
  @OnStage(HttpRequestLifecycle, "guard")
  check(context: HttpEventContext) {
    return Effect.gen(function* () {
      const { username, password } = yield* HttpApiBuilder.securityDecode(
        HttpApiSecurity.basic,
      ).pipe(Effect.provideService(HttpServerRequest.HttpServerRequest, context.request));
      if (!sameSecret(username, Redacted.value(password))) {
        return yield* Effect.fail(new BasicRequired()); // 401 with the Basic challenge
      }
      context.store.set(Current, username);
    });
  }
}
```

`sameSecret` should compare in constant time (hash both sides, then `timingSafeEqual`), and
passwords should be checked against a salted hash, never a plain value. Basic and API keys send the
secret on every request, so serve them over HTTPS only. For a bearer JWT or an OpenID Connect
access token, use `HttpJwtBearerMiddleware` below instead of verifying the token by hand.

This is the server half. The calling half is `@efkit/client-fetch`, whose auth middleware attach to
the client lifecycle the same way (`@OnStage(ClientLifecycle, "auth")`): static bearer, basic,
and API-key credentials, an OAuth 2 token endpoint, and OpenID Connect discovery. See its
[README](../../extensions/client-fetch/README.md).

### Bearer JWT verification

`HttpJwtBearerMiddleware` is opt-in. Attach it to each handler that requires a verified caller;
routes without it are unchanged. It authenticates in that route's `guard` stage, because a missing
credential must fail only on protected routes, and it runs before the body is decoded.

```ts
import type { HttpJwtBearerOptions } from "@efkit/http";
import { createToken } from "@efkit/core";
import { UseMiddleware } from "@efkit/events";
import { Get, HttpJwtBearerMiddleware } from "@efkit/http";

const Principal = createToken<{ readonly sub: string }>("principal");

const sessions: HttpJwtBearerOptions = {
  keys: [sessionKey], // an RSA public JWK read from application configuration
  issuer: "https://auth.example.com",
  audience: "https://api.example.com",
  principal: Principal,
};

@Get("/orders")
@UseMiddleware(HttpJwtBearerMiddleware, sessions)
class ListOrders {
  handle(context: HttpEventContext) {
    return HttpServerResponse.text(`orders of ${context.store.get(Principal).sub}`);
  }
}
```

**Local keys.** `keys` is a nonempty array of local RSA public JWKs for `RS256`, each with a
unique, nonempty `kid`. Load them from configuration you trust, for example with
`Schema.decodeUnknownSync(Jwk.PublicJwk)`. Private and symmetric members are rejected, and so is
metadata that does not allow RS256 verification: an `alg` other than `RS256`, a `use` other than
`sig`, or `key_ops` without `verify`. Keys never come from a remote JWKS or discovery, and a
token's header never chooses where to look: its `kid` only selects among the configured keys.

**Verification.** The middleware reads one credential from `Authorization: Bearer <token>`; the
scheme is case-insensitive. Effect verifies the signature with `Jwt.verifyWithKeySet` against the
configured `issuer` and `audience`, with `algorithms: ["RS256"]` and
`requiredClaims: ["iss", "aud", "sub", "exp"]`. Effect also checks expiry, `nbf` and the clock.

**Verified store token.** After verification only `{ sub }`, the nonempty subject, is installed in
`context.store` under the caller-created `principal` token. No other claim is exposed; authorize
from that subject in a later `guard` hook or in the handler.

**Failure behavior.**

| Credential                                | Result                                           |
| ----------------------------------------- | ------------------------------------------------ |
| Valid                                     | the handler runs with `principal` on the store   |
| Missing, malformed or joined              | `401`, `WWW-Authenticate: Bearer`, empty body    |
| Fails signature, key, algorithm or claims | `401`, `WWW-Authenticate: Bearer`, empty body    |
| Invalid policy                            | `500` with an empty body; the handler never runs |

A `401` carries no token, claims or verification detail, and neither the failure nor any log
contains the credential. Joined values, such as two header values combined into `Bearer a, b`,
fail closed; a duplicate the host already discarded before building the request cannot be
detected. Interruptions and defects surface as server failures, never as `401`.

**Preparation.** The first request to reach a handler with a given options object validates the
policy and resolves every configured `kid` for RS256, which also checks the keys are usable by
WebCrypto. The middleware instance then keeps the prepared local key set for that options object
only, so treat options as immutable: a new object is a new policy, and two policies never share
keys, issuer or audience. Tokens and verification results are never cached. An invalid policy
fails every request to its handlers with `InvalidJwtBearerPolicyError`, a generic failure that
reports no key material or diagnostics to error handlers.

For tests, `Jwk.generateKeyPair` returns JWK data and `Jwk.importPrivate` prepares the
private JWK for `Jwt.sign`; use ephemeral keys only.

## CSRF protection

CSRF protection is opt-in. Declare `HttpCsrfMiddleware` in the application's
`events.middleware` list to protect decorated HTTP routes. Pass the signing
secret from application configuration, not from source code.

```ts
createApplication(AppModule, {
  events: {
    middleware: [
      {
        middleware: HttpCsrfMiddleware,
        parameters: { secret: csrfSecret },
        id: HttpMiddlewareId.csrf,
      },
    ],
  },
});
```

`GET` and `HEAD` bypass the guard. If the request has no valid CSRF cookie,
the middleware issues one on the response with `Path=/`, `SameSite=Lax`,
and `Secure` by default. The cookie is readable by JavaScript. Use
`secure: false` only for local HTTP development. The middleware keeps a
valid cookie without setting an expiry. Clearing the cookie or changing the
signing key causes the next `GET` or `HEAD` to issue a new one. Issuance
responses use `Cache-Control: no-store`.

The cookie defaults to `efkit_csrf` and the request header defaults to
`x-csrf-token`. Set `cookieName` or `headerName` to override them.
With a `secret`, the cookie contains `token.signature`, where `signature` is
an HMAC-SHA-256 of `token`. Send only the `token` portion in the request
header. Without a secret the cookie contains only the token. This unsigned
mode relies on the cookie's origin protections. Prefer a host-prefixed cookie
name such as `__Host-efkit_csrf` over HTTPS. The signature authenticates the
token but does not tie it to a login session.

Other methods must send both values. The `guard` stage returns `403` before
the handler runs if the cookie is missing or invalid, or if the header does not
match. Replace the middleware by attaching another with
`{ id: HttpMiddlewareId.csrf, replace: true }` at the same or a more specific
scope than the CSRF attachment. Replacement
removes both issuance and verification for that scope without changing routes.

## Server-sent events

Use `@Sse(path, { interval })` on a handler class and register it with
`UseHttp`. The handler returns an `AsyncIterable`, such as an async generator.

```ts
@Sse("/events", { interval: 1000 })
class Updates {
  async *handle() {
    yield { id: "1", event: "update", data: { ready: true } };
  }
}
```

The route runs the regular HTTP lifecycle. Its `result` stage converts the
iterable into a `text/event-stream` response. A string is sent as text, and
other data is JSON-encoded. An object with a `data` field can also supply an
`event` name and `id`. Each line of text becomes a separate `data:` line.
The optional `interval` is a positive duration in milliseconds. It delays
each ready event by that duration and does not repeat values or emit empty
events when the source is idle.

An `event` name must not contain a line break, and an `id` must not contain a
line break or NUL. Such an event is rejected with a `TypeError` before any
part of it is written, so a value cannot inject extra fields or events. Events
are framed by Effect's SSE encoder; an unnamed event keeps an explicit
`event: message` line, after the `id:` line when one is present.

Browser components can subscribe to this stream with native `EventSource` through
[`@efkit/ui/sse`](https://efkit-ts.github.io/efkit/ui/sse/).

When the client disconnects, the transport interrupts writes and closes the
iterator. If an async generator is waiting on a Promise, its `finally` block
can only run once the pending `next()` settles. Sources that need prompt
cleanup during a pending read should provide an iterator whose `return()`
cancels that read.

## CORS, static files and rate limiting

These features are opt-in HTTP-wide settings. Each can be configured at most
once across all `HttpModule` registrations; unlike `server.url`, they are not
scoped to the registering module.

```ts
@Module()
@UseHttp(
  {
    handlers: [GetUserHandler],
  },
  {
    cors: {
      allowedOrigins: ["https://app.example.com"],
      credentials: true,
    },
    static: { root: "./public", prefix: "/assets", cacheControl: "public, max-age=3600" },
    rateLimit: { limit: 100, windowMs: 60_000 },
  },
)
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

## Response headers

Fixed response headers, such as security headers, are configured at two
levels. The application's `http` setting adds them to every response the HTTP
server writes; a `UseHttp` registration's `headers` option adds them to that
module's own routes, endpoints and static files:

```ts
@Module()
@UseHttp({ handlers: [WidgetHandler] }, { headers: { "x-frame-options": "SAMEORIGIN" } })
class WidgetModule {}

const program = createApplication(AppModule, {
  http: {
    headers: {
      "content-security-policy": "frame-ancestors 'none'; object-src 'none'",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
    },
  },
});
```

A response keeps any header it already has, then takes its module's headers,
then the application's. Module headers are not inherited by imported modules;
registrations by the same module merge, and the same header with different
values fails startup. Requests no module routes, such as the built-in 404 and
rate-limit or CORS rejections, get the application's headers. Error-handler
responses get the headers of the module whose route failed. Names must be valid
header tokens and match case-insensitively; values are strings without line
breaks.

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
import { NodeHttpPlatform, NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import * as UwsHttpService from "@efkit/http-uws";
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
- `store` and `result`: shared by every stage of this request, and isolated
  from other requests.
- `input`: an alias of the raw request, retaining the common context contract.
- `event`: the route dispatch as a CloudEvent: `id`, `time`, `source`, `subject`,
  `type`, `correlationid` and `causationid`, with the request as `data`. `source`
  is the module that owns the route, `subject` is the route (`GET:/users/{id}`) and `type` is
  `com.<app.name>.http.get_users_id`. IDs are not inferred from HTTP headers.
- `module`: the registering owner for a decorated route.

The same context object reaches request middleware, the route handler and
response middleware. The Node and uWebSockets adapters parse
`context.request.cookies` on first access and cache it per request view.
Bodies remain lazy: use `context.request.json`,
`text`, multipart or streams explicitly. A JSON or multipart content type alone
does not trigger decoding. `@Payload({ query: Model })` decodes only the query
and leaves the body unread. Efkit does not copy matched path or query values into
the event store. For raw route data in an Effect handler, `HttpRouter.params` and
`HttpServerRequest.ParsedSearchParams` expose matched path and query parameters.

Service bindings, owning-module visibility, global/module/handler middleware,
stage ordering, stop/drain and cancellation all reuse the event dispatch lifecycle.
Ordinary events and HTTP events share the same dispatcher. Handler and
middleware Effects execute in the current request fiber, not a second runtime.
Decorated-route resources are available through `response` and close before
the transport writes, including on cancellation. Manual-route and capability-endpoint resources retain the host
request scope, so their cleanup still follows the transport's response write.
The generic `EventBus.dispatchContextEffect(key, contextFactory)` entrypoint
supports capability-specific contexts. HTTP binds each known event key once
with `prepareContextDispatch` during route registration. Raw endpoints and route
misses use the request policy without route-specific hooks. Calling the prepared
function still checks admission on execution and creates a fresh context and
scope; it never reuses a previous request. Ordinary `dispatch(event)` and
`dispatchEffect(event)` remain compatible. `EventHandler<MyEvent>` keeps its
payload-based signature. `HttpEventHandler` extends `EventHandler` with
`HttpEventContext` by default; its context and result types can be specified
as `HttpEventHandler<CustomHttpContext, Result>`.

Use `@efkit/compiler` to bind class service-key dependencies independently of decorators.

## Payload schemas

Request schemas are opt-in, using native models from
[`@efkit/schema`](../../schemas/schema/README.md):

```ts
import type { HttpEventHandler, HttpPayloadContext, HttpPayloadOptions } from "@efkit/http";
import { Put, UseHttp } from "@efkit/http";
import { Model, Operation } from "@efkit/schema";
import { Payload } from "@efkit/schema/http";
import { Schema } from "effect";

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

`Payload(input)` from `@efkit/schema/http` combines a `BasePayload` declaration
with `UseMiddleware(HttpPayloadMiddleware, input, { id: HttpMiddlewareId.payload })`.
Payload decoding binds specifically to
`HttpRequestLifecycle`; longhand registrations must use that exact lifecycle
constant, not a copied object. `UseHttp` places `"guard"` before
`"validate"`; guards can reject a request before decoding its body. Put middleware
that consumes decoded inputs in a later validation hook or after validation in
custom event lifecycles. Missing stages,
duplicate payload declarations and malformed schemas fail during bootstrap.
Payload middleware is handler-local; attaching it to a module is rejected.
The route prepares its declared decoders and any fixed body parser at startup.
The `validate` stage still reads and decodes each request independently.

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
import type { HttpPayloadContext } from "@efkit/http";
import type { HttpServerRequest } from "effect/http";
import { createToken, Module, UseLayer } from "@efkit/core";
import { BodyParser, Post, UseHttp } from "@efkit/http";
import { Payload } from "@efkit/schema/http";
import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";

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
@UseLayer({ token: parser, use: UppercaseParser })
@UseHttp(
  {
    handlers: [MappedHandler, OverrideHandler],
  },
  {
    bodyParser: { "application/example": parser },
  },
)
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

## Multipart uploads

Multipart bodies remain opt-in and are not processed by the built-in body
parsers. For streaming uploads, use `MultipartUploads` in the handler, after
guards:

```ts
import type { HttpEventContext, HttpEventHandler } from "@efkit/http";
import { Module, UseLayer, serviceKey } from "@efkit/core";
import { LocalFileStorage, MultipartUploads, Post, UseHttp } from "@efkit/http";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";

@Post("/upload")
class UploadHandler implements HttpEventHandler {
  *handle(context: HttpEventContext) {
    const uploads = yield* serviceKey(MultipartUploads);
    const storage = yield* serviceKey(LocalFileStorage);
    return yield* uploads
      .process({
        parts: context.request.multipartStream,
        storage,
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
@UseLayer({
  token: LocalFileStorage,
  *use() {
    return new LocalFileStorage("./uploads");
  },
})
@UseHttp({ handlers: [UploadHandler] })
class UploadModule {}
```

`LocalFileStorage` and `FileStorage` are also available directly from
`@efkit/storage`. The host provides Effect's `FileSystem` and `Path` services, for example via
`NodeServices.layer`. The configured directory must already exist and must be
trusted: `LocalFileStorage` creates a uniquely named subdirectory and writes its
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

`FileStorage.save` consumes a byte stream within the processing scope.
Implementations must clean up partial and completed uploads if that scope
fails or is interrupted. `LocalFileStorage` does this automatically. Files are
committed when `process` succeeds; failures in the handler afterward do not
roll them back. Fields and files may arrive in any order, so applications that
need field validation to roll back uploads must arrange their own transaction.

`HttpModule.getRoutes(graph)` exposes registered routes and their handler
classes. `HttpModule.getPayload(handler, graph.metadata)` reads the original
model bindings through the graph's metadata snapshot, including longhand
registrations. Along with operation/response metadata from `@efkit/schema`,
these declarations feed the OpenAPI generator in
[`@efkit/schema-cli`](../../extensions/schema-cli/README.md).

## Record imports

`RecordImports` turns a request body or any other byte stream into
schema-typed records, one record at a time; the body is never buffered as a
whole. Register it with `@UseLayer` and read it in the handler with
`serviceKey`, as for [multipart uploads](#multipart-uploads):

```ts
import type { HttpEventContext, HttpEventHandler } from "@efkit/http";
import { Module, UseLayer, serviceKey } from "@efkit/core";
import { Post, RecordImports, UseHttp } from "@efkit/http";
import { Schema, Stream } from "effect";
import { HttpServerResponse } from "effect/http";

const Person = Schema.Struct({ name: Schema.String, age: Schema.FiniteFromString });

@Post("/people/import")
class ImportPeople implements HttpEventHandler {
  *handle(context: HttpEventContext) {
    const imports = yield* serviceKey(RecordImports);
    const count = yield* Stream.runCount(imports.csv(context.request, Person));
    return HttpServerResponse.jsonUnsafe({ imported: count });
  }
}

@Module()
@UseLayer(RecordImports)
@UseHttp({ handlers: [ImportPeople] })
class PeopleModule {}
```

`csv`, `ndjson` and `jsonArray` each take `(source, schema, options?)` and
return a `Stream` of decoded records. `source` is the request, whose media
type must match the format (parameters such as `; charset=utf-8` are
ignored), or any `Stream<Uint8Array>`, which is read without a media-type
check. A request with another media type fails with `RecordImportRejected`;
`@efkit/http` exports it so handlers can match it.

| Method      | Request media types                         | Options                                                     |
| ----------- | ------------------------------------------- | ----------------------------------------------------------- |
| `csv`       | `text/csv`                                  | `headers`, `delimiter`, `maxRecordSize`, `ignoreEmptyLines` |
| `ndjson`    | `application/x-ndjson`, `application/jsonl` | `maxLineBytes`, `ignoreEmptyLines`                          |
| `jsonArray` | `application/json`                          | `pointer`, `maxDepth`, `maxElementSize`                     |

Records arrive as they are parsed: `Stream.runHead` returns the first record
while the body is still open, and `Stream.take`, `Stream.filter` and
`Stream.runForEach` work per record.

Format options follow Effect's codecs. CSV reads the first record as the
struct's field names by default (`headers: true`); pass `{ headers: false }`
with a tuple schema for headerless files. CSV cells are strings, so declare
typed columns with string transformations such as `Schema.FiniteFromString`;
Effect's default string adaptation also accepts `Schema.Number` and
`Schema.Boolean` cells. NDJSON and JSON arrays carry JSON values, so
`Schema.Number` fits a numeric field. `jsonArray` reads the root array, or the
array selected by `pointer`, an RFC 6901 JSON Pointer such as `"/items"`.

Each size limit defaults to `1024 * 1024`. `maxRecordSize` counts the UTF-16
code units of one CSV record, including quotes and delimiters; `maxLineBytes`
counts the UTF-8 bytes of one NDJSON line; `maxElementSize` counts the UTF-16
code units of one JSON array element.

Decode failures keep their Effect types and surface while the stream is
consumed: `Schema.SchemaError` for a record the schema rejects;
`Csv.CsvError`, `Ndjson.NdjsonError` and `JsonArray.JsonArrayError` from
`effect/encoding` for malformed input, a row that does not match the CSV
header row, or a record over its size limit; and `HttpServerError` for an
unreadable request body. Handle them with `Stream.catchTag` or
`Stream.catchTags`:

```ts
class ImportError extends Schema.TaggedError<ImportError>()("ImportError", {
  message: Schema.String,
}) {}

const rows = imports.csv(context.request, Person).pipe(
  Stream.catchTags({
    RecordImportRejected: (error) => Stream.fail(new ImportError({ message: error.message })),
    CsvError: (error) => Stream.fail(new ImportError({ message: error.message })),
  }),
);
```

A multipart file part's `content` is a byte stream and imports the same way.
`Stream.flatMap` reads one part at a time:

```ts
const rows = context.request.multipartStream.pipe(
  Stream.filter((part) => part._tag === "File"),
  Stream.flatMap((file) => imports.csv(file.content, Person)),
);
```

## Record exports

`RecordExports` streams schema-encoded rows as a CSV, NDJSON or JSON array
response, encoding each record as it is written. Register it with `@UseLayer`
and read it with `serviceKey`, as for `RecordImports`:

```ts
import type { HttpEventContext, HttpEventHandler } from "@efkit/http";
import { Module, UseLayer, serviceKey } from "@efkit/core";
import { Get, RecordExports, UseHttp } from "@efkit/http";
import { Schema, Stream } from "effect";

const PersonRow = Schema.Struct({ name: Schema.String, age: Schema.Number });

@Get("/people/export")
class ExportPeople implements HttpEventHandler {
  *handle() {
    const exports = yield* serviceKey(RecordExports);
    return exports.csv(Stream.fromIterable(samplePeople), PersonRow);
  }
}

@Module()
@UseLayer(RecordExports)
@UseHttp({ handlers: [ExportPeople] })
class PeopleModule {}
```

| Method      | Content type              | Options                           |
| ----------- | ------------------------- | --------------------------------- |
| `csv`       | `text/csv; charset=utf-8` | `headers`, `columns`, `delimiter` |
| `ndjson`    | `application/x-ndjson`    | none                              |
| `jsonArray` | `application/json`        | none                              |

`rows` is any `Stream` of the schema's type. The schema must encode without a
service, because a response body has no service context. CSV writes a header
row by default (`headers: false` omits it), ends lines with CRLF and quotes a
cell that contains the delimiter or a line break; `columns` selects and orders
the struct's fields. NDJSON writes one JSON value per line.

A failing row source, or a record the schema cannot encode, ends the response
body while the client reads it. The status and headers are already sent, so the
failure cannot become another response; filter or transform the rows before
calling the method when a failure must become an error response.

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
import { Module } from "@efkit/core";
import { OnHttpError, UseHttp } from "@efkit/http";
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
`request`-stage failure uses the **application root**, not the module with the
nearest URL prefix. WebSocket endpoints report their own failures.

The numeric form matches the status of an Effect server error (404 for
`RouteNotFound`, 400/413 for a request parse error, 500 for an internal or
response-write error) or the upstream response attached to an Effect client
error. `@OnHttpError()` also matches client errors without a response and
Effect's `ServeError`. A plain `{ status: 404 }` matches neither form.

Handlers register only in `errorHandlers`, and the first listed match runs: put
`@OnHttpError(404)` before `@OnHttpError()`, then `@OnError()` for `Error`
values, and an unmarked handler last as the catch-all. The error handler receives an `EventErrorContext` with
`input`, the original `cause`, `step`, and `event` (its `type` names the `http` namespace).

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
@UseModule(HttpModule.configure({ routes: MyRoutes }))
```

`MyRoutes` must be a registered service visible to `HttpModule` (for example,
provided by a global module), with
`register(router: HttpRouter.HttpRouter): Effect.Effect<void>`. Register manual
routes at most once. They may coexist with decorated routes, but must not claim
the same method/path; Effect's router validates route conflicts when registering.
Manual routes specify their own paths and are not prefixed by `server`.
