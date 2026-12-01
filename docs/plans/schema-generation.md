# Schema generation plan

Executable plan for the schema-generation half of [Task 17 in the roadmap](../ROADMAP.md#task-17-cli-scaffolding).
It is written to run in a fresh context: every fact it relies on is stated here with its source, and every
phase ends in a check you can run. Read `AGENTS.md`, `packages/AGENTS.md` and `apps/AGENTS.md` at the
repository root first. Work one phase at a time, commit after each, and do not start a phase before the
previous one passes its verification.

The scaffolding half (the prebuilt `effex` application, `apps/effex`: `create`, `module:add`, `feature:add`,
`type:generate`) is a separate plan: [CLI scaffolding application plan](./cli-scaffolding.md). The two do not depend on each other except for
one scaffolding step, noted in Phase 5.

## Goal

A module a user imports into **their own application** that turns the metadata their modules declare into
schemas: OpenAPI 3.1 (HTTP, tRPC), AsyncAPI (messaging), proto (gRPC), WSDL (SOAP), and GraphQL SDL once it
exists. Modules and adapters expose no schema generation method; this module reads their metadata.

This is not part of the `effex` application, and it cannot run on its own. Decorators, DI and composed modules exist
only inside the user's application, so we **pre-build a command** and the user adds it to their own CLI app.
The user's CLI app is built the way `apps/example-cli` is: its own composition root and entrypoint, which
`apps/AGENTS.md` allows ("a separate `src/cli.ts` may consume the same composition root for commands that do
not start the server"). Adding the command is one line, and the user's own build and run scripts do the rest:

```ts
@Module()
@UseModule(AppModule) // the modules whose metadata is read
@UseCli({ handlers: [] }) // as the user's CLI app already does
@UseSchemaCli() // the pre-built schema:generate command
class CliApp {}
```

```sh
node dist/cli.js schema:generate --type openapi --module user
```

Non-goals: no UI, renderer or docs server; no listener is opened; no change to the runtime behavior of
`@effex/cli`, and the commands read declarations only.

## Decisions to confirm

| Decision      | Recommendation                                                                                                                                                                       | Why                                                                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package name  | `@effex/schema-cli`                                                                                                                                                                  | Follows the `<capability>-<variant>` naming of `rpc-grpc` and `messaging-kafka`. It owns the generators and a `UseSchemaCli()` shorthand. `@effex/schema` stays the metadata decorators. |
| Dependencies  | `@effex/cli`, `@effex/schema` and `@effex/core` required; `@effex/http`, `@effex/messaging`, `@effex/rpc`, `@effex/rpc-grpc`, `@effex/rpc-trpc`, `@effex/rpc-soap` as optional peers | Mirrors how `@effex/schema` declares its optional peers today. A generator only loads the metadata keys of capabilities the app uses.                                                    |
| Command shape | `schema:generate --type <type> --module <name>`                                                                                                                                      | `@effex/cli` supports required single-text flags only (see Facts), so there is no positional argument and no `--out`; output goes to a fixed folder (Phase 1).                           |

## Facts the plan depends on

Verified against the repository when this file was written.

**Repository rules**

- Node 24.11+ (24.x) or 26+, pnpm 12.23.0, TypeScript 7 beta. `pnpm check` = typecheck + lint + tests + build
  - format. Also run `pnpm docs:check` and `git diff --check`.
- One value export per implementation file (`effex/one-export-per-file`); type exports are free. Barrels at
  `src/index.ts` are pure explicit re-exports. Library `src/` is organized by code kind (`services/`,
  `decorators/`, `types/`, `lib/`), file names do not repeat the folder role. Packages extend
  `@effex/config/ts-config.module.json`.
- Adding a package means registering it in `tsdown.config.ts` (the `builds` list), `vitest.config.ts` (alias
  list) and `tsconfig.json` (`paths`), plus `package.json` with `"build:types": "tsrs -p tsconfig.build.json"`,
  `tsconfig.build.json` and `README.md`. Copy `packages/client-fetch` as the smallest example.
- Capabilities own metadata categories and interpretation, not registries; core depends on utils and
  capability modules depend on core and other capabilities, never on app.
- `scripts/check-docs.mjs` checks links and backticked `packages/`, `apps/`, `docs/`, `scripts/` paths in
  `docs/ARCHITECTURE.md`, `PACKAGES.md`, `AGENT-GUIDE.md`, `ROADMAP.md`, `README.md` and `AGENTS.md`.

**The CLI capability** (`@effex/cli`, `packages/cli/README.md`)

- A command is a handler: `@On({ command: "schema:generate", doc })` with `@Payload(fields)`; `UseCli({ handlers })`
  registers it. Keys of `@Payload` become flags (`@Payload({ type, module })` declares `--type` and
  `--module`).
- The first version supports required flags with single text values only: no positional arguments, no
  optional flags, no prompts. Unknown flags and missing required flags fail before dispatch.
- The host supplies the invocation: provide `CliInvocation` (`name`, `version`, `args: process.argv.slice(2)`)
  and `NodeServices.layer`; `apps/example-cli` and the README show the wiring.
- Whether a command name containing `:` parses is unverified. Check in Phase 0.

**Running an app without serving** (`packages/app/README.md`, "Caller-owned configuration")

- `createApplication(Root, { cli: true })` (`ApplicationOptions.cli`, `packages/app/src/types/application.ts`)
  boots the real application with DI and lazy options resolved. Servers, consumers and jobs started through
  `BackgroundWork` do not start, so the process ends when its commands finish. Providers are still acquired.
- `ApplicationHookContext` (`packages/core/src/types/core.ts`) exposes `metadata` (the application's copy of
  the decorator declarations) and `root`. `ModuleInfo` (`ModuleContext`) is each module's own view.
- Headless inspection (`inspectModuleGraph` from `@effex/core/runtime`) runs no DI and throws "inspection
  requires a zero-dependency factory capturing explicit values" for any registration built with
  `{ inject, useFactory }` (verified). The running app has no such limit, which is why the generator runs
  inside it.

**Generators that exist today and move here** (no backward-compatibility requirement: delete the old entry
after the move)

| Schema           | Where it is now                                                                                                                                                          | Reads                                                                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `asyncapi`       | `getAsyncAPI` in `packages/schema/src/events/messaging/async-api.ts`, exported by `@effex/schema/messaging`                                                              | `messagingDeclarations` (`@effex/messaging`), `schemaMetadata.payload`, `EventModule.getEvent`                                                                                                                                                |
| `proto`          | `RpcAdapterDefinition.describe` of `grpcServer` (`packages/rpc-grpc/src/services/grpc-server.ts`), `getProtoFiles` (`packages/rpc-grpc/src/services/get-proto-files.ts`) | `rpcDeclarations` (`@effex/rpc`); `compilePlan` (`packages/rpc-grpc/src/protobuf/compile-plan.ts`) is also used at runtime to serve and is not exported                                                                                       |
| `openapi` (tRPC) | `trpcOpenApi` inside `describe` of `trpcServer` (`packages/rpc-trpc/src/services/trpc-openapi.ts`)                                                                       | `trpcMethods` (used at runtime)                                                                                                                                                                                                               |
| `wsdl`           | `describe` of `soapServer` returns the configured `wsdl` string                                                                                                          | the adapter's `wsdl` option                                                                                                                                                                                                                   |
| all RPC          | `RpcModule.getSchemas(root, ...configuration)` in `packages/rpc/src/rpc.module.ts`                                                                                       | collects `rpcDeclarations` from every module in the graph, grouping registrations by adapter token and keeping the adapter definition                                                                                                         |
| `openapi` (HTTP) | none                                                                                                                                                                     | HTTP route metadata (`@Get`, `@Post`, ... in `packages/http/src/decorators/`), `schemaMetadata.payload` and `schemaMetadata.responses` from `@effex/schema`, and the operation documentation in `packages/core/src/metadata/documentation.ts` |
| `graphql`        | none                                                                                                                                                                     | resolver metadata; added by Task 12                                                                                                                                                                                                           |

Reference for conversion code: `toJsonSchemas` and `toJsonSchema` in `packages/schema/src/schemas/`,
`JsonSchema.toMultiDocumentOpenApi3_1` from `effect`.

**Runnable fixtures:** `apps/example-protocols` (tRPC, SOAP, Socket.IO), `apps/example-kafka` (Kafka consume
and publish), `apps/example-grpc`, `apps/example-uws` (HTTP), `apps/example-cli`. Their `schema` scripts
(`dist/cli.js`) print declarations headlessly today and are replaced in Phase 5.

## Package layout

```text
packages/schema-cli   @effex/schema-cli   UseSchemaCli, SchemaCliModule, generators
```

Inside `src/`: `decorators/use-schema-cli.ts` (the shorthand), `commands/` (the `schema:generate` handler),
`generators/` (one file per schema type, each exporting one function), `services/` (collecting declarations
from the running app, writing files), `types/`.

Data shape first. Every generator has the same signature, so the command and the tests treat them alike:

```ts
type SchemaType = "openapi" | "proto" | "wsdl" | "asyncapi" | "graphql";

interface GeneratedFile {
  readonly path: string; // relative to the output folder
  readonly content: string;
}

interface SchemaGenerator {
  readonly type: SchemaType;
  /** Files for one module's declarations, or an empty array when the module declares nothing of this type. */
  generate(declarations: ModuleDeclarations): readonly GeneratedFile[];
}
```

`ModuleDeclarations` is what Phase 0 spike 2 finds a running module can read: the module's own handlers and
registrations, plus the adapter definitions its registrations select (including a shared adapter provided in
an imported module).

## Phase 0: spikes (decide, do not build)

Each spike writes a short result at the end of this file under "Spike results". Throw the code away.

1. **Wire a command into a CLI app.** `apps/example-cli` builds its commands with its own `CliModule` and
   `Command` abstraction, not `@effex/cli`, so first confirm a `@effex/cli` handler runs in that kind of app.
   In a copy of `apps/example-protocols`, add `src/cli.ts` whose root is
   `@Module() @UseModule(AppModule) @UseModule(SchemaProbeModule) class CliApp {}` and which runs
   `createApplication(CliApp, { cli: true })` with `CliInvocation` and `NodeServices.layer`. `SchemaProbeModule`
   is `@UseCli({ handlers: [Probe] })`. Build it with tsdown and `effexCompiler()` (the app's own
   `tsdown.config.ts`) and run `node dist/cli.js schema:generate --type x --module y`. Confirm the
   colon in the command name parses and the process exits when the command finishes. `main.ts` must not
   carry the probe.
2. **Reach every module's declarations from a command.** A command handler is a service; find how it (or a
   module hook that hands it data) reads `ApplicationHookContext.metadata` and `root`, the modules of the
   graph, and each module's resolved registrations. Candidates: inject the context through a token set in
   `onStartupInit`; `ModuleInfo`; the composed graph the runtime holds. Prove it by printing, for
   `apps/example-protocols`, each module with its rpc declarations and adapter definitions, and for
   `apps/example-kafka`, the messaging declarations. Include a shared adapter selected by token only,
   whose definition is provided in an imported module (the Kafka example is one).
3. **What CLI mode acquires.** Run the probe on an app with a `UseLayer` provider that logs when acquired.
   Record which providers are acquired and confirm adapters (`ws()`, `kafka()`, `grpcServer()`) connect lazily
   and open no listener in `cli` mode.
4. **Fallback decision.** If spike 2 fails, the fallback is to extend headless `inspectModuleGraph` so it
   skips registrations that need injection and reports their options as unknown (handlers and schemas are
   still read, but a field set only through a factory is missing). Decide only if needed.

Exit: the results are written down and each later phase names the approach it uses.

## Phase 1: package, module and the command (no generators yet)

Deliverables: `packages/schema-cli` registered in the three root files; `UseSchemaCli()` (shorthand for
`UseCli({ handlers: [SchemaGenerateCommand] })`), the `schema:generate` handler with `--type` and `--module`,
and the declaration-collecting service from spike 2. `--module` accepts `user`, `user.module` or
`UserModule` and matches module class names. The command finds the module, runs each generator for the type,
writes the files and prints every path.

Behavior rules:

- **Output.** Files go to `schemas/<module>/<file>` relative to the working directory (`<name>.openapi.json`,
  `<name>.proto` per proto file, `<name>.wsdl`, `<name>.asyncapi.json`). JSON uses two-space indent and a
  trailing newline. A file that exists is overwritten only when the content differs; the command prints
  `unchanged` otherwise. A choice of output path needs an optional flag, which `@effex/cli` does not have
  yet; add it there as a separate task if wanted.
- **Support check.** The command computes which types the module can generate from the declarations it
  found. If the requested type is not among them it fails with the requested type, the module, and the
  types it can generate. Example: `openapi` on a module with only `UseMessaging` fails with
  "OrdersModule declares no HTTP routes or tRPC procedures; it can generate: asyncapi".
- An unknown `--type` or `--module` fails with the supported values.
- It opens no listener and starts nothing.

Verify: unit: name normalization and the three error messages, against fake declarations. Live: in a copy of
`apps/example-protocols`, `UseSchemaCli()` plus `node dist/cli.js schema:generate --type x --module y` prints
the "unknown type" error naming the supported types.

## Phase 2: move `asyncapi`

Move `getAsyncAPI` into `generators/` of `@effex/schema-cli` (same document, new home), delete it and
`@effex/schema/messaging`'s export of it, and update `packages/schema/README.md` and its test
(`packages/schema/test/async-api.test.ts`), moving the test into the new package.

Verify: before deleting the old function, assert once that the new generator's output is byte-identical to
`getAsyncAPI` on the same fixtures (the existing test's module and `apps/example-kafka`), then delete the old
one. Live: `node dist/cli.js schema:generate --type asyncapi --module orders` in a copy of `apps/example-kafka`
matches the checked-in fixture. A module with consumers declares `receive` operations; keep that.

## Phase 3: move RPC generators (`proto`, `openapi` for tRPC, `wsdl`)

Move the document-building code of `describe`, `getProtoFiles`, `trpcOpenApi` and `RpcModule.getSchemas`
into generators. What the runtime also needs (`compilePlan`, `trpcMethods`) stays in its package and is
exported from the package's public entry so the generators can import it; export only those. Delete
`describe` from `RpcAdapterDefinition` (`packages/rpc/src/types/rpc.ts`), the `describe` implementations in
`grpcServer`, `trpcServer` and `soapServer`, `getProtoFiles`, and `RpcModule.getSchemas`. Update READMEs
(`packages/rpc`, `rpc-grpc`, `rpc-trpc`, `rpc-soap`), `docs/PACKAGES.md` and the tests that call them.

Collect RPC registrations the way `getSchemas` does: group by adapter token, keep the adapter definition,
and let a feature module that selects a shared adapter by token only resolve its definition from the module
that provided it.

Verify: byte-identical output to the old functions on the same fixtures before deleting them (assert once).
Live, in copies of `apps/example-protocols` and `apps/example-grpc`: `--type proto`, `--type openapi` (tRPC)
and `--type wsdl` match checked-in fixtures; the process exits and no port is left open. A shared-token adapter
selected by two modules resolves for both.

## Phase 4: HTTP `openapi` (new)

Emit an OpenAPI 3.1 document from HTTP route metadata: method and path from `@Get`/`@Post`/..., request
shape from `@Payload` (path, query, headers, body), responses by status from `@Response`, operation docs from
`@Operation`/`documentation.operation`. Reuse `JsonSchema.toMultiDocumentOpenApi3_1` and `toJsonSchemas`
as the tRPC generator does. Where declared metadata is missing, omit the field; do not invent one.

Verify: unit: a module with routes and schemas yields the expected document, checked in as a fixture; the
output validates as OpenAPI 3.1 (use an installed validator in the test) and `generateApiPaths` from
`@effex/client-fetch` accepts it and returns a `Paths` interface. Live: `apps/example-uws` produces its
document. When the module also uses tRPC, `--type openapi` returns both documents as separate files.

## Phase 5: examples, docs and the scaffolding hook

Replace each example's `schema` script (`apps/example-kafka`, `apps/example-protocols`, `apps/example-grpc`)
with a `src/cli.ts` whose root imports the app's module and `UseSchemaCli()`, keep `main.ts` unchanged, and
update the examples' READMEs. The package README documents the three steps for a user: install
`@effex/schema-cli`, add `UseSchemaCli()` to the CLI app, run `node dist/cli.js schema:generate`. The
`@effex/cli` README gains the same link.
Document the package in `docs/PACKAGES.md` and `docs/ROADMAP.md`. The scaffolding plan's `create` may write
this `src/cli.ts` later; until then the README instructions are the supported path.

Verify: `pnpm check`, `pnpm docs:check`, `pnpm benchmark:verify`, `git diff --check`. Each example's `pnpm
--filter <example> schema -- --type <t> --module <m>` produces its checked-in fixture.

## Cross-cutting requirements

- Generators only read metadata and the schemas it points to. They never start a server, open a connection or
  call an external service.
- Each generator is one file with one value export, with fixtures for its output checked in beside its tests.
- Errors are actionable: they name the input, what is supported and the next command to try.
- Functions over 30 lines are review signals, and cognitive complexity stays within the configured Sonar
  limit.

## Definition of done

1. `pnpm check`, `pnpm docs:check` and `git diff --check` pass.
2. `getAsyncAPI`, `RpcModule.getSchemas`, `RpcAdapterDefinition.describe` and `getProtoFiles` no longer exist,
   and nothing in the repository imports them.
3. The roadmap's schema generation checklist boxes are ticked only for behavior verified above.
4. `docs/PACKAGES.md` documents `@effex/schema-cli`; it has a README with a runnable example.

## Risks

- Reaching every module's declarations from inside a running app (spike 2) is the unknown. The fallback is
  extending headless inspection.
- CLI mode still acquires providers, so a `UseLayer` that opens a connection opens it when the command runs.
  Document it in the README and keep schema commands out of production entrypoints.
- Deleting `describe` and the old getters touches published-looking APIs (`@effex/schema/messaging`,
  `@effex/rpc`). There is no compatibility requirement, but every caller and README must move in the same
  change.

## Spike results

(empty until Phase 0 runs)
