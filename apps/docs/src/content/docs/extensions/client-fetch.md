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

The command writes `src/generated/paths.ts` by default. Import `Paths` and
use it when creating the client definition for `UseClient`:

```ts
import { UseClient } from "@efkit/client";
import { fetchApi, type FetchApi } from "@efkit/client-fetch";
import { createToken, Module } from "@efkit/core";
import type { Paths } from "./generated/paths.js";

const OrdersApi = createToken<FetchApi<Paths>>("orders-api");

@Module()
@UseClient({
  token: OrdersApi,
  client: fetchApi<Paths>({ baseUrl: "https://api.example.com" }),
})
class OrdersClientModule {}
```

The generated types check paths, parameters, and JSON request bodies at
compile time and type the declared responses. They do not validate responses
at runtime. For a custom build script, call
[`generateApiPaths`](/api/client-fetch/functions/generateapipaths/) with a
parsed OpenAPI document.

See the [`@efkit/client-fetch` reference](/api/client-fetch/).
