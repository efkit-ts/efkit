---
title: Generate schemas
description: Add protocol document generation from application declarations.
---

`@efkit/schema-cli` generates application protocol artifacts without starting
the target application. To generate client types from an existing document,
use [`type:generate`](/tooling/scaffolding/#generate-client-types).

## Generate documents in your project

Apps created with the [Efkit CLI](/tooling/scaffolding/) include a schema
entrypoint. For an existing Node app, install `@efkit/schema-cli` and
`@efkit/cli`, then build a separate `src/cli.ts` entrypoint:

```ts
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { Module } from "@efkit/core";
import { UseSchemaCli } from "@efkit/schema-cli";
import { Effect } from "effect";
import { AppModule } from "./app.js";

@Module()
@UseSchemaCli({ root: AppModule, out: "./schemas" })
class SchemaCommands {}

NodeRuntime.runMain(
  createApplication(SchemaCommands).pipe(
    Effect.provideService(CliInvocation, {
      name: "schema",
      version: "1.0.0",
      args: process.argv.slice(2),
    }),
    Effect.provide(NodeServices.layer),
  ),
);
```

The CLI starts `SchemaCommands` and inspects `AppModule` without starting its
transports. With an `OrdersModule` containing HTTP or tRPC routes, run:

```sh
pnpm build
node dist/cli.js schema:generate --type openapi --module orders --format yaml
```

Choose `--type` to match the declarations:

| Type       | Declarations           | Output                                     |
| ---------- | ---------------------- | ------------------------------------------ |
| `openapi`  | HTTP routes or tRPC    | `http.openapi` or `trpc.openapi` documents |
| `proto`    | gRPC messages and RPCs | `.proto` files                             |
| `asyncapi` | Messaging consumers    | AsyncAPI document                          |
| `graphql`  | GraphQL operations     | GraphQL SDL                                |
| `openrpc`  | JSON-RPC methods       | `jsonrpc.openrpc` document                 |

`--module` defaults to `all`. Names match without case or a `Module` suffix.
JSON documents default to JSON and support `--format yaml`. Protobuf and
GraphQL SDL are always text. Files go under `schemas/<module>/` by default,
or under the directory you supply as `out`; unchanged files are not rewritten.

The following steps use the workspace's gRPC, tRPC and JSON-RPC examples.
Install the development workspace dependencies first.

## Generate the example documents

From the Efkit repository root, build the packages and examples:

```sh
pnpm build
pnpm --filter @efkit/example-grpc --filter @efkit/example-protocols -r build
efkit_source="$PWD"
```

In the same terminal, choose a directory for the generated files:

```sh
mkdir -p "$HOME/efkit-artifacts"
cd "$HOME/efkit-artifacts"
node "$efkit_source/examples/example-grpc/dist/cli.js" schema:generate --type proto --module all
node "$efkit_source/examples/example-protocols/dist/cli.js" schema:generate --type openapi --module all
node "$efkit_source/examples/example-protocols/dist/cli.js" schema:generate --type openrpc --module all
```

The commands write `schemas/all/greeter.v1.proto`,
`schemas/all/http.openapi.json`, `schemas/all/trpc.openapi.json`, and
`schemas/all/jsonrpc.openrpc.json`. The gRPC document declares
`Greeter.SayHello`. The tRPC document describes the `/hello` query. The
JSON-RPC document describes the `hello` method of the `/jsonrpc` endpoint.

The site also contains the generated [gRPC protocol](/artifacts/greeter/),
[tRPC OpenAPI description](/artifacts/trpc/), and
[JSON-RPC OpenRPC description](/artifacts/jsonrpc/) for this documentation version.

## Review skipped registrations

Schema generation inspects declarations without acquiring application
services. When registration options read injected dependencies, the command
reports that the registration was skipped. Its dynamically configured
handlers or server paths cannot contribute to the output. Use static options
when the artifact needs those declarations.

For command options and formats, see the
[schema CLI README](https://github.com/efkit-ts/efkit/tree/main/packages/extensions/schema-cli)
and the [`UseSchemaCli` reference](/api/schema-cli/functions/useschemacli/).
