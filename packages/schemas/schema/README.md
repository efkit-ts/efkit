# @efkit/schema

[![npm](https://img.shields.io/npm/v/@efkit/schema/alpha)](https://www.npmjs.com/package/@efkit/schema)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/schemas/schema)

`BasePayload` records one payload declaration per handler and rejects duplicates.
`BaseResponse({ model })` records a response; `status` and `contentType` add the
metadata a transport selects it and writes it with.

Native Effect models, decoding, JSON Schema extraction and handler documentation
metadata. Requires Effect 4.2.0.

## Models

`Model` is Effect's `Schema.Class`.
Define fields once; Effect derives the class properties, constructor input,
encoded representation and decoding/encoding requirements.

```ts
import { Model, decode, toJsonSchema } from "@efkit/schema";
import { Effect, Schema } from "effect";

class User extends Model<User>("User")({
  id: Schema.String.annotate({ description: "Stable user identifier" }),
  name: Schema.String.check(Schema.isMinLength(1)),
  nickname: Schema.optionalKey(Schema.String),
}) {}

const user = await Effect.runPromise(decode(User)({ id: "1", name: "Ada" }));
const document = toJsonSchema(User);
const jsonSchema = { ...document.schema, $defs: document.definitions };
```

Decoding returns a real model instance. Nested models, arrays, unions,
constraints, defaults, transformations, annotations and native schema inheritance
remain Effect features. Use `Base.extend<Child>("Child")({...})` for inheritance,
not plain `extends Base`. Native schemas such as `Schema.Struct` and
`Schema.Array(User)` are accepted wherever a model is accepted.

Use `Schema.optionalKey` for a missing object property and `Schema.NullOr` for
an explicit `null`; these are different contracts. Use `Schema.FiniteFromString`
when a string input should decode into a number.

`decode` is `Schema.decodeUnknownEffect`. It preserves the model's inferred
output, services and original `SchemaError`. Compose it in the current Effect;
only application/API boundaries should run that Effect.

## Compiled decoders

`@efkit/schema` enables Effect Schema's lazy JIT compiler for its `decode`/`Model` entry. Transport subpaths (`@efkit/schema/http`, `/ws`, `/messaging`) keep the compiler out of module load and enable it only when a non-`Unknown` schema is decoded; `@efkit/schema/jit` is an explicit eager side-effect entry for transport-only apps that decode Effect schemas directly. Supported schemas without an ahead-of-time decoder compile on first decode; unsupported operations and environments that block dynamic function construction fall back to the interpreter.

For ahead-of-time decoding, generate a self-installing module during the app build from exported schema values with Effect's `SchemaAOTCompiler/Build.build`, then import that generated module first in the app entry, before importing `@efkit/schema/jit` for the JIT fallback. Installed AOT entries take precedence; schemas not covered by the generated module (inline or dynamically constructed schemas) still use the JIT fallback, and unsupported operations use the interpreter. The build helper accepts a `modules` map of lazy module loaders (for example Vite's `import.meta.glob`) and needs the host platform's `FileSystem` and `Path` services; rebuild the generated module whenever a schema or the Effect version changes.

The self-comparison benchmark for interpreter, JIT, AOT and mixed configurations is in [docs/performance/schema.md](../../../docs/performance/schema.md).

## JSON Schema

`toJsonSchema` returns an Effect JSON Schema document with `dialect`, `schema`
and shared `definitions`. References use `#/$defs/...`; include `definitions`
as `$defs` when writing a standalone JSON Schema. The
The `@efkit/schema/generators` OpenAPI generator relocates these
references and definitions into `components.schemas`.

The default is the encoded side of the original model. `{ side: "type" }`
exports its decoded side. Effect's JSON Schema options, including
`onExcessProperty` and `referencePolicy`, are forwarded. Apply an appropriate
excess-property policy during decoding too if a closed contract is required.

The exporter lowers the original representation rather than introducing
Effect's canonical JSON codec, so optional keys retain their original contract.
Built-in schema annotations provide descriptions, titles, examples, formats
and other documentation without manually writing JSON Schema values.

Effect remains the final validation authority. Arbitrary checks and opaque
types cannot always be expressed precisely in JSON Schema; Effect's documented
approximation rules apply. Errors from schema conversion propagate unchanged.

## Operation and response metadata

```ts
import { BaseResponse, Operation } from "@efkit/schema";

@Operation({
  operationId: "getUser",
  summary: "Find a user",
  description: "Returns the user's public profile.",
  tags: ["users"],
})
@BaseResponse({ status: 200, model: User })
class GetUserHandler {
  // Declare the HTTP route and implement handle(context) normally.
}
```

`Operation` documents a handler for every transport. Its metadata holds the
OpenAPI operation fields that do not define the operation's type: `tags`,
`summary`, `description`, `externalDocs`, `operationId`, `deprecated`,
`security`, `servers` and `x-*` extensions. `@Payload` and `@Response` supply the
type, so `parameters`, `requestBody`, `responses` and `callbacks` are not
accepted. The generators from `@efkit/schema/generators` merge the
metadata into OpenAPI operations, copy `summary` and `description` into AsyncAPI
operations, and keep `operationId` when one is declared. The gRPC proto export
writes `summary` and `description` as the RPC comment, and the
[`@efkit/cli`](../../cli/cli/README.md) help shows `description` or, when absent,
`summary`. `BaseResponse({ model, status, contentType })` declares one response:
`model` is its schema, `status` an integer HTTP status from 100 through 599 and
`contentType` the media type a transport writes it with. The generator describes
these responses as `application/json`. Duplicate operation declarations or
response statuses fail explicitly.

These decorators only describe a handler. They do not validate, encode or
serialize its result, change HTTP status codes or turn failures into responses.

For HTTP response serialization, use `Response(Model, { status, contentType })`
from `@efkit/schema/http`. It combines `BaseResponse` with result-stage
middleware that validates plain handler data against the model and writes it as
JSON with that status. A content type that is not JSON writes a string, bytes or
a byte stream as it is. Native `HttpServerResponse` results pass through
unchanged. On a module, `Response(Model, options)` declares the response that a
capability's generated handler applies.

`@efkit/schema/trpc` declares a tRPC procedure's Effect schemas, and
`@efkit/schema/jsonrpc` a JSON-RPC method's: `Payload(model)` is the input
decoded into `context.payload`, and `Response(model)` encodes the handler's
result. For JSON-RPC, `Payload` takes a struct for by-name params or a tuple
for by-position params.

Documentation consumers read core's definition metadata, including a graph's
revision snapshot, without constructing handlers:

```ts
import { EventModule } from "@efkit/events";
import { HttpModule } from "@efkit/http";
import { schemaMetadata } from "@efkit/schema";

for (const handler of EventModule.getHandlers(graph)) {
  const operation = graph.metadata.get(schemaMetadata.operation, handler);
  const responses = graph.metadata.get(schemaMetadata.responses, handler);
  const payload = HttpModule.getPayload(handler, graph.metadata);
  // Retain native model identities; derive schemas when building the document.
}
const routes = HttpModule.getRoutes(graph);
```

[`@efkit/http`](../../http/http/README.md) owns HTTP request parsing. `@efkit/schema/http`
binds schemas to it. The models and their annotations remain transport-independent.

`@efkit/schema/generators` exports declaration readers and the OpenAPI,
AsyncAPI, protobuf, GraphQL SDL, tRPC OpenAPI, and JSON-RPC OpenRPC generators.
`@efkit/schema/generators/documents` loads only the HTTP and messaging
generators; `@efkit/schema/generators/rpc` loads the RPC generators.
[`@efkit/schema-cli`](../../extensions/schema-cli/README.md) writes their output without
acquiring providers or opening listeners.
