---
title: Schemas and validation
description: Describe payloads and validate data with Effect Schema.
---

`@efkit/schema` provides model and metadata helpers over Effect Schema.
`Model` is Effect's `Schema.Class`. The decorators in `@efkit/schema/http`
and `@efkit/schema/trpc` accept native Effect schemas. In `@efkit/schema/grpc`,
`@Payload` and `@Response` take protobuf message declarations from
`defineMessage` in `@efkit/rpc-grpc`.

Define a model once and export a JSON Schema document from it:

```ts
import { Model, toJsonSchema } from "@efkit/schema";
import { Schema } from "effect";

class GreetingBody extends Model<GreetingBody>("GreetingBody")({
  name: Schema.NonEmptyString,
}) {}

const { schema, definitions } = toJsonSchema(GreetingBody);
```

The [first HTTP route](/get-started/first-http/) defines a body model and
uses `@Payload` to validate it before the handler runs. An invalid body returns
`400` in that example. The [HTTP guide](/capabilities/http/#request-payloads)
also covers path, query, header, and
[multipart file uploads](/capabilities/http/#file-uploads).
The [gRPC greeter](https://github.com/efkit-ts/efkit/tree/main/apps/example-grpc)
declares request and response messages.

`toJsonSchema` returns a document with a schema and shared definitions.
Effect remains the validation authority when a constraint cannot be expressed
exactly in JSON Schema. `@efkit/schema-cli` generates protocol artifacts from
application declarations; it does not generate package API references.

See the [`@efkit/schema` reference](/api/schema/), the
[`@efkit/schema/http` reference](/api/schema--http/), the
[`@efkit/schema/trpc` reference](/api/schema--trpc/), and
[schema generation](/tooling/schema-generation/).
