# Schema generation plan

Executable plan for [Task 18 in the roadmap](../ROADMAP.md#task-18-schema-generation). It is written for an
implementer with no prior context: every decision is already made, every fact is stated with its source, and
every phase lists the files to touch, the exact commands to run and what must pass. Do not redesign; follow
the steps. If a step contradicts the repository, stop and report the difference instead of improvising.

Read these first: `AGENTS.md`, `packages/AGENTS.md`, `apps/AGENTS.md`. Work one phase at a time, run the
phase's checks, commit, then start the next. The scaffolding application is a separate plan ([CLI scaffolding plan](./cli-scaffolding.md)). This plan needs only that plan's Phases 0 and 1 (changes in `packages/cli`: `:` in command names, optional and boolean flags), done first; nothing else is shared.

## Goal and design (decided)

**Approval for the breaking changes below:** the user explicitly decided that backward compatibility is not
needed and that all schema generation moves into the CLI side; this overrides the "preserve public
entrypoints" line of `AGENTS.md` for exactly the functions named in this plan (`getAsyncAPI`,
`RpcModule.getSchemas`, `RpcAdapterDefinition.describe`, `getProtoFiles`, `trpcOpenApi`). Phase 6 records it in
`AGENTS.md`.

A package, `@effex/schema-cli`, that gives a user a **pre-built command** for their own CLI app. The command
turns the metadata their modules declare into schemas: OpenAPI 3.1 (HTTP routes and tRPC procedures),
AsyncAPI (messaging) and proto (gRPC). Modules and adapters expose no schema generation method; the existing
ones move into this package and are deleted from theirs.

Decisions (do not revisit):

1. **Headless inspection, no app boot.** The generator reads the module tree with `inspectModuleGraph(root,
   metadata.fork(), [])` from `@effex/core/runtime`, exactly as `getAsyncAPI` does today. It never boots the
   user's modules, so no hook runs and no provider is acquired.
2. **The pattern already exists:** `apps/example-grpc/src/cli.ts`. A separate `CliApp` module declares
   `@UseCli({ handlers: [...] })`; its command handler reads the _other_ root (`AppModule`) headlessly. The
   pre-built command is that handler, bound to the user's root.
3. **User wiring** is two lines in their CLI app:

   ```ts
   @Module()
   @UseSchemaCli({ root: AppModule }) // from "@effex/schema-cli"; adds the schema:generate command
   class CliApp {}
   ```

   and `node dist/cli.js schema:generate --type openapi --module user --format yaml` runs it.

4. **Injected options.** Headless inspection throws for a registration built with `{ inject, useFactory }`
   ("inspection requires a zero-dependency factory capturing explicit values"; verified). Phase 1 adds a
   tolerant mode that skips such registrations and marks them, so handlers and schemas (static metadata) are
   still read. The command prints a warning listing the skipped registrations.
5. **Dependencies:** `@effex/schema-cli` has regular dependencies on `@effex/cli`, `@effex/core`,
   `@effex/events`, `@effex/schema`, `@effex/http`, `@effex/messaging`, `@effex/rpc`, `@effex/rpc-grpc`, `@effex/rpc-trpc`, `effect`, `yaml` 2.9.1 (OpenAPI and AsyncAPI documents can be written as YAML). It is a development tool, so weight does not matter, and no optional-peer
   loading logic is needed.
6. **Node access:** the package writes files, so it uses the Node tooling profile
   (`@effex/config/ts-config.tooling.json`, as `packages/compiler` does), not the portable module profile.

Non-goals: no UI, no listener, no change to what handlers do at runtime. SOAP/WSDL no longer exist.
GraphQL is added by Task 12.

## Facts (verified)

**Repository rules**

- Node 24.11+ (24.x) or 26+, pnpm 12.23.0, TypeScript 7 beta. `pnpm check` = typecheck + lint + tests +
  build + format. Also run `pnpm docs:check` and `git diff --check`.
