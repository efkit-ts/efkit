---
title: Schemas and validation
description: Describe payloads and validate data with Effect Schema.
---

`@efkit/schema` provides model and metadata helpers over Effect Schema.
`Model` is Effect's `Schema.Class`. The decorators in `@efkit/schema/http`,
`@efkit/schema/trpc` and `@efkit/schema/jsonrpc` accept native Effect schemas. In `@efkit/schema/grpc`,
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
The [gRPC greeter](https://github.com/efkit-ts/efkit/tree/main/examples/example-grpc)
declares request and response messages.

`toJsonSchema` returns a document with a schema and shared definitions.
Effect remains the validation authority when a constraint cannot be expressed
exactly in JSON Schema. `@efkit/schema-cli` generates protocol artifacts from
application declarations; it does not generate package API references.

See the [`@efkit/schema` reference](/api/schema/), the
[`@efkit/schema/http` reference](/api/schema--http/), the
[`@efkit/schema/trpc` reference](/api/schema--trpc/), the
[`@efkit/schema/jsonrpc` reference](/api/schema--jsonrpc/), and
[schema generation extension](/extensions/schema-generation/).

## Compiled decoders

`@efkit/schema` enables Effect Schema's lazy JIT compiler for `decode` and `Model`.
Transport subpaths (`@efkit/schema/http`, `/ws`, `/messaging`) keep the compiler out
of module load and enable it only when a non-`Unknown` schema is decoded.
`@efkit/schema/jit` is an explicit eager side-effect entry for transport-only apps
that decode Effect schemas directly. Supported schemas without an ahead-of-time
decoder compile on first decode; unsupported operations and environments that block
dynamic function construction fall back to the interpreter.

For ahead-of-time decoding, generate a self-installing module during the app build
from exported schema values with Effect's `SchemaAOTCompiler/Build.build`, then
import it before `@efkit/schema/jit` for the JIT fallback. The build helper accepts
a `modules` map of lazy module loaders, such as Vite's `import.meta.glob`, and needs
the host platform's `FileSystem` and `Path` services. Rebuild the generated module
whenever a schema or the Effect version changes.

## Serve API documents

Install `@efkit/apidocs` and add the decorators to your application root:

```ts
import { UseAsyncApi } from "@efkit/apidocs/asyncapi";
import { UseOpenApi } from "@efkit/apidocs/openapi";
import { Module } from "@efkit/core";

@Module()
@UseOpenApi("/docs/")
@UseAsyncApi("/events/")
class AppModule {}
```

The routes serve JSON for the application's HTTP declarations and messaging
consumers. A route uses the root's HTTP prefix, if configured. Supply a parsed
JSON base as the second argument to keep base-only fields or serve a document
when no declarations exist for that format. Apply authorization to the docs
routes themselves if the documents should not be public.

See the [`@efkit/apidocs` reference](/api/apidocs/), the
[OpenAPI shorthand](/api/apidocs--openapi/), and the
[AsyncAPI shorthand](/api/apidocs--asyncapi/).
