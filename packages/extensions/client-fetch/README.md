# @efkit/client-fetch

[![npm](https://img.shields.io/npm/v/@efkit/client-fetch/alpha)](https://www.npmjs.com/package/@efkit/client-fetch)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/client-fetch)

An outbound HTTP client for [`@efkit/client`](../client/README.md): Effect's `HttpClient` over
`fetch`, with abort control, a raw `request` helper and generic typed requests over `ApiRequest`
descriptors from [`@efkit/utils`](../../core/utils/README.md).

```ts
const Api = createToken<FetchClient>("api");

@UseClient({
  token: Api,
  client: fetchClient({ baseUrl: "https://api.example.com/v1", timeout: "5 seconds" }),
})
class OrdersFeature {}
```

`fetchClient({ baseUrl?, headers?, timeout?, fetch? })` returns a client definition whose facade
extends Effect's `HttpClient` (`effect/http`), so requests, responses, `retryTransient`,
`filterStatusOk` and the rest work as documented there. `baseUrl` is prepended to relative request
URLs and absolute URLs are left unchanged. `headers` are sent with every request and a request's own
headers override them; `fetch` replaces the global one.

## Raw requests

`client.request({ method, url, headers?, query?, body? })` builds an `HttpClientRequest`, executes it
through the client (so `UseClient` middleware and the configured base URL, headers and timeout apply)
and returns the raw `HttpClientResponse` without parsing JSON or mapping status codes. `query`
accepts Effect `UrlParams` input, `headers` accepts Effect `Headers` input, and `body` is JSON-encoded
unless it is already an `HttpBody`. The raw `get`, `post`, `put`, `patch` and `del` helpers remain
available from Effect's `HttpClient`.

```ts
const response = await Effect.runPromise(
  client.request({
    method: "POST",
    url: "/orders",
    query: { draft: true },
    headers: { "x-request-id": "r-1" },
    body: { item: "tea", quantity: 2 },
  }),
);
const status = response.status;
const body = await Effect.runPromise(response.json);
```

## Typed requests

`createApi<Paths>()` from `@efkit/utils` turns an OpenAPI-generated `Paths` interface into a pure
request builder. Each builder call returns a relative `ApiRequest<Success, Failure>`; `client.request`
executes it, parses the response and returns the parsed data.

```ts
import { createApi } from "@efkit/utils";
import type { Paths } from "./generated/paths.js";

const api = createApi<Paths>();
const Orders = createToken<FetchClient>("orders-api");

@UseClient({ token: Orders, client: fetchClient({ baseUrl: "https://api.example.com" }) })
class OrdersFeature {}

const orders = yield * serviceKey(Orders);
const order = yield * orders.request(api.get("/orders/{id}", { id: "42" }));
const list =
  yield *
  orders.request(
    api.get("/orders", { status: "open", tag: ["a", "b"] }, { headers: { "x-request-id": id } }),
  );
```

The builder arguments are `(path, params, body?, options?)` for `post`, `put` and `patch`, and
`(path, params, options?)` for `get` and `delete`. `params` combines path and query parameters
(`{ id }`, `{ status }`, `{ id, expand }`); `options` carries per-call headers. Path placeholders are
URL-encoded, unused parameters become query values in OpenAPI's default `form` style (arrays repeat
the name), and bodies are carried as plain data and sent as JSON. `createApi` performs no fetch,
parsing or validation and imports no Effect or Node module.

`client.request(apiRequest, { parser? })` executes the descriptor through `client.execute`, so
`UseClient` middleware runs for typed and raw requests alike. Without a parser it parses JSON. A
parser receives the response and returns an Effect; `HttpClientResponse.schemaBodyJson(schema)` is a
ready-made schema parser, and its `SchemaError` joins the typed error union. `204`, `205` and
`content-length: 0` responses return `undefined` without calling the parser. Typed requests return
parsed data only.

A non-2xx response fails with an `ApiError` carrying `status`, the parsed body (or `undefined` when
there is none) and the live `HttpClientResponse`. `ApiFailure` from `@efkit/utils` narrows `status`
and `body` to each declared response, so `Effect.catchTag("ApiError", ...)` branches on `status`
(`404` gives `Problem`); transport failures stay `HttpClientError`. The shared `ApiErrorShape` and
`ApiFailure` types live in `@efkit/utils`; the runtime `ApiError` class stays here.

```ts
const parser = HttpClientResponse.schemaBodyJson(OrderSchema);

const order = yield * orders.request(api.get("/orders/{id}", { id: "42" }), { parser });
const missing =
  yield *
  orders.request(api.get("/orders/{id}", { id: "42" })).pipe(
    Effect.catchTag("ApiError", (error) =>
      // `error.body` is `Problem` once `status` is 404.
      error.status === 404 ? Effect.succeed(error.body.title) : Effect.fail(error),
    ),
  );
```

### `ApiError`

`ApiError` is a schema-backed tagged error (`Schema.TaggedError`):

- `new ApiError({ status, body, response })` is the constructor. `status` is a `number`, `body` is the
  parsed body or `undefined` when there is none, and `response` is the live `HttpClientResponse`
  the client returned, the same object, identified by `HttpClientResponse.TypeId`; it is not a JSON
  response DTO. Construction validates these three and throws on anything else.
- `_tag` is `"ApiError"`, `instanceof ApiError` holds, and an instance is yieldable in `Effect.gen`
  (`yield* error`).
- With a typed `ApiRequest`, the failure type narrows `status` and `body` to each declared response.
  With a raw request, non-2xx responses are returned as `HttpClientResponse`, not `ApiError`.

### Generate `Paths` from an OpenAPI document

Generate `Paths` with the Efkit CLI; the OpenAPI generator lives with the `type:generate` command,
not in this package or in `@efkit/utils`:

```sh
pnpm exec efkit type:generate --type openapi --schema ./openapi.json
```

The command writes `src/generated/paths.ts` by default. It resolves `$ref` for schemas, parameters,
request bodies and responses, merges path-level and operation-level parameters (the operation wins),
and turns `required` into optional keys, `enum` and `const` into literals, `oneOf` and `anyOf` into
unions, `allOf` into intersections, `nullable` and type arrays into `| null`, and
`additionalProperties` into an index signature. It describes only `application/json` bodies and the
five methods; `cookie` parameters, other media types and `head`, `options` and `trace` are skipped.
The output is plain TypeScript with no runtime.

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
