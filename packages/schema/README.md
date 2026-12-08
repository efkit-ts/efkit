# @efkit/schema

`BasePayload` records one payload declaration per handler and rejects duplicates.
`BaseResponse(model)` records a protocol-neutral response; HTTP can instead use
`BaseResponse(status, model)` for status-specific responses.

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

## JSON Schema

`toJsonSchema` returns an Effect JSON Schema document with `dialect`, `schema`
and shared `definitions`. References use `#/$defs/...`; include `definitions`
as `$defs` when writing a standalone JSON Schema. The
[`@efkit/schema-cli`](../schema-cli/README.md) OpenAPI generator relocates these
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
@BaseResponse(200, User)
class GetUserHandler {
  // Declare the HTTP route and implement handle(context) normally.
}
```

`Operation` documents a handler for every transport. Its metadata holds the
OpenAPI operation fields that do not define the operation's type: `tags`,
`summary`, `description`, `externalDocs`, `operationId`, `deprecated`,
`security`, `servers` and `x-*` extensions. `@Payload` and `@Response` supply the
type, so `parameters`, `requestBody`, `responses` and `callbacks` are not
accepted. The [`@efkit/schema-cli`](../schema-cli/README.md) generators merge the
metadata into OpenAPI operations, copy `summary` and `description` into AsyncAPI
operations, and keep `operationId` when one is declared. The gRPC proto export
writes `summary` and `description` as the RPC comment, and the
[`@efkit/cli`](../cli/README.md) help shows `description` or, when absent,
`summary`. `BaseResponse(status, model)` declares an integer HTTP
status from 100 through 599 and an Effect schema. The generator describes these
responses as `application/json`, except that 204 responses have no content.
Duplicate operation declarations or response statuses fail explicitly.

These decorators only describe a handler. They do not validate, encode or
serialize its result, change HTTP status codes or turn failures into responses.

For HTTP response serialization, use `Response(status, model)` from
`@efkit/schema/http`. It combines `BaseResponse` with result-stage middleware
that validates plain handler data and creates a JSON response with that status.
Native `HttpServerResponse` results pass through unchanged.
When response-stage middleware builds a different wire shape, pass
`Response(status, wireModel, { result: intermediateModel })`. The intermediate
model is used at the result stage; only the wire model is declared in OpenAPI.

`@efkit/schema/trpc` declares a tRPC procedure's Effect schemas:
`Payload(model)` is the input decoded into `context.payload`, and
`Response(model)` encodes the handler's result.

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

[`@efkit/http`](../http/README.md) owns HTTP request parsing. `@efkit/schema/http`
binds schemas to it. The models and their annotations remain transport-independent.

[`@efkit/schema-cli`](../schema-cli/README.md) generates schemas from declarations
without acquiring providers or opening listeners.
