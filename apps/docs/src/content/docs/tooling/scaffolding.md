---
title: Efkit CLI
description: Create projects, add capabilities, and generate client types.
---

The Efkit CLI is the recommended way to start a project. The generated
project includes the `efkit` command. Run `pnpm exec efkit --help` to list
commands or add `--help` after a command to see its flags. Effect CLI also
provides `--version`, `--wizard`, `--completions <shell>`, and
`--log-level <level>`.

## Create a project

Start with the command in [Installation](/get-started/installation/). If `efkit` is already installed
in your project, the equivalent subcommand is `pnpm exec efkit create --name <name>`.

Choose `--runtime node` or `--runtime bun` and `--package-manager pnpm`,
`npm`, `yarn`, or `bun`. Omit those choices to pick them interactively.
The entrypoints run through the platform package of the chosen runtime:
`@effect/platform-node` for Node and `@effect/platform-bun` for Bun.
Pass `--cli` to scaffold a CLI application with Consola logging.

## Add a module

From your project directory, add a plain module:

```sh
pnpm exec efkit module:add --name user --capability plain --database none
```

The CLI creates `src/modules/user/user.module.ts` and registers the module
in `src/app.ts`. To scaffold a repository too, pass `--database drizzle`,
`mikro-orm`, or `typeorm` and `--connection <name>` to reuse or create a named
connection. Use `--database none` for a module without a database.

## Add a capability to a module

Use `feature:add` when the module already exists:

```sh
pnpm exec efkit feature:add --module user --feature http
```

The CLI patches the module and shows the diff. `--module` accepts names such
as `user`, `user.module`, and `UserModule`. For adapter-based capabilities,
pass `--adapter` or choose one when prompted:

| Capability                                          | `--adapter` choices                 |
| --------------------------------------------------- | ----------------------------------- |
| [RPC](/capabilities/rpc/) (`rpc`)                   | `grpc`, `trpc`, `jsonrpc`, `custom` |
| [GraphQL](/capabilities/graphql/) (`graphql`)       | `yoga`, `apollo`                    |
| [Messaging](/capabilities/messaging/) (`messaging`) | `socketio`, `kafka`, `custom`       |
| [Outbound clients](/extensions/client/) (`client`)  | `fetch`, `grpc`, `kafka`, `custom`  |
| [Background tasks](/capabilities/tasks/) (`tasks`)  | `in-process`, `bullmq`, `agenda`    |

`module:add --capability` takes the same choices. `http`, `events`, `health`,
and `cli` take no adapter. `plain` is for `module:add` only. The `custom`
choice creates a stub that you implement.

`create`, `module:add`, and `feature:add` accept `--install` to install
dependencies and `--efkit-source <directory>` to link a checkout. `create`
and `module:add` accept `--force` to allow overwrites.
Without a checkout, added Efkit dependencies use `latest`. To use another
release, set those dependencies to the version shown in the documentation
before installing.

## Generate client types

Point `type:generate` at an external schema file or URL:

```sh
pnpm exec efkit type:generate --type openapi --schema ./openapi.json
```

| `--type`   | Input                                                       | Default output                                                                                              |
| ---------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `openapi`  | OpenAPI JSON or YAML                                        | [`Paths` for `fetchApi`](/extensions/client-fetch/#generate-types-from-openapi) in `src/generated/paths.ts` |
| `protobuf` | `.proto` file; install `@grpc/proto-loader` in your project | Client types in `src/generated/grpc/`                                                                       |
| `graphql`  | GraphQL SDL                                                 | Schema types in `src/generated/graphql.ts`                                                                  |
| `asyncapi` | AsyncAPI JSON or YAML                                       | Payload types and a `Channels` map in `src/generated/channels.ts`                                           |

Use `--out` to change the output path, `--force` to replace existing files,
or `--header "Name: value"` to supply a header for a schema download. To
export protocol documents from your own app instead, use
[`schema:generate`](/extensions/schema-generation/).

## Use the CLI from a checkout

You can use the CLI from a local clone.
Install the workspace dependencies, then build the packages and CLI from the
repository root:

```sh
pnpm build
pnpm --filter @efkit/create build
efkit_source="$PWD"
```

In the same terminal, choose a directory for generated projects and create one:

```sh
mkdir -p "$HOME/efkit-projects"
cd "$HOME/efkit-projects"
node "$efkit_source/apps/efkit/dist/create.js" demo \
  --runtime node --package-manager pnpm --efkit-source "$efkit_source" --install
```

The command creates `demo` and installs its dependencies. The
`--efkit-source` option links the development workspace rather than the
registry packages. Pass it again when adding a module or
capability that needs Efkit packages from the checkout.

For detailed options, see the
[CLI README](https://github.com/efkit-ts/efkit/tree/main/apps/efkit).