- One value export per implementation file (lint rule `effex/one-export-per-file`); type exports are free.
  `src/index.ts` is a pure explicit re-export barrel. Source is organized by code kind (`services/`,
  `decorators/`, `commands/`, `types/`, `lib/`); file names do not repeat the folder role.
- To add a package, copy `packages/client-fetch`: `package.json` (with `"build:types": "tsrs -p
  tsconfig.build.json"`), `tsconfig.build.json`, `README.md`, `src/`, `test/`; register it in three root
  files: `tsdown.config.ts` (add `"schema-cli"` to the name list at the top, which creates
  `packages/<name>/src/index.ts` -> `packages/<name>/dist`), `vitest.config.ts` (add `"schema-cli"` to the alias
  list at the top) and `tsconfig.json` (`paths`, `"@effex/schema-cli": ["./packages/schema-cli/src/index.ts"]`);
  then run `pnpm install --prefer-offline`.
- Root `vitest.config.ts` runs `packages/**/*.test.ts`; decorators in tests are lowered by the tsrs plugin, so
  decorated classes can be declared inside `it(...)` callbacks (see `packages/cli/test/commands.test.ts`).
- Docs are checked by `scripts/check-docs.mjs` (`docs/ARCHITECTURE.md`, `PACKAGES.md`, `AGENT-GUIDE.md`,
  `ROADMAP.md`, `README.md`, `AGENTS.md`): every link and backticked path starting with `packages/`, `apps/`,
  `docs/` or `scripts/` there must exist.

