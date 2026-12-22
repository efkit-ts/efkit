# @efkit/utils

[![npm](https://img.shields.io/npm/v/@efkit/utils/alpha)](https://www.npmjs.com/package/@efkit/utils)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/core/utils)

Portable typed token, decorator, string and API request utilities.

Dependency restrictions and maintenance rules are in [AGENTS.md](./AGENTS.md).

```ts
import { createToken, applyDecorators } from "@efkit/utils";

const Name = createToken<string>("Name");
```

- `createToken<T>` creates a typed symbol usable with core injection, metadata
  and lifecycle stores without casts.
- `applyDecorators` composes standard class/method decorators in the listed order
  and forwards function replacements.
- `resolveDecoratorTarget` normalizes standard and manual class/method decorator
  targets, without invoking property getters.
- `format` interpolates object properties in a string.
- `deepMerge(target, source)` merges `source` over a deep copy of `target`:
  plain objects merge key by key, arrays and other values replace, and
  `undefined` source values leave the target's. Neither input changes.
- `slugify` converts text to a slug using lowercase ASCII words.
- `JsonMessageCodec` encodes JSON as text and strictly decodes UTF-8 bytes.
- `createApi<Paths>` builds relative `ApiRequest` descriptors from an
  OpenAPI-generated `Paths` interface; `isApiRequest` identifies descriptors it
  created without adding properties to them.
- `MessageBytes`, `MessageHeaders` and `MessagingCodec` are the shared
  framework-free message codec contracts.
- Shared types include `Awaitable`, `Class`, `ServiceClass`, `TypedToken`,
  decorator contracts and the API request types.

## API requests

`createApi<Paths>()` returns `get`, `post`, `put`, `patch` and `delete` functions
typed by an OpenAPI-generated `Paths` interface. Each call returns an
`ApiRequest<Success, Failure>` immediately; it performs no fetch, parsing or
validation and needs no Effect or Node runtime.

```ts
import { createApi } from "@efkit/utils";
import type { Paths } from "./generated/paths.js";

const api = createApi<Paths>();

api.get("/orders/{id}", { id: "a b/c" });
// { method: "GET", url: "/orders/a%20b%2Fc" }

api.get("/orders", { status: "open", tag: ["x", "y"] }, { headers: { "x-request-id": "r" } });
// { method: "GET", url: "/orders?status=open&tag=x&tag=y", headers: { "x-request-id": "r" } }

api.post("/orders", undefined, { item: "tea", quantity: 3 });
// { method: "POST", url: "/orders", body: { item: "tea", quantity: 3 } }
```

`params` carries path and query parameters together: `{name}` path placeholders
are filled and URL-encoded, and unused parameters become query values in
OpenAPI's default form style (an array repeats the name). `options` carries
per-call headers. Bodies are carried as plain data; the client owns base URLs,
serialization, response parsing and the runtime `ApiError`.

Types include `ApiRequest`, `ApiOperation`, `ApiMethod`, `ApiCallOptions`,
`PathsWithMethod`, `ApiOperationOf`, `ApiSuccess`, `ApiFailure`, `ApiErrorShape`,
`ApiArguments`, `ApiResult` and `Api`. `ApiErrorShape` is the type-only error
shape (`_tag`, `status`, `body`, `response`); the Effect-aware `ApiError` class
lives in the client packages. `isApiRequest(value)` recognizes descriptors
created by `createApi` so a client can distinguish them from its own raw request
options without storing a marker on the descriptor. The OpenAPI generator stays
with the generator CLI and is not part of this package.

## String formatting

```ts
import { format } from "@efkit/utils";

const entity = { id: 42, customer: { id: "c1" } };
format("Order number: #{id}. Customer: {customer.id}", entity);
// "Order number: #42. Customer: c1"

format("{customer.name}", entity, { missing: "preserve" }); // "{customer.name}"
format("{customer.name}", entity, { missing: "throw" }); // throws
```

Placeholders contain [JMESPath](https://jmespath.org/) expressions. For
example, `{items[0].name}` selects an array element and
`{items[?active].name}` selects matching names. Objects and arrays are
serialized as JSON; scalar values are converted to strings. Missing and nullish
results become empty strings by default. The `missing` option can instead
preserve the placeholder or throw.

Balanced braces delimit expressions, including nested braces and quoted
strings inside an expression. Empty and unmatched braces remain literal.
Invalid expressions and JSON serialization errors are thrown.

## Slugs

```ts
import { slugify } from "@efkit/utils";

slugify("Hôtel Đà Nẵng"); // "hotel-da-nang"
slugify("Order Number 42", "_"); // "order_number_42"
```

`slugify` transliterates Latin letters, removes unsupported characters and
joins lowercase ASCII words with `-` by default. Pass a different separator as
the second argument. The result can be empty, and is not guaranteed to be unique.

Core re-exports module-facing conveniences such as `createToken` and
`applyDecorators`. `SetMetadata` and `GetMetadata` remain in core because they
operate on its definition registry.
