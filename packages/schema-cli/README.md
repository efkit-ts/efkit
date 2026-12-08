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

`openApiAdapter` from `@efkit/schema-cli/openapi` exposes the same HTTP
generator for a composition snapshot. `httpOpenApiAdapter` is an alias.
[`@efkit/docs-openapi`](../docs-openapi/README.md) wires it for serving.

`asyncApiAdapter` from `@efkit/schema-cli/asyncapi` exposes the same messaging
AsyncAPI generator for use with
[`@efkit/docs-asyncapi`](../docs-asyncapi/README.md).
The generator reads `@UseMessaging` declarations and their `@OnMessage`
handlers. For an adapter definition with channels, each handler is associated
with each declared channel. Otherwise, the event name is used as the channel
address. Verify the generated addresses and handler associations against the
transport configuration.
