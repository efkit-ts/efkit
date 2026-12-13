# @efkit/utils

[![npm](https://img.shields.io/npm/v/@efkit/utils/alpha)](https://www.npmjs.com/package/@efkit/utils)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/core/utils)

Portable typed token, decorator and string utilities.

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
- `MessageBytes`, `MessageHeaders` and `MessagingCodec` are the shared
  framework-free message codec contracts.
- Shared types include `Awaitable`, `Class`, `ServiceClass`, `TypedToken` and
  decorator contracts.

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
