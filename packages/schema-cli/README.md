# @effex/schema-cli

Add the command to a separate CLI application:

```ts
import { Module } from "@effex/core";
import { UseSchemaCli } from "@effex/schema-cli";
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

The command inspects declarations without booting the target app. Registrations
whose options require injected dependencies are skipped and reported. Such
registrations cannot contribute their dynamically configured handlers or
server paths; use static declarations when those are needed in output.
