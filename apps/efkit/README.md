# @efkit/create

[![npm](https://img.shields.io/npm/v/@efkit/create/alpha)](https://www.npmjs.com/package/@efkit/create)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/apps/efkit)

The Efkit scaffolder is an Efkit CLI application. It has two executables:
`create`, for creating a project, and `efkit`, for all four commands. The
package is not published yet.

For local development, build the workspace and this application first:

```sh
pnpm build
pnpm --filter @efkit/create build
node apps/efkit/dist/create.js demo --runtime node --package-manager pnpm --efkit-source "$PWD" --install
cd demo
pnpm exec efkit module:add --name user --capability plain --efkit-source /path/to/efkit
pnpm exec efkit feature:add --feature http --module user --efkit-source /path/to/efkit
```

`--efkit-source <directory>` links generated dependencies to a built local
workspace; without it, their version is `latest`. The generated project links
the scaffolder itself from `apps/efkit` when this option is supplied.
Pass `--efkit-source` again when adding capabilities while packages remain unpublished.
Without `--install`, the command prints the install command instead of running
it. Non-interactive invocations must supply choice flags; a terminal prompts
for missing choices.

Both CLI executables run under Node or Bun. Their package-manager shims keep a
Node shebang, so to select Bun explicitly, invoke the built entrypoint with Bun:

```sh
bun apps/efkit/dist/index.js --help
bun apps/efkit/dist/create.js demo --runtime bun --package-manager bun
```

## Commands

### `create`

```sh
efkit create --name demo --runtime node --package-manager pnpm
```

- `--name` is required; the project is written under the current directory.
- `--cli` creates a CLI-style host with Consola logging.
- `--runtime` selects `node` or `bun`; `--package-manager` selects `pnpm`,
  `npm`, `yarn`, or `bun`. Generated server entrypoints select
  `@effect/platform-node` or `@effect/platform-bun` to match, and the manifest
  pins that package. UI projects use the same runtime for their built server;
  their development and build scripts remain Vite commands.
- `--efkit-source <directory>` links a local workspace.
- `--install` runs the selected package manager; `--force` permits overwrites.

Projects use tsdown, Oxlint, Oxfmt, Vitest and the shared Efkit config profiles.
pnpm projects also include a `pnpm-workspace.yaml` that skips unnecessary
cleanup and analytics scripts from dependencies of the scaffolder.
Their separate `src/cli.ts` wires `UseSchemaCli` for headless schema generation.
Bun projects bundle Efkit packages so Bun does not resolve a linked workspace's
source aliases instead of its built public entrypoints.

### `module:add`

```sh
efkit module:add --name orders --capability messaging --adapter kafka
```

`--name` is required. `--capability` accepts `plain`, `http`, `events`,
`messaging`, `rpc`, `client`, `cli`, `health`, `graphql`, or `tasks`. Messaging adapters are
`socketio`, `kafka`, and `custom`; RPC adapters are `grpc`, `trpc`, `jsonrpc`,
and `custom`; client adapters are `fetch`, `grpc`, `kafka`, and `custom`.
GraphQL adapters are `yoga` and `apollo`. Task adapters are `in-process`,
`bullmq`, and `agenda`.
`--adapter` selects the adapter. `--efkit-source`, `--install`, and `--force`
have the same meanings as for `create`. A Kafka scaffold uses one adapter for
both consuming and publishing. Custom adapters throw `NotImplemented`.

`--database` picks the ORM of the module's repository: `mikro-orm`, `typeorm`,
`drizzle`, or `none` for no database. `--connection` names the connection the
module joins. In a terminal, a missing choice is prompted: the ORM first, with
`none` as the first choice, then one of the existing connections or `new`, which
asks for a name. Outside a terminal, a missing choice fails:

| Flags                                      | Terminal                            | Non-interactive                               |
| ------------------------------------------ | ----------------------------------- | --------------------------------------------- |
| neither                                    | prompt the ORM, then the connection | no database                                   |
| `--database none`                          | no database                         | no database                                   |
| `--database none --connection x`           | fail: a connection requires an ORM  | same                                          |
| `--connection x` only                      | prompt the ORM                      | fail `missing --database (non-interactive)`   |
| `--database mikro-orm` only                | prompt the connection               | fail `missing --connection (non-interactive)` |
| `--database mikro-orm --connection people` | reuse `people`, or create it        | same                                          |

Cancelling a prompt stops the command before any file is written. An unknown ORM
fails with `Invalid --database "x"; choose: none, mikro-orm, typeorm, drizzle`.
A connection name starts with a letter and continues with letters, digits, `-`
or `_`; `new` is reserved for the menu. An invalid name fails with
`Invalid --connection "x"`, and a name that differs from an existing one only
by `-`, `_` or letter case fails with
`Connection "people_a" collides with existing connection "people-a"`, because
both produce the same identifiers. A name that another ORM already uses fails
with `Connection "people" already uses mikro-orm`.

A connection generates the same files for every ORM, each with the ORM's own
registration:

- `src/infrastructure/database/database.module.ts`: `DatabaseModule`, with one
  connection decorator per connection. The marker comment
  `// efkit:connection <orm> <name>` above each decorator is how later runs
  list the existing connections. The application imports the module with
  `@UseModule(DatabaseModule, { shared: true })`, so feature modules can read
  the connection.
- `src/infrastructure/database/schemas/<module>.schemas.ts`: a starter entity
  or table with `id` and `name`.
- `src/modules/<module>/infrastructure/repositories/<module>.repositories.ts`:
  a repository service with `*list()`, registered on the module with
  `@UseLayer`.
- `.env.example`: `<NAME>_DATABASE_URL=...`, creating the file when it is
  missing, and the ORM's dependencies in `package.json`.

| ORM         | Starter driver                        | Connection                    | Entity or table                                                                        | Repository reads                            |
| ----------- | ------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------- |
| `mikro-orm` | SQLite through `@mikro-orm/sqlite`    | `@UseMikroOrm(..., { name })` | a `defineEntity` class, listed in `connections/<name>.connections.ts`                  | `repository(Entity, "<name>")` in `fork`    |
| `typeorm`   | `sql.js`                              | `@UseTypeOrm(..., { name })`  | an `EntitySchema` exported as `<Module>Schema`, listed in the data source's `entities` | `repository(<Module>Schema, "<name>")`      |
| `drizzle`   | PGlite through `@electric-sql/pglite` | `@UseDrizzle(..., { name })`  | a `pgTable` exported as `<module>Table`                                                | `drizzleDatabase<PgliteDatabase>("<name>")` |

MikroORM and TypeORM read a SQLite file from `<NAME>_DATABASE_URL`
(`<name>.sqlite` by default). TypeORM's data source file,
`connections/<name>.connections.ts`, imports `reflect-metadata` first because
TypeORM requires it; that file is the application boundary that initializes it.
Drizzle opens a PGlite data directory from `<NAME>_DATABASE_URL`
(`./<name>-data` by default) and closes its client at shutdown.

A tasks scaffold declares one task, its payload schema and a `TaskService`
token. The BullMQ and Agenda scaffolds read their connection from the module's
settings; the Agenda scaffold creates a `MongoBackend` and disconnects it when
the application stops.

#### Module settings

A scaffold whose adapter needs an address owns its settings. The generated
module declares `@Module({ namespace: "app", name: "<module>" })`, claims the
`"@app/<module>"` key of `ApplicationModuleSettings` and reads the value with
`getModuleSetting`. Pass the values to `createApplication` in
`src/config/application.ts`; an omitted setting keeps the adapter's default.

```ts
// src/config/application.ts
export const config = {
  app: { name: "orders" },
  "@app/orders": { "tasks-bullmq": { connection: { host: "redis", port: 6379 } } },
};
```

| Scaffold             | Section                | Shape                                               |
| -------------------- | ---------------------- | --------------------------------------------------- |
| `tasks/bullmq`       | `"tasks-bullmq"`       | `{ connection?: { host?: string; port?: number } }` |
| `tasks/agenda`       | `"tasks-agenda"`       | `{ address?: string }`                              |
| `rpc/grpc`           | `"rpc-grpc"`           | `{ address?: string }`                              |
| `client/grpc`        | `"client-grpc"`        | `{ address?: string }`                              |
| `client/fetch`       | `"client-fetch"`       | `{ baseUrl?: string }`                              |
| `client/kafka`       | `"client-kafka"`       | `{ brokers?: readonly string[] }`                   |
| `messaging/kafka`    | `"messaging-kafka"`    | `{ brokers?: readonly string[] }`                   |
| `messaging/socketio` | `"messaging-socketio"` | `{ port?: number }`                                 |

Two modules that use one adapter own independent values under their own keys.
`feature:add` adds its adapter's section to the settings the module already
declares; a module that declares another identity fails with
`<Module> already declares identity` and is left unchanged.

The gRPC client scaffold expects `greeter.proto` and the generated greeter
types. Run `efkit type:generate --type protobuf --schema greeter.proto` and
adapt the names to the actual service.

HTTP, health, tRPC, JSON-RPC and GraphQL scaffolds declare routes but do not choose a server. Supply an
`HttpServer` layer in the application host, as in the
[uWebSockets example](../../examples/example-uws/README.md), before starting those modules.

### `feature:add`

```sh
efkit feature:add --feature http --module user
```

`--feature` and `--module` are required. The module may be written as `user`,
`user.module`, or `UserModule`. `--adapter`, `--efkit-source`, and `--install`
work as above. Existing capabilities, conflicting files and missing anchors
fail explicitly rather than overwriting code. Intentional patches show a diff.

### `type:generate`

```sh
efkit type:generate --type openapi --schema ./openapi.yaml
efkit type:generate --type protobuf --schema ./greeter.proto
efkit type:generate --type graphql --schema ./schema.graphql
efkit type:generate --type asyncapi --schema https://example.com/asyncapi.json --header "Authorization: Bearer TOKEN"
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
