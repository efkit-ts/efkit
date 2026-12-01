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

## Abort control

- **Interruption.** Interrupting a request (`Fiber.interrupt`, `Effect.timeout`, a lost race)
  aborts its `fetch`.
- **Timeout.** `timeout` fails a request that gets no response in time with an `HttpClientError`
  and aborts its `fetch`.
- **Close.** Closing the client's scope (application shutdown) aborts every request still waiting
  for its response, and later requests are interrupted without calling `fetch`.

Response bodies are read by the caller, after the response arrives, so none of these cover them.
Bound a body read with `Effect.timeout` or interruption.
