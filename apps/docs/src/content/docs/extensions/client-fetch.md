---
title: HTTP client
description: Call HTTP APIs with Effect clients and OpenAPI types.
---

`@efkit/client-fetch` supplies Effect HTTP clients. `fetchClient` exposes
Effect's `HttpClient`; `fetchApi<Paths>` adds request and response types from a
`Paths` interface. Run the [HTTP client example](/guides/http-client/)
without an external server.

## Generate types from OpenAPI

In a project created with the [Efkit CLI](/tooling/scaffolding/), generate
`Paths` from an OpenAPI 3.0 or 3.1 document in JSON or YAML:

```sh
pnpm exec efkit type:generate --type openapi --schema ./openapi.json
```

The command writes `src/generated/paths.ts` by default. With a description
for `GET /orders/{id}`, register the client and inject it into a service:

```ts
import { UseClient } from "@efkit/client";
import { fetchApi, type FetchApi } from "@efkit/client-fetch";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import type { Paths } from "./generated/paths.js";

const OrdersApi = createToken<FetchApi<Paths>>("orders-api");

class Orders {
  *read(id: string) {
    const api = yield* serviceKey(OrdersApi);
    return yield* api.get("/orders/{id}", { id });
  }
}

@Module()
@UseClient({
  token: OrdersApi,
  client: fetchApi<Paths>({ baseUrl: "https://api.example.com", timeout: "5 seconds" }),
})
@UseLayer(Orders)
class OrdersClientModule {}
```

The second argument combines path and query parameters in one object.
`post`, `put`, and `patch` take the JSON body after that argument; pass
`undefined` for the parameter slot when the operation has none. Typed calls
yield the declared success body, or `undefined` for a `204`. A non-2xx
response fails with `ApiError`; for declared error responses, `status` narrows
the type of `body`. Transport errors remain `HttpClientError`.

The generated types check the call at compile time. Add a schema check to
validate an external server's response at runtime. For a custom build script, call
[`generateApiPaths`](/api/client-fetch/functions/generateapipaths/) with a
parsed OpenAPI document.

## Use the native HTTP client

Register `fetchClient` when you need Effect's `HttpClient` API directly. For
example, use a bearer credential from application settings:

```ts
import type { HttpClient } from "effect/http";
import { UseClient } from "@efkit/client";
import { fetchClient, StaticAuthMiddleware } from "@efkit/client-fetch";
import { createToken, Module } from "@efkit/core";

const Api = createToken<HttpClient.HttpClient>("billing-api");

function billingModule(accessToken: string) {
  @Module()
  @UseClient({
    token: Api,
    client: fetchClient({ baseUrl: "https://billing.example.com", timeout: "5 seconds" }),
    middleware: [
      { middleware: StaticAuthMiddleware, parameters: { scheme: "bearer", token: accessToken } },
    ],
  })
  class BillingModule {}
  return BillingModule;
}
```

The same middleware works with `fetchApi`. Use `TokenEndpointAuthMiddleware`
for a configured OAuth token endpoint, or `OidcAuthMiddleware` to discover
the endpoint from an issuer. Closing the client scope aborts pending requests
that are waiting for a response. To bound reading a response body, apply a
timeout to that read separately.

See the [`@efkit/client-fetch` reference](/api/client-fetch/).
