# @efkit/schema-cli

[![npm](https://img.shields.io/npm/v/@efkit/schema-cli/alpha)](https://www.npmjs.com/package/@efkit/schema-cli)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/schema-cli)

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
[gRPC example](../../../examples/example-grpc/src/cli.ts).

```sh
node dist/cli.js schema:generate --type openapi --module orders --format yaml
node dist/cli.js schema:generate --type asyncapi
node dist/cli.js schema:generate --type proto
node dist/cli.js schema:generate --type graphql --module orders
node dist/cli.js schema:generate --type openrpc
```

`--type` is required (`openapi`, `proto`, `asyncapi`, `graphql`, or `openrpc`); `--module` defaults
to `all` and matches module class names without case or a `Module` suffix.
`--format` defaults to `json` and accepts `yaml`; proto and GraphQL SDL output
are always text. GraphQL output is derived from Effect schema declarations or
the adapter's prebuilt schema and registered operations, without starting a
server. Yoga SDL includes registered subscriptions. Adapters without
subscription capability reject them. A full export rejects unbound root fields
in a prebuilt schema. A module-filtered export includes only that module's
operations, omits unused roots and types, and needs a query root to produce a
valid standalone GraphQL schema.
Files are written under `schemas/<module>/` by default, or under the `out`
directory passed to `UseSchemaCli`. Unchanged files are not rewritten.

The command is a file-writing shell over the generators exported by
`@efkit/schema/generators`.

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

`httpOpenApiAdapter` from `@efkit/schema/generators/documents` generates
OpenAPI from a composition snapshot. The `@efkit/schema-cli/openapi` and
`@efkit/schema-cli/asyncapi` entrypoints re-export their declaration readers
and converters. [`@efkit/apidocs`](../apidocs/README.md) calls the shared
generators directly to serve JSON documents over HTTP.
