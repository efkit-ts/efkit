# @effex/create

The Effex scaffolder is an Effex CLI application. It has two executables:
`create`, for creating a project, and `effex`, for all four commands. The
package is not published yet.

For local development, build the workspace and this application first:

```sh
pnpm build
pnpm --filter @effex/create build
node apps/effex/dist/create.js demo --runtime node --package-manager pnpm --effex-source "$PWD" --install
cd demo
pnpm exec effex module:add --name user --capability plain --effex-source /path/to/effex
pnpm exec effex feature:add --feature http --module user --effex-source /path/to/effex
```

`--effex-source <directory>` links generated dependencies to a built local
workspace; without it, their version is `latest`. The generated project links
the scaffolder itself from `apps/effex` when this option is supplied.
Pass `--effex-source` again when adding capabilities while packages remain unpublished.
Without `--install`, the command prints the install command instead of running
it. Non-interactive invocations must supply choice flags; a terminal prompts
for missing choices.

## Commands

### `create`

```sh
effex create --name demo --runtime node --package-manager pnpm
```

- `--name` is required; the project is written under the current directory.
- `--cli` creates a CLI-style host with Consola logging.
- `--runtime` selects `node` or `bun`; `--package-manager` selects `pnpm`,
  `npm`, `yarn`, or `bun`.
- `--effex-source <directory>` links a local workspace.
- `--install` runs the selected package manager; `--force` permits overwrites.

Projects use tsdown, Oxlint, Oxfmt, Vitest and the shared Effex config profiles.
Their separate `src/cli.ts` wires `UseSchemaCli` for headless schema generation.
Bun projects bundle Effex packages so Bun does not resolve a linked workspace's
source aliases instead of its built public entrypoints.

### `module:add`

```sh
effex module:add --name orders --capability messaging --adapter kafka
```

`--name` is required. `--capability` accepts `plain`, `http`, `events`,
`messaging`, `rpc`, `client`, `cli`, `health`, `graphql`, or `tasks`. Messaging adapters are
`socketio`, `kafka`, and `custom`; RPC adapters are `grpc`, `trpc`, and
`custom`; client adapters are `fetch`, `grpc`, `kafka`, and `custom`.
GraphQL adapters are `yoga` and `apollo`. Task adapters are `in-process`,
`bullmq`, and `agenda`.
`--adapter` selects the adapter. `--effex-source`, `--install`, and `--force`
have the same meanings as for `create`. A Kafka scaffold uses one adapter for
both consuming and publishing. Custom adapters throw `NotImplemented`.

A tasks scaffold declares one task, its payload schema and a `TaskService`
token. The BullMQ scaffold reads `redisHost` and `redisPort` from the
application settings; the Agenda scaffold creates a `MongoBackend` from
`mongodbUri` and disconnects it when the application stops.

The gRPC client scaffold expects `greeter.proto` and the generated greeter
types. Run `effex type:generate --type protobuf --schema greeter.proto` and
adapt the names to the actual service.

HTTP, health, tRPC and GraphQL scaffolds declare routes but do not choose a server. Supply an
`HttpServer` layer in the application host, as in the
[uWebSockets example](../example-uws/README.md), before starting those modules.

### `feature:add`

```sh
effex feature:add --feature http --module user
```

`--feature` and `--module` are required. The module may be written as `user`,
`user.module`, or `UserModule`. `--adapter`, `--effex-source`, and `--install`
work as above. Existing capabilities, conflicting files and missing anchors
fail explicitly rather than overwriting code. Intentional patches show a diff.

### `type:generate`

```sh
effex type:generate --type openapi --schema ./openapi.yaml
effex type:generate --type protobuf --schema ./greeter.proto
effex type:generate --type graphql --schema ./schema.graphql
effex type:generate --type asyncapi --schema https://example.com/asyncapi.json --header "Authorization: Bearer TOKEN"
```

`--type` and `--schema` are required. `openapi` emits `Paths`, `protobuf`
invokes the project's `proto-loader-gen-types`, `graphql` uses GraphQL Code
Generator for schema types, and `asyncapi` emits payload
types and a `Channels` map. Install `@grpc/proto-loader` in the project for
protobuf. `--out` overrides the default output and `--force` permits
overwrites. AsyncAPI accepts JSON and YAML. An OpenAPI input is one YAML 1.2
document: a `.yaml` file, or a `.json` file because JSON is valid YAML.
Comments, anchors, aliases and merge keys are read; a document stream (several
`---` documents), custom tags and duplicate keys fail. A document that is not
valid YAML or not an OpenAPI document fails with
`<schema> is not valid openapi: <reason>`, which names the source and the
parser's reason without echoing the document body or the `--header` value, and
writes nothing. GraphQL accepts SDL, not endpoint introspection or operation
documents; unmapped custom scalars use `unknown`.

HTTP(S) downloads follow redirects, time out after 30 seconds and are limited
to 10 MiB. `--header "Name: value"` supplies one request header without logging
its value. Downloaded proto files cannot resolve remote imports.

### Scoped command cancellation

Package installs and `type:generate --type protobuf` run external commands in
the scope of the CLI invocation. The install command inherits the terminal and
runs in the project directory. The protobuf tool runs in a temporary scratch
directory, and each of its output streams is limited to 1 MiB.

When an invocation is interrupted (Ctrl-C), or a later step fails, the command
is terminated and waited for before its scratch directory is removed, so no
child outlives the invocation and no temporary directory is left behind.
A launch or I/O failure keeps its typed `PlatformError` as the cause; a command
that exits nonzero or is signalled fails with `InstallFailed` or
`ProtobufGenerationFailed`, which carries the exit code or signal and, for
protobuf, the tool's stderr. The CLI prints the message and exits nonzero.
