# @effex/schema

`BasePayload` records one payload declaration per handler and rejects duplicates.
`BaseResponse(model)` records a protocol-neutral response; HTTP can instead use
`BaseResponse(status, model)` for status-specific responses.

Native Effect models, decoding, JSON Schema extraction and handler documentation
metadata. Requires Effect 4.2.0. This package does not create an application,
register models as services or generate an OpenAPI document.

## Models

`Model` is Effect's `Schema.Class`, not a decorator or a separate schema engine.
Define fields once; Effect derives the class properties, constructor input,
encoded representation and decoding/encoding requirements.

```ts
import { Model, decode, toJsonSchema } from "@effex/schema";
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
an explicit `null`; these are different contracts. No global limit settings or
implicit coercions are installed. For example, use `Schema.FiniteFromString`
when a string input should decode into a number.

`decode` is `Schema.decodeUnknownEffect`. It preserves the model's inferred
output, services and original `SchemaError`. Compose it in the current Effect;
only application/API boundaries should run that Effect.

## JSON Schema

`toJsonSchema` returns an Effect JSON Schema document with `dialect`, `schema`
and shared `definitions`. References use `#/$defs/...`; include `definitions`
as `$defs` when writing a standalone JSON Schema. A future OpenAPI generator
can relocate these references and definitions into `components.schemas`.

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
import { Operation, Response } from "@effex/schema";

@Operation({
  operationId: "getUser",
  summary: "Find a user",
  tags: ["users"],
  security: [{ bearerAuth: [] }],
})
@Response(200, { model: User, description: "The user" })
@Response(404, { description: "User not found" })
class GetUserHandler {
  // Declare the HTTP route and implement handle(context) normally.
}
```

`Operation` stores partial OpenAPI 3.1 operation values and `x-*` extensions.
These are overrides for a future document generator; no merging or document
generation happens now. `Response` declares a status, required description and
optional native model/media type. Modeled responses default to
`application/json`. Status ranges such as `"2XX"` and `"default"` are supported.
Duplicate operation declarations or response statuses fail explicitly.

These decorators only describe a handler. They do not validate, encode or
serialize its result, change HTTP status codes or turn failures into responses.
There is no global registry and importing a decorated class does not register it.

Documentation consumers read core's definition metadata, including a graph's
revision snapshot, without constructing handlers:

```ts
import { EventModule } from "@effex/events";
import { HttpModule } from "@effex/http";
import { schemaMetadata } from "@effex/schema";

for (const handler of EventModule.getHandlers(graph)) {
  const operation = graph.metadata.get(schemaMetadata.operation, handler);
  const responses = graph.metadata.get(schemaMetadata.responses, handler);
  const payload = HttpModule.getPayload(handler, graph.metadata);
  // Retain native model identities; derive schemas when building the document.
}
const routes = HttpModule.getRoutes(graph);
```

HTTP request bindings are owned by [`@effex/http`](../http/README.md), not by the
schema package. The models and their annotations remain transport-independent.

[`@effex/schema-cli`](../schema-cli/README.md) generates schemas from declarations
without acquiring providers or opening listeners.
