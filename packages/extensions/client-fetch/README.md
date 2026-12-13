# @efkit/client-fetch

[![npm](https://img.shields.io/npm/v/@efkit/client-fetch/alpha)](https://www.npmjs.com/package/@efkit/client-fetch)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/client-fetch)

An outbound HTTP client for [`@efkit/client`](../client/README.md): Effect's `HttpClient` over
`fetch`, with abort control.

```ts
const Api = createToken<HttpClient.HttpClient>("api");

@UseClient({
  token: Api,
  client: fetchClient({ baseUrl: "https://api.example.com/v1", timeout: "5 seconds" }),
})
class OrdersFeature {}
```

`fetchClient({ baseUrl?, headers?, timeout?, fetch? })` returns a client definition. The facade is
Effect's own `HttpClient` (`effect/http`), so requests, responses, `retryTransient`, `filterStatusOk`
and the rest work as documented there. `baseUrl` is prepended to request URLs, `headers` are sent
with every request and a request's own headers override them, and `fetch` replaces the global one.

## Typed by a `Paths` interface

`fetchApi<Paths>(options)` is the strictly typed form of the same client. `Paths` is a plain interface
that describes every endpoint, and the client reads everything from it:

```ts
interface Paths {
  "/orders": {
    get: {
      request: { query?: { status?: "open" | "shipped"; tag?: string[] } };
      responses: { "200": Order[] };
    };
    post: { request: { body: NewOrder }; responses: { "201": Order; "422": Problem } };
  };
  "/orders/{id}": {
    get: { request: { path: { id: string } }; responses: { "200": Order; "404": Problem } };
    patch: { request: { path: { id: string }; body?: OrderPatch }; responses: { "200": Order } };
    delete: { request: { path: { id: string } }; responses: { "204": undefined } };
  };
}
```

Each method holds `request` (`path`, `query`, `headers`, `body`, each present only when the operation has
it, and optional when the call may leave it out) and `responses` (a status mapped to its JSON body).
The calls then complete as you type:

```ts
const Orders = createToken<FetchApi<Paths>>("orders-api");

@UseClient({ token: Orders, client: fetchApi<Paths>({ baseUrl: "https://api.example.com" }) })
class OrdersFeature {}

orders.                                    // get, post, put, patch, delete
orders.get(                                // "/orders" | "/orders/{id}": only paths that declare get
orders.get("/orders/{id}", { id: "42" })   // params: path and query together, typed
await orders.post("/orders", undefined, { item: "tea", quantity: 2 })   // params, then body
orders.get("/orders", { status: "open", tag: ["a", "b"] }, { headers: { "x-request-id": id } })
```

The arguments are `(path, params, body?, options?)` for `post`, `put` and `patch`, and
`(path, params, options?)` for `get` and `delete`. `params` is the path and query parameters in one
object (`{ id }`, `{ status }`, `{ id, expand }`); `options` is `{ headers }`. Each is required exactly
when the operation requires it (a required path parameter, a required body), so a call with nothing
required needs only the path. The result is the body of the declared 2xx responses (`undefined` for a
`204`). A declared non-2xx response fails with an `ApiError` carrying its `status` and its typed
`body`, so `Effect.catchTag("ApiError", ...)` narrows on `status` (`404` gives `Problem`); transport
failures stay `HttpClientError`. An undeclared path or method, a missing or mistyped parameter or a
wrong body does not compile. `get`, `post`, `put`, `patch` and `delete` are the supported methods.

The path template is expanded with each value URL-encoded, and the params the template does not use
become the query: OpenAPI's default `form` style, where an array repeats the name. Bodies are
`application/json`. The types are trusted, as with any generated client: nothing validates the
response at runtime, so add a `result` middleware with an Effect `Schema` where the server is not
trusted. `fetchApi` takes the same options as `fetchClient`, runs the same lifecycle and auth
middleware, and `api.http` is the underlying `HttpClient` for a request `Paths` does not describe.

`Paths` is optional. `fetchApi()` and `FetchApi` with no type argument give the same client untyped:
any path, params as a loose object, any JSON body, and an `unknown` result (errors are still
`ApiError`). Add the interface later and the same calls become checked.

### `ApiError`

Every non-2xx response fails the call with an `ApiError`, a schema-backed tagged error
(`Schema.TaggedError`) with one shape whether or not `Paths` is given:

- `new ApiError({ status, body, response })` is the constructor. `status` is a `number`, `body` is the
  parsed JSON body or `undefined` when there is none, and `response` is the live `HttpClientResponse`
  the client returned, the same object, identified by `HttpClientResponse.TypeId`; it is not a JSON
  response DTO. Construction validates these three and throws on anything else.
- `_tag` is `"ApiError"`, `instanceof ApiError` holds, and an instance is yieldable in `Effect.gen`
  (`yield* error`).
- With `Paths`, the failure type narrows `status` and `body` to each declared response, so
  `Effect.catchTag("ApiError", ...)` branches on `status` and reads the matching body type. Without
  `Paths`, `status` is `number` and `body` is `unknown`.

```ts
Effect.gen(function* () {
  const missing = yield* api.get("/orders/{id}", { id: "42" }).pipe(
    Effect.catchTag("ApiError", (error) =>
      // `error.body` is `Problem` once `status` is 404.
      error.status === 404 ? Effect.succeed(error.body.title) : Effect.fail(error),
    ),
  );
});
```

### Generate `Paths` from an OpenAPI document

`generateApiPaths(document)` writes `Paths` and one type per `components.schemas` entry from an
OpenAPI 3.0 or 3.1 document, already parsed from JSON:

```ts
import { generateApiPaths } from "@efkit/client-fetch";
import { readFileSync, writeFileSync } from "node:fs";

const document = JSON.parse(readFileSync("swagger.json", "utf8"));
writeFileSync("src/generated/paths.ts", generateApiPaths(document));
```

It resolves `$ref` for schemas, parameters, request bodies and responses, merges path-level and
operation-level parameters (the operation wins), and turns `required` into optional keys, `enum` and
`const` into literals, `oneOf` and `anyOf` into unions, `allOf` into intersections, `nullable` and
type arrays into `| null`, and `additionalProperties` into an index signature. It describes only
`application/json` bodies and the five methods; `cookie` parameters, other media types and
`head`, `options` and `trace` are skipped. The output is a plain TypeScript file with no runtime, so
format it with your formatter. A YAML document needs converting to JSON first.

## Lifecycle: middleware

With `UseClient({ middleware })` every request runs the client lifecycle from
[`@efkit/client`](../client/README.md), like an axios interceptor but on Efkit's stages:
`auth -> envelope -> fetch -> result`. A middleware hooks a stage and rewrites `context.request`
before the fetch, or `context.result` after it:

```ts
@Middleware()
class Bearer {
  @OnStage(ClientLifecycle, "auth")
  auth(context: ClientCallContext<HttpClientRequest.HttpClientRequest>) {
    context.request = HttpClientRequest.bearerToken(context.request, "token");
  }
}

@UseClient({ token: Api, client: fetchClient({ baseUrl }), middleware: [Bearer] })
```

A stage that throws or fails stops the request before the fetch and the caller gets that failure.

## Authentication

Three middleware cover the three ways a client gets a credential. Each hooks the `auth` stage, takes
its settings as `parameters`, and sends `Authorization` (or the API key) on every request.

| Middleware                    | The credential comes from                             | Schemes                        |
| ----------------------------- | ----------------------------------------------------- | ------------------------------ |
| `StaticAuthMiddleware`        | the options, known up front                           | bearer, basic, API key         |
| `TokenEndpointAuthMiddleware` | an OAuth 2 token endpoint you name                    | access token as a bearer token |
| `OidcAuthMiddleware`          | the token endpoint in the issuer's discovery document | access token as a bearer token |

```ts
@UseClient({
  token: Api,
  client: fetchClient({ baseUrl: "https://api.example.com" }),
  middleware: [
    // 1. a credential you already have
    { middleware: StaticAuthMiddleware, parameters: { scheme: "bearer", token: apiToken } },
    // 2. an OAuth 2 token endpoint
    // { middleware: TokenEndpointAuthMiddleware,
    //   parameters: { tokenUrl, clientId, clientSecret, scope: ["read"] } },
    // 3. OpenID Connect: discover the token endpoint from the issuer
    // { middleware: OidcAuthMiddleware, parameters: { issuer, clientId, clientSecret } },
  ],
})
class OrdersFeature {}
```

**Static.** `{ scheme: "bearer", token }` takes a string, a `Redacted`, or an Effect that reads the
token each time. `{ scheme: "basic", username, password }`, and
`{ scheme: "api-key", value, name?, in? }` for a header (default `x-api-key`) or `in: "query"`.

**Token endpoint and OIDC.** The access token is requested with `client_credentials`, or with
`refresh_token` when you already hold a refresh token (`grant: "refresh_token", refreshToken`). It is
cached until `expirySkew` (30 seconds) before `expires_in`, concurrent requests share one token
request, a rotated refresh token is kept, and a `401` from the API drops the cached token so the next
request gets a fresh one. A token with no `expires_in` is not cached. The client secret goes in
HTTP Basic (the default) or in the form body with `clientAuth: "post"`. `scope`, `audience` and
`params` add token request parameters. OIDC fetches
`{issuer}/.well-known/openid-configuration` once (`discoveryTtl`, default one hour), checks the
`issuer`, and uses the advertised `token_endpoint` and a supported client authentication.

**Not supported, on purpose:** the password and implicit grants (deprecated), `private_key_jwt` and
other non-secret client authentication, DPoP and other non-bearer token types, and digest. The
authorization code flow needs a user in the loop, so it does not belong in a client middleware. Pass
`fetch` in the parameters to route the token and discovery requests through your own `fetch`.

Authentication state is cached per `parameters` object, so declare it once and reuse it.

## Abort control

- **Interruption.** Interrupting a request (`Fiber.interrupt`, `Effect.timeout`, a lost race)
  aborts its `fetch`.
- **Timeout.** `timeout` fails a request that gets no response in time with an `HttpClientError`
  and aborts its `fetch`.
- **Close.** Closing the client's scope (application shutdown) aborts every request still waiting
  for its response, and later requests are interrupted without calling `fetch`.

Response bodies are read by the caller, after the response arrives, so none of these cover them.
Bound a body read with `Effect.timeout` or interruption.
