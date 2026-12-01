# @effex/client-fetch

An outbound HTTP client for [`@effex/client`](../client/README.md): Effect's `HttpClient` over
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

## Lifecycle: middleware

With `UseClient({ middleware })` every request runs the client lifecycle from
[`@effex/client`](../client/README.md), like an axios interceptor but on Effex's stages:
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