**CLI capability** (`@effex/cli`; the README's decorator names are stale, trust this list)

- Command: `@Command({ command: "name" })` and `@Doc("text")` from `@effex/cli`; flags:
  `@Payload({ key: Schema.String })` from `@effex/schema/cli`. Each key becomes a required `--key` flag; a
  handler is `class { handle(context: CommandContext<CommandPayload<typeof fields>>) {} }`, which may return a
  value, a Promise or an Effect. Register with `UseCli({ handlers })` from `@effex/cli`.
- Host (see `apps/example-grpc/src/cli.ts`):
  `createApplication(CliApp, { config: { logger: { level: "Error" } } })` piped through
  `Effect.provideService(CliInvocation, { name, version, args: process.argv.slice(2) })` and
  `Effect.provide(NodeServices.layer)` (from `@effect/platform-node`), run with `NodeRuntime.runMain`.
- Command names must match `/^[a-zA-Z][a-zA-Z0-9_-]*$/` (`packages/cli/src/commands/name.ts`,
  used by `packages/cli/src/decorators/command.ts`); a colon is rejected today. Effect's own CLI accepts it
  (verified with `Command.make("module:add", ...)`). Phase 0 fixes the decorator.
- In-process test harness: `packages/cli/test/commands.test.ts` has `run(root, args)`: `createApplication(root,
  { config: { logger: { level: "None" } } })` with `CliInvocation` and `NodeServices.layer` provided. Flag
  syntax is `--key=value`.

**Inspection** (`packages/core/src/runtime/inspect-module-graph.ts`)

```ts
export function inspectModuleGraph(
  root: ModuleClass,
  metadata: MetadataReader,
  rootConfiguration: readonly unknown[] = [],
): ModuleGraph {
  const { graph } = createModuleGraph(root, metadata);
  return resolveModuleOptions(graph, rootConfiguration).graph;
}
```

`ModuleGraph` is `{ root, modules, uses, metadata, visible }`; `ModuleUse` is `{ owner, module, options?,
visibility? }` (`packages/core/src/types/core.ts`). `resolveModuleOptions` is in
`packages/core/src/composition/resolve-module-options.ts`; its `resolveUse` runs a configured descriptor's
factory with `read(owner, token)` for each `inject` token, and the default `read` throws.
`inspectModuleGraph` is exported from `@effex/core/runtime`.

**Reading declarations** (the moved generators use these, copy their usage from the cited code)

- Messaging: `graph.metadata.get(messagingDeclarations, owner)` (`@effex/messaging`; entries `{ handlers,
  channels? }`), `EventModule.getEvent(handler, graph.metadata)`, `eventName(event)` (`@effex/events`),
  `graph.metadata.get(schemaMetadata.payload, handler)` (`@effex/schema`). Current code:
  `packages/schema/src/events/messaging/async-api.ts` (`getAsyncAPI`, 55 lines).
- RPC: `graph.metadata.get(rpcDeclarations, owner)` (`@effex/rpc`; entries `{ adapter: Token, handlers,
  definition? }`). Current code: `RpcModule.getSchemas` in `packages/rpc/src/rpc.module.ts`, which groups
  registrations by adapter token, keeps the adapter definition, and calls `definition.describe(registrations,
  metadata)`.
- HTTP: `EventModule.getHandlerOwners(graph)` returns `Map<handler, owner>`;
  `eventName(EventModule.getEvent(handler, graph.metadata))` is `"<METHOD>:<path>"` for routes (`@Get("/x")` is
  `On("GET:/x")`, `packages/http/src/decorators/get.ts`). `@Payload({ path, query, header, body })` from
  `@effex/schema/http` stores `schemaMetadata.payload` as that options object (`body` is a schema or
  `{ model, contentType?, parser? }`); `@Response(status, Model)` appends `{ status, model }` to
  `schemaMetadata.responses`; operation docs are `documentation.operation` (`{ summary?, ... }`, from
  `@effex/core`).
- JSON Schema: `toJsonSchemas([schema, ...])` from `@effex/schema` returns a multi-document; then
  `JsonSchema.toMultiDocumentOpenApi3_1(document)` (from `effect`) gives `{ schemas, definitions }` where
  `schemas[i]` matches input `i`. Use it as `getAsyncAPI` and `trpcOpenApi` do
  (`packages/rpc-trpc/src/services/trpc-openapi.ts`).

**Existing generator code that moves** (and the callers that must move with it)

| Schema         | Code today                                                                                                                                                                                                     | Callers to migrate in the same phase                                                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| asyncapi       | `getAsyncAPI`, `packages/schema/src/events/messaging/async-api.ts`, exported by `packages/schema/src/events/messaging/index.ts`                                                                                | `apps/example-kafka/src/cli.ts`; `packages/schema/test/async-api.test.ts`; `packages/schema/README.md`                                               |
| proto          | `describe` in `packages/rpc-grpc/src/services/grpc-server.ts` (uses `compilePlan` from `packages/rpc-grpc/src/protobuf/compile-plan.ts`); `getProtoFiles`, `packages/rpc-grpc/src/services/get-proto-files.ts` | `apps/example-grpc/src/cli.ts`, `apps/example-grpc/package.json` (`proto` script); `packages/rpc-grpc/test/*.test.ts`; `packages/rpc-grpc/README.md` |
| openapi (tRPC) | `describe` in `packages/rpc-trpc/src/services/trpc-server.ts` using `trpcOpenApi` and `trpcMethods`                                                                                                            | `apps/example-protocols/src/cli.ts`; `packages/rpc-trpc/test/live.test.ts`; `packages/rpc-trpc/README.md`                                            |
| all RPC        | `RpcModule.getSchemas` and `describe` on `RpcAdapterDefinition` (`packages/rpc/src/types/rpc.ts`)                                                                                                              | `packages/rpc/README.md`                                                                                                                             |

## Output rules (decided)

- The command takes `--type <openapi | proto | asyncapi>` (required), `--module <name | all>` (optional, default
  `all`) and `--format <json | yaml>` (optional, default `json`; used for OpenAPI and AsyncAPI, ignored for
  proto). `all` reads the whole graph (this equals what the old functions returned). `<name>` matches a module
  class name: compare `name.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/module$/, "")` of the input and of
  each class name; zero matches fails with the list of module names. These optional flags use `Optional(...)` from
  the cli plan's Phase 1.
- `UseSchemaCli({ root, out = "schemas" })`: files go to `<out>/<module>/<file>` (`<module>` is the input as typed,
  `all` for the whole graph), relative to the working directory. Document file names are `<path>.json` or
  `<path>.yaml` by `--format`: `asyncapi`, `http.openapi`, `trpc.openapi`; each proto file keeps its own `name`.
- JSON is `JSON.stringify(document, null, 2) + "\n"`. YAML is `stringify(document, { lineWidth: 0 })` from the
  `yaml` package (no line folding), which already ends with a newline. An existing file is rewritten only if its
  content differs; print `wrote <path>` or `unchanged <path>` for each.
- Two generated files with the same final path fail with `Duplicate generated file <path>`. Several adapters of one
  protocol get distinct names: the first tRPC document is `trpc.openapi`, the next `trpc.2.openapi`, and so on in
  registration order. Proto files keep their own `name`; a clash is the duplicate error above.
- A requested type the module cannot produce fails with: `<Module> declares nothing that can produce <type>; it can
  generate: <types>` where `<types>` are the types that produced at least one file (or `none`).
- An unknown `--type` fails with `Unknown schema type "<x>"; supported: openapi, proto, asyncapi`; an unknown
  `--format` fails with `Unknown format "<x>"; supported: json, yaml`.
- Skipped (injected) registrations print `warning: <Owner> -> <Module> has injected options and was skipped`.

Generator contract (every generator is one file with one value export):

```ts
// packages/schema-cli/src/types/generator.ts
import type { ModuleClass, ModuleGraph } from "@effex/core/contracts";

export type SchemaType = "openapi" | "proto" | "asyncapi";

/** `text` is written as is (proto); `document` is serialized as JSON or YAML by `--format`. */
export type GeneratedFile =
  | { readonly kind: "text"; readonly path: string; readonly content: string } // path with extension
  | { readonly kind: "document"; readonly path: string; readonly document: unknown }; // path without extension

export interface SchemaGenerator {
  readonly type: SchemaType;
  /** `owner` is undefined for the whole graph. Returns no files when nothing applies. */
  generate(graph: ModuleGraph, owner: ModuleClass | undefined): readonly GeneratedFile[];
}
```

## Phase 0: prerequisite changes in `packages/cli`

Do Phases 0 and 1 of [cli-scaffolding.md](./cli-scaffolding.md) first (skip what already exists:
`packages/cli/src/commands/command-label.ts` for Phase 0, `packages/cli/src/commands/optional.ts` for Phase 1).
They give this plan: `:` in command names (`schema:generate`), `Optional(schema)` and `Switch` payload fields.

Done when: `pnpm exec vitest run packages/cli` and `pnpm typecheck` pass.

## Phase 1: tolerant inspection (change in `packages/core`)

1. In `packages/core/src/types/core.ts` add to `ModuleUse`:
   `readonly deferred?: true; // options need DI and were not evaluated`.
2. In `packages/core/src/composition/resolve-module-options.ts` add a trailing parameter
   `deferInjected = false` to `resolveModuleOptions`, pass it to `resolveUse(use, read, deferInjected)`, and at
   the top of `resolveUse`, after the `isConfiguredModule` check:

   ```ts
   if (deferInjected && options.inject.length > 0) {
     return Object.freeze({ ...use, options: undefined, deferred: true as const });
   }
   ```

   `registrations` entries are built from `resolved.options`; leave them as is (they receive `undefined`).

3. In `packages/core/src/runtime/inspect-module-graph.ts` add a fourth parameter
   `options: { readonly deferInjected?: boolean } = {}` and call
   `resolveModuleOptions(graph, rootConfiguration, undefined, false, options.deferInjected ?? false)`.
   Keep the default behavior (throw) unchanged.
4. Tests in `packages/core/test/use-module-lazy-options.test.ts` (copy the "rejects service-backed imports in
   headless composition" test as the model): with `deferInjected: true`, a module with
   `Target.configure(factory, [Token])` inspects without throwing, the factory is never called, the matching
   `graph.uses` entry has `deferred: true` and `options: undefined`; a zero-dependency configured module in the
   same graph still resolves normally; without the option it still throws.

Done when: `pnpm exec vitest run packages/core` and `pnpm typecheck` pass.

## Phase 2: package, command and one fake generator

Create `packages/schema-cli` (registered as in Facts):

```text
package.json                 name @effex/schema-cli, version 0.0.0, type module, exports ".", dependencies per decision 5
tsconfig.build.json          extends @effex/config/ts-config.tooling.json (see packages/compiler for the tooling profile), same build overrides as client-fetch
README.md                    usage (the two wiring lines above), the three types, the output rules, the injected-options warning
src/index.ts                 export { UseSchemaCli } ...; export type { SchemaGenerator, GeneratedFile, SchemaType } ...
src/types/generator.ts       contract above
src/types/use-schema-cli.ts  UseSchemaCliOptions { readonly root: ModuleClass; readonly out?: string }
src/decorators/use-schema-cli.ts   UseSchemaCli(options) => UseCli({ handlers: [schemaGenerateCommand(options)] })
src/commands/schema-generate.ts    schemaGenerateCommand(options): HandlerClass  (class declared inside the function)
src/services/generators.ts         export const generators: SchemaGenerator[] = [] (mutable on purpose: later phases add entries, tests push fakes)
src/lib/match-module.ts            matchModule(modules, input) per the Output rules (no Effex imports in lib/)
src/lib/write-files.ts             writeFiles(dir, files, format) => string[] of printed lines ("wrote ..." / "unchanged ..."); serializes `document` files by format; fails when two files share a final path
test/schema-generate.test.ts
```

Command skeleton (`src/commands/schema-generate.ts`):

```ts
@Command({ command: "schema:generate" })
@Doc("Generate a schema from the declarations of a module.")
@Payload({ type: Schema.String, module: Optional(Schema.String), format: Optional(Schema.String) })
class SchemaGenerateHandler {
  async handle(
    context: CommandContext<{
      readonly type: string;
      readonly module?: string;
      readonly format?: string;
    }>,
  ) {
    const { type, module = "all", format = "json" } = context.payload;
    // 1. validate type and format; 2. graph = inspectModuleGraph(options.root, metadata.fork(), [], { deferInjected: true })
    // 3. owner = module === "all" ? undefined : matchModule(graph.modules, module)
    // 4. files = generators.filter(g => g.type === type).flatMap(g => g.generate(graph, owner))
    // 5. empty -> throw the "declares nothing" error; else writeFiles(dir, files, format) and console.log each line
    // 6. warn for graph.uses.filter(u => u.deferred)
  }
}
```

`metadata` is imported from `@effex/core/extension` (`metadata.fork()` as `getAsyncAPI` does). The handler
class must be created inside `schemaGenerateCommand(options)` so each `UseSchemaCli` has its own class; return
it as `HandlerClass` (type from `@effex/events`).

Tests (`test/schema-generate.test.ts`, in-process like `packages/cli/test/commands.test.ts`): a `CliApp` with
`@UseSchemaCli({ root: Fixture, out: <os.tmpdir()/mkdtemp> })` and a fake generator injected through a test
seam: export `generators` as a mutable array and push a fake `SchemaGenerator` in the test (remove it after).
Cases: writes the fake file and prints `wrote`; second run prints `unchanged`; unknown type error text; unknown
module error lists names; `--module all`; a deferred registration prints the warning; type with no files fails
with the "declares nothing" text; `--format yaml` writes a `.yaml` file whose `YAML.parse` equals the document; unknown format error text; the default format is json; a `text` file ignores `--format`. Add a fake `document` generator for these cases.

Done when: `pnpm exec vitest run packages/schema-cli`, `pnpm typecheck`, `pnpm lint` pass.

## Phase 3: move asyncapi

1. `src/generators/async-api.ts` exports `asyncApiGenerator: SchemaGenerator` (`type: "asyncapi"`). Copy the body
   of `getAsyncAPI` (cited above) changing only: it takes `(graph, owner)` instead of building the graph; when
   `owner` is given, only that owner's declarations are included; the result is one file
   `{ kind: "document", path: "asyncapi", document }`, or `[]` when there are no declarations. Add it to `generators`.
2. Before deleting `getAsyncAPI`, add a test in `packages/schema-cli/test/async-api.test.ts`: for the fixture
   used by `packages/schema/test/async-api.test.ts`, `file.document` deep-equals `getAsyncAPI(Root)`; add one case that runs the command with `--format yaml` and checks `YAML.parse(<written file>)` equals the same document. Then move the old assertions of that test file into the new test, delete
   `getAsyncAPI`, its export from `packages/schema/src/events/messaging/index.ts` (keep the other exports
   there) and the old test file's `getAsyncAPI` cases; update `packages/schema/README.md`.
3. Migrate `apps/example-kafka`: replace `src/cli.ts` with the `apps/example-grpc/src/cli.ts` shape using
   `@UseSchemaCli({ root: AppModule })`; in its `package.json` replace the `schema` script with
   `"schema": "node dist/cli.js schema:generate --type asyncapi --module all"` and add the
   `@effex/schema-cli` and `@effex/cli` dependencies (`workspace:*`, then `pnpm install --prefer-offline`); update `apps/example-kafka/README.md`.
   `CliApp` does not import the app, so no Kafka connection is made.

Done when: `pnpm check` passes, and `pnpm --filter @effex/example-kafka build && pnpm --filter
@effex/example-kafka schema` (run from the repo root) writes `schemas/all/asyncapi.json` in
`apps/example-kafka` and exits 0 with no broker running. Delete the generated `schemas` folder afterwards and
add `schemas/` to `.gitignore` of that app if it has one.

## Phase 4: move proto and tRPC openapi

Order matters: build the new generators and prove them equal to the old functions first, then delete.

1. **Add data to the definition, keep `describe` for now.** In `packages/rpc/src/types/rpc.ts` add to
   `RpcAdapterDefinition`: `readonly protocol: string;` and `readonly settings?: Readonly<Record<string,
   unknown>>;` (keep `describe?` until step 5). `grpcServer` returns `protocol: "grpc"`; `trpcServer` returns
   `protocol: "trpc"` and `settings: { basePath }` only when `basePath` is defined. Fix any other
   `RpcAdapterDefinition` literal (search `rg -n "RpcAdapterDefinition" packages apps`).
2. **Export what generators need.** `packages/rpc-grpc/src/index.ts`: export `compilePlan` from
   `./protobuf/compile-plan.js`. `packages/rpc-trpc/src/index.ts`: export `trpcMethods` from
   `./services/trpc-methods.js`. Copy (do not move yet) `trpcOpenApi` from
   `packages/rpc-trpc/src/services/trpc-open-api.ts` into `packages/schema-cli/src/services/trpc-open-api.ts`.
3. **Collect RPC registrations** in `packages/schema-cli/src/services/rpc-registrations.ts` (one export,
   `rpcRegistrations(graph, owner)`; it lives in `services/` because it imports Effex): copy the grouping loop of
   `RpcModule.getSchemas` returning `Map<Token, { definition: RpcAdapterDefinition | undefined; registrations:
   RpcRegistration[] }>`; when `owner` is given, filter each group's registrations to that owner AFTER grouping,
   so a shared adapter provided in another module still resolves its definition.
4. **Generators:** `src/generators/grpc-proto.ts` (`type: "proto"`): for each group with `definition.protocol ===
   "grpc"` and non-empty registrations, `compilePlan(registrations, graph.metadata).protoFiles.map((f) => ({
   kind: "text", path: f.name, content: f.content }))`. `src/generators/trpc-open-api.ts` (`type: "openapi"`): for each group
   with `protocol === "trpc"`, `const basePath = definition.settings?.["basePath"]`, pass `typeof basePath ===
   "string" ? basePath : undefined` to the copied `trpcOpenApi(trpcMethods(registrations, graph.metadata),
   ...)`, and write the OpenAPI document (look at what `trpcOpenApi` returns: serialize the document part, not the
   `{ protocol }` wrapper) as a `document` file `trpc.openapi`, then `trpc.2.openapi`, ... Add both to `generators`.
5. **Equality first.** In `packages/schema-cli/test/rpc.test.ts`, for the fixtures in
   `packages/rpc-grpc/test/definition.test.ts` and `packages/rpc-trpc/test/live.test.ts` (copy their module
   definitions), assert the new files equal what `RpcModule.getSchemas(Root)` returns (`protoFiles` names and
   contents; the tRPC OpenAPI document). Add: a tRPC case with `basePath: "/api"`; a shared-token adapter selected
   by two modules (copy the sharing case in `packages/rpc-trpc/test/live.test.ts`, the test that creates `const
   shared = trpcServer(...)`); two tRPC adapters in one graph yield `trpc.openapi` and `trpc.2.openapi` document files.
   Run `pnpm exec vitest run packages/schema-cli` until green.
6. **Delete and migrate** (only now): remove `describe` from `RpcAdapterDefinition` and from `grpcServer` and
   `trpcServer`; delete `RpcModule.getSchemas` (and its use of `describe` at
   `packages/rpc/src/rpc.module.ts`), `getProtoFiles` (file and export), `trpcOpenApi` in rpc-trpc, and the old
   tests' calls to them (move their assertions into the new tests); update `packages/rpc/README.md`,
   `packages/rpc-grpc/README.md`, `packages/rpc-trpc/README.md` and `docs/PACKAGES.md`.
7. **Migrate apps.** `apps/example-grpc/src/cli.ts` becomes the `UseSchemaCli({ root: AppModule })` shape; its
   `proto` script becomes `"schema": "node dist/cli.js schema:generate --type proto --module all"`.
   `apps/example-protocols/src/cli.ts` (it prints `RpcModule.getSchemas` today) gets the same shape and its
   `schema` script becomes `node dist/cli.js schema:generate --type openapi --module all` (its `tsdown.config.ts`
   already builds `src/cli.ts` as the `cli` entry). Add `@effex/schema-cli` and `@effex/cli` (`workspace:*`) to
   both `package.json` files, run `pnpm install --prefer-offline`, update both READMEs.

Done when: `pnpm check` passes, then (apps are not built by `pnpm check`) run each of
`pnpm --filter @effex/example-grpc build && pnpm --filter @effex/example-grpc schema` (writes the proto file under
`schemas/all/`) and `pnpm --filter @effex/example-protocols build && pnpm --filter @effex/example-protocols
schema` (writes `schemas/all/trpc.openapi.json`); both exit 0. Delete the generated `schemas/` folders.

## Phase 5: HTTP openapi (new)

`src/generators/http-open-api.ts` exports `httpOpenApiGenerator` (`type: "openapi"`, a `document` file `http.openapi`).
Algorithm (implement exactly; omit any field whose metadata is absent, never invent one):

1. Routes: export `registeredRoutes` from `packages/http/src/index.ts` (it is `registeredRoutes(uses, metadata)` in
   `packages/http/src/routing/registered-routes.ts`; it applies each module's `server.url` prefix and rejects
   duplicates). Call it with `graph.uses.filter((use) => use.module === HttpModule && !use.deferred)` and
   `graph.metadata`, skipping routes whose owner differs from `owner` when `owner` is given. Each route has
   `{ method, path, handler, owner }` (`method` is already a lowercase HTTP method, `path` includes the prefix).
   A deferred `HttpModule` registration (injected options) contributes no routes; the command's warning already
   names it. `schemaMetadata.payload`/`responses` and `documentation.operation` are read from `graph.metadata`
   with the route's `handler`.
2. OpenAPI path: replace each `:param` with `{param}` (`path.replace(/:(\w+)/g, "{$1}")`). Paths containing `*`
   are emitted verbatim. `registeredRoutes` already throws on a duplicate route; let it propagate.
3. Collect schemas to convert, in order, into one list so shared definitions compile once: for each route,
   the `path`, `query`, `header` schemas, the body model, then each response model (`schemaMetadata.payload`
   -> options object; `schemaMetadata.responses` -> list). Convert with `toJsonSchemas` and
   `JsonSchema.toMultiDocumentOpenApi3_1`; keep an index per use. If the list is empty, `definitions` is `{}`.
4. Parameters: for `path`/`query`/`header`, take the converted schema; if it is a `{ $ref }`, resolve it in
   `definitions`; for each property emit `{ name, in: "path" | "query" | "header", required, schema }` where
   `required` is `true` for path parameters, else whether the name is in the schema's `required` array.
5. Request body: `body` is a schema or `{ model, contentType? }`; emit
   `requestBody: { required: true, content: { [contentType ?? "application/json"]: { schema } } }`.
6. Responses: for each declared `{ status, model }`: `responses[status] = { description: "Response", content:
   { "application/json": { schema } } }`. With no declared responses: `responses: { default: { description:
   "Response" } }`.
7. Operation: `operationId = handler.name`; copy `summary` and `description` from `documentation.operation`
   when present.
8. Document: `{ openapi: "3.1.0", info: { title: graph.root.name, version: "1.0.0" }, paths, components: {
   schemas: definitions } }`; `paths[openApiPath][method] = operation`. Return `[]` when there are no routes.

Tests (`test/http-open-api.test.ts`), with a fixture module defined in the test: `@Get("/users/:id")` with
`@Payload({ path: Schema.Struct({ id: Schema.String }), query: Schema.Struct({ page: Schema.optional(Schema.String) }) })`
and `@Response(200, UserModel)`; `@Post("/users")` with a body and `@Response(201, UserModel)`. Compare `file.document` against a checked-in `test/fixtures/http.openapi.json` (generate once, review by eye against steps 1-8, commit). Also: with `--format yaml` the written `http.openapi.yaml` parses (`YAML.parse`) to the same document; `generateApiPaths(document)` from `@effex/client-fetch` returns a string containing `export interface Paths`
(add `@effex/client-fetch` as a devDependency); a module with
`@UseHttp({ handlers, server: { url: "/api" } })` yields paths prefixed with `/api`; a module using
`@UseHttp({ handlers, inject, useFactory })` yields no routes and the command warns (deferred case).
`@effex/http` handlers are registered with `UseHttp`; copy the module setup from
`packages/http/test/http.test.ts`.

Done when: `pnpm check` passes.

## Phase 6: documentation and roadmap

- `packages/schema-cli/README.md` complete (wiring, command, outputs, warning about injected options).
- `docs/PACKAGES.md`: add a `## @effex/schema-cli` section in the style of its neighbors; `README.md` package
  table row.
- `docs/ROADMAP.md`: tick the Task 18 boxes that now pass; keep unchecked what does not.
- `AGENTS.md`: replace the line about `@effex/schema/messaging` generation if any remains, and add:
  "Schema generation lives in `@effex/schema-cli`, not in the modules that declare the metadata."
- `rg -n "getAsyncAPI|getProtoFiles|getSchemas|describe\\(" packages apps docs` shows no stale references.

Done when: `pnpm check`, `pnpm docs:check`, `git diff --check`, `pnpm benchmark:verify` pass.

## Risks and fallbacks

- **Deferred registrations hide handlers:** a handler registered only through an injected registration
  (`UseEvents({ inject })`) is invisible. The warning names the registration; the fix for the user is to list
  handlers statically. Do not try to resolve injection.
- **`@effex/cli` flags are required-only,** so `--module` is required (`all` for everything). Optional flags
  are a separate change in the scaffolding plan.
- **Deleting public functions:** there is no compatibility requirement, but every caller and README must change
  in the same phase (listed above). `rg` for the names after each deletion.
