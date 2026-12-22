---
title: HTTP client
description: Call HTTP APIs with Effect clients and OpenAPI types.
---

`@efkit/client-fetch` supplies an unopinionated outbound HTTP client over
Effect's `HttpClient`. `fetchClient` exposes the raw transport and `request`
helpers; typed requests use `createApi<Paths>` from `@efkit/utils` and
`client.request(apiRequest, { parser? })`. Run the
[HTTP client example](/guides/http-client/) without an external server.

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
import { fetchClient, type FetchClient } from "@efkit/client-fetch";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { createApi } from "@efkit/utils";
import type { Paths } from "./generated/paths.js";

const api = createApi<Paths>();
const OrdersApi = createToken<FetchClient>("orders-api");

class Orders {
  *read(id: string) {
    const client = yield* serviceKey(OrdersApi);
    return yield* client.request(api.get("/orders/{id}", { id }));
  }
}

@Module()
@UseClient({
  token: OrdersApi,
  client: fetchClient({ baseUrl: "https://api.example.com", timeout: "5 seconds" }),
})
@UseLayer(Orders)
class OrdersClientModule {}
```

The builder's second argument combines path and query parameters in one
object. `post`, `put`, and `patch` take the JSON body after that argument;
pass `undefined` for the parameter slot when the operation has none. Typed
requests yield the declared success body, or `undefined` for a `204`, `205`
or `content-length: 0` response. Without a parser the client parses JSON; pass
`{ parser: HttpClientResponse.schemaBodyJson(OrderSchema) }` to validate at
runtime, and its schema error joins the typed error union. A non-2xx response
fails with `ApiError`; for declared error responses, `status` narrows the type
of `body`. Transport errors remain `HttpClientError`.

## Use the raw client

Register `fetchClient` when you need Effect's `HttpClient` API or the raw
`request` helper directly. For example, use a bearer credential from
application settings:

```ts
import { UseClient } from "@efkit/client";
import { fetchClient, StaticAuthMiddleware, type FetchClient } from "@efkit/client-fetch";
import { createToken, Module } from "@efkit/core";
import { Effect } from "effect";

const Api = createToken<FetchClient>("billing-api");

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

const client = await Effect.runPromise(/* inject Api */);
const response = await Effect.runPromise(
  client.request({
    method: "POST",
    url: "/invoices",
    query: { draft: true },
    body: { amount: 10 },
  }),
);
const raw = await Effect.runPromise(response.json);
```

Raw `request({ method, url, headers?, query?, body? })` returns the
`HttpClientResponse` without parsing or status mapping. `get`, `post`, `put`,
`patch` and `del` remain Effect's raw `HttpClient` helpers. `baseUrl` applies
only to relative URLs; absolute URLs are left unchanged. Use
`TokenEndpointAuthMiddleware` for a configured OAuth token endpoint, or
`OidcAuthMiddleware` to discover the endpoint from an issuer. Closing the
client scope aborts pending requests that are waiting for a response. To bound
reading a response body, apply a timeout to that read separately.

See the [`@efkit/client-fetch` reference](/api/client-fetch/) and the
[`createApi` reference](/api/utils/functions/createapi/).
