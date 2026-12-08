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

The following steps use the workspace's gRPC and tRPC examples. Install the
development workspace dependencies first.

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
[tRPC OpenAPI description](/artifacts/trpc/) for this documentation version.

## Review skipped registrations

Schema generation inspects declarations without acquiring application
services. When registration options read injected dependencies, the command
reports that the registration was skipped. Its dynamically configured
handlers or server paths cannot contribute to the output. Use static options
when the artifact needs those declarations.

## Serve an AsyncAPI document

Install the documentation endpoint and schema generator alongside the HTTP and
messaging packages used by the application:

```sh
pnpm add @efkit/docs-asyncapi @efkit/schema-cli @efkit/schema @efkit/http @efkit/messaging @efkit/client @efkit/events @efkit/cli @efkit/core effect
```

Register the endpoint on a module with access to your messaging declarations:

```ts
import { Module, UseModule } from "@efkit/core";
import { UseAsyncApi } from "@efkit/docs-asyncapi";
import { OrdersModule } from "./orders.module.js";

@Module()
@UseModule(OrdersModule)
@UseAsyncApi("/asyncapi")
class AppModule {}
```

The HTTP handler serves `/asyncapi` (or `/asyncapi.json` when no path is
provided), independently of the declaring module's HTTP server prefix. It includes all
messaging declarations. For a selected module or custom adapter, use
`UseApiDocument` from `@efkit/schema/extension` with `asyncApiAdapter` and an optional
`module` or `path`. Generation uses
the running application's composition snapshot; successful documents are cached
per application, adapter and selected module. Protect the route with HTTP
middleware when its schema information is not public. The document module owns
its route: configure its middleware with `UseApiDocument` or use application-wide
middleware; middleware on the declaring module's `UseHttp` does not apply. Make
providers needed by endpoint middleware or error handlers visible to the document
module, for example through a module imported with `{ shared: true }`.
The generator uses `@UseMessaging` declarations; adapter definition channels
are associated with each declared handler, while registrations without
channels use the event name as the address. Verify the document against the
transport configuration.

See the [`UseAsyncApi` reference](/api/docs-asyncapi/functions/useasyncapi/) and
the [`asyncApiAdapter` reference](/api/schema-cli--asyncapi/variables/asyncapiadapter/).

For HTTP routes, `UseOpenApi("/docs")` from `@efkit/docs-openapi` serves the
OpenAPI document at `/docs`, independently of the module's HTTP server prefix. Use
`UseApiDocument({ adapter: openApiAdapter })` with `openApiAdapter` from
`@efkit/schema-cli/openapi` when selecting a module or configuring endpoint
middleware.

For command options and formats, see the
[schema CLI README](https://github.com/efkit-ts/efkit/tree/main/packages/schema-cli)
and the [`UseSchemaCli` reference](/api/schema-cli/functions/useschemacli/).
