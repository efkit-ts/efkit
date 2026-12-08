# @efkit/schema-cli

Add the command to a separate CLI application:

```ts
import { Module } from "@efkit/core";
import { UseSchemaCli } from "@efkit/schema-cli";
import { AppModule } from "./app.js";

@Module()
@UseSchemaCli({ root: AppModule })
class CliApp {}
```

The host provides `CliInvocation` and platform services as shown in the
[gRPC example](../../apps/example-grpc/src/cli.ts).

```sh
node dist/cli.js schema:generate --type openapi --module orders --format yaml
node dist/cli.js schema:generate --type asyncapi
node dist/cli.js schema:generate --type proto
node dist/cli.js schema:generate --type graphql --module orders
```

`--type` is required (`openapi`, `proto`, `asyncapi`, or `graphql`); `--module` defaults
to `all` and matches module class names without case or a `Module` suffix.
`--format` defaults to `json` and accepts `yaml`; proto and GraphQL SDL output
are always text. GraphQL output is derived from Effect schema declarations or
the adapter's prebuilt schema and registered operations. A selected module must have a query root for a valid
standalone GraphQL schema.
Files are written under `schemas/<module>/` by default, or under the `out`
directory passed to `UseSchemaCli`. Unchanged files are not rewritten.

YAML is printed by Effect's `Yaml.stringify` as block-style YAML with two-space
indentation, keys in insertion order and a trailing line break; long lines are
never wrapped. Strings that YAML 1.1 readers take as other types (`on`, `no`,
`yes`, dates, `1_000`), strings that start with `---` or `...` and the merge
key `<<` are double-quoted. Quoted strings use only double quotes, strings containing tabs or
non-printable characters are quoted or escaped, a sequence nested in a
sequence puts each `-` on its own line, negative zero prints as `-0.0`, and a
multi-line string whose lines start or end with spaces prints as a
double-quoted string instead of an indented literal block. A value that cannot
be printed, such as a bigint, a function or a
circular reference, fails with the output path and the cause before any file
in the batch is written.

The command inspects declarations without booting the target app. Registrations
whose options require injected dependencies are skipped and reported. Such
registrations cannot contribute their dynamically configured handlers or
server paths; use static declarations when those are needed in output.

OpenAPI operations use the handler class name as their default `operationId`.
When defaults collide with each other or an explicit ID, the generator
disambiguates the defaults using the final HTTP method and registered path.
An explicit `@Operation` ID is preserved. IDs are assigned across the inspected
graph, so selecting a module does not change its operations' IDs. Applications
must keep explicitly declared IDs unique.

HTTP responses include status-bearing `@BaseResponse` declarations on the route
and on registered error handlers of the route's module and the root module.
At runtime the module's handlers are tried first, then the root's, in
registration order. The document describes their explicitly declared possible
results; it does not infer status codes from error matchers or determine which
handlers can match. Register the error handler and return the corresponding
HTTP response at runtime; `@BaseResponse` only declares its schema.
When several declarations use one status, the generated JSON response schema
uses `anyOf`, ordered by route, module handler, then root handler. Repeated
references to the same schema are included once. A route without a declared
status-bearing response retains a `default` response alongside error responses,
and each error status also permits an unconstrained route response for JSON and
other content types.

OpenAPI query parameters can declare their wire serialization on Effect schema
fields with `annotateKey`. The generator emits the standard parameter `style`
and `explode` fields for query parameters only. Supported styles are `form`,
`spaceDelimited`, `pipeDelimited` and `deepObject`; `explode` is a boolean and
can also be set without an explicit style.

```ts
import { Payload } from "@efkit/schema/http";
import { Schema } from "effect";

const Query = Schema.Struct({
  filter: Schema.optionalKey(Schema.Struct({ role: Schema.String })).annotateKey({
    style: "deepObject",
    explode: true,
  }),
  sort: Schema.optionalKey(Schema.Array(Schema.String)).annotateKey({
    style: "form",
    explode: false,
  }),
});

@Payload({ query: Query })
class FindPeople {
  handle() {}
}
```

These annotations document serialization; they do not change runtime query
decoding. The declared query schema must describe the wire parameters.
