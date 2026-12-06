---
title: Generate schemas
description: Generate protocol documents from application declarations.
---

`@efkit/schema-cli` generates application protocol artifacts without starting
the target application. To generate client types from an existing document,
use [`type:generate`](/tooling/scaffolding/#generate-client-types).

## Generate documents in your project

Apps created with the [Efkit CLI](/tooling/scaffolding/) include a schema
entrypoint. For an app with HTTP or tRPC routes, run:

```sh
pnpm build
node dist/cli.js schema:generate --type openapi
```

Choose `--type openapi`, `proto`, `asyncapi`, or `graphql` to match the
declarations in the app. `--module` defaults to `all`; pass a module name to
scope the output. `--format yaml` changes JSON documents to YAML. Protobuf
and GraphQL SDL are written as text. Output goes under `schemas/<module>/`
unless you configure `out` in `UseSchemaCli`.

The following steps use the workspace's gRPC and tRPC examples. Efkit packages
are not published yet. Install the development workspace dependencies first.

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
node "$efkit_source/apps/example-grpc/dist/cli.js" schema:generate --type proto --module all
node "$efkit_source/apps/example-protocols/dist/cli.js" schema:generate --type openapi --module all
```

The commands write `schemas/all/greeter.v1.proto`,
`schemas/all/http.openapi.json`, and `schemas/all/trpc.openapi.json`. The
gRPC document declares `Greeter.SayHello`. The tRPC document describes the
`/hello` query.

The site also contains the generated [gRPC protocol](/artifacts/greeter/) and
[tRPC OpenAPI description](/artifacts/trpc/) for this development snapshot.

## Review skipped registrations

Schema generation inspects declarations without acquiring application
services. When registration options read injected dependencies, the command
reports that the registration was skipped. Its dynamically configured
handlers or server paths cannot contribute to the output. Use static options
when the artifact needs those declarations.

For command options and formats, see the
[schema CLI README](https://github.com/efkit-ts/efkit/tree/main/packages/schema-cli)
and the [`UseSchemaCli` reference](/api/schema-cli/functions/useschemacli/).
