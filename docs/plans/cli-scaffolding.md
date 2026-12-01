# CLI scaffolding plan

Executable plan for [Task 17 in the roadmap](../ROADMAP.md#task-17-cli-scaffolding). It is written to run in
a fresh context: every fact it relies on is stated here with its source, and every phase ends in a check you
can run. Read `AGENTS.md`, `packages/AGENTS.md` and `apps/AGENTS.md` at the repository root first. Work one
phase at a time, commit after each, and do not start a phase before the previous one passes its
verification. Phases are ordered so that each one only needs fixtures that already exist.

## Goal

A developer tooling package that scaffolds Effex apps and modules and owns all schema generation.

The pipeline has three steps, each with one owner:

1. **Modules declare metadata.** A module uses `@effex/schema` decorators (`Payload`, `Response`,
   `Operation`) and its capability decorators. Modules and adapters expose no schema generation method.
2. **The CLI turns metadata into a schema** (`schema:generate`): OpenAPI 3.1 (HTTP, tRPC), AsyncAPI
   (messaging), proto (gRPC), WSDL (SOAP), and GraphQL SDL once it exists.
3. **The CLI turns a schema into code** (`type:generate`), usually a schema from an external service: the
   `Paths` interface for `fetchApi`, definitions for `grpcClient`, payload types and a `Channels` map for the
   async clients.

Commands: `create`, `module:add`, `feature:add`, `schema:generate`, `type:generate`.

Non-goals: no UI, renderer or docs server; no change to `@effex/cli` runtime behavior; no new execution
model; GraphQL, Database, Lock, Tasks and Temporal choices appear only after their own tasks land.

## Decisions to confirm before publishing

These are recommendations, so implementation proceeds on them; only publishing waits.

| Decision           | Recommendation                                                                    | Why                                                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package names      | `@effex/tooling` (bin `effex`), `@effex/create`                                   | The unscoped npm name `effex` is taken (another project, 4.0.2), so `pnpx effex` cannot be ours. `create-effex` was unpublished on 2026-11-25. Run `npm view <name>` before publishing. |
| Invocation         | `pnpm create @effex <name>`; in a project `pnpm exec effex <command>`             | Matches the names above.                                                                                                                                                                |
| Command framework  | `effect/cli` directly (`Command`, `Argument`, `Prompt`)                           | `@effex/cli` supports required single-text flags only: no positional arguments, optional flags or prompts. Extending it is a separate task.                                             |
| Template engine    | `node-plop` (the library under Plop), embedded                                    | See "Template engine" below.                                                                                                                                                            |
| Stack in templates | tsdown, Oxlint, Oxfmt, Vitest, `@effex/config` profiles, `@effex/compiler` (tsrs) | This is what the repository uses. "Vite+" from the roadmap's first draft is not installed here, so templates do not use it unless you confirm it.                                       |

## Template engine

Compared on the needs that matter here: embeddable as a library (so `create` can ship in a standalone
package), file insertion into existing files, TypeScript custom actions, maintenance, and fit outside a
Turborepo.

|                                     | Hygen                                                            | Plop (`node-plop`)                                             | Turborepo Gen (`@turbo/gen`)                        |
| ----------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------- |
| Last release                        | 6.2.11, September 2022                                           | plop 4.0.5 (January 2026), node-plop 0.32.3 (September 2025)   | 2.11.13, November 2026                              |
| Weekly downloads (2026-11-24 to 30) | about 476k                                                       | about 1.77M                                                    | about 2.35M                                         |
| Templates                           | EJS files with front matter (`to`, `inject`, `after`, `skip_if`) | Handlebars files; `add`, `addMany`, `modify`, `append` actions | Plop configs, run by the `turbo` binary             |
| Embeddable as a library             | Mainly a CLI binary                                              | Yes, `node-plop` has a programmatic API                        | No: needs the Turborepo CLI and a `turbo.json` repo |
| Custom logic                        | Limited to template scripts                                      | Actions are plain functions (TypeScript works)                 | Same as Plop, plus TS configs with no setup         |
| Fit for `create` outside a repo     | Weak (stale dependencies: `ora` 5, `chalk` 4)                    | Good                                                           | None: generators live inside a Turborepo workspace  |

Recommendation: **Plop, through `node-plop`**. Hygen has not been released since 2022. Turborepo Gen is
Plop plus workspace discovery and only runs inside a Turborepo, which Effex apps are not. `node-plop` is
maintained, embeddable, and its `modify` and custom actions cover patching. Used as: `.hbs` templates in
`packages/tooling/templates/<capability>/<adapter>/`, selected by the capability matrix; `addMany` writes a
template folder; custom TypeScript actions do the patching and package-manifest edits. Plop does not
replace the matrix, the generators or the command framework. If a spike finds `node-plop` too heavy
(it pulls Handlebars and inquirer 9), the fallback is writing template strings directly; the matrix and
every phase below stay the same.

## Facts the plan depends on

Verified against the repository when this file was written.

**Repository rules**

- Node 24.11+ (24.x) or 26+, pnpm 12.23.0, TypeScript 7 beta. `pnpm check` = typecheck + lint + tests + build
  - format. Also run `pnpm docs:check` and `git diff --check`.
- One value export per implementation file (`effex/one-export-per-file`); type exports are free. Barrels at
  `src/index.ts` are pure explicit re-exports. Library `src/` is organized by code kind (`services/`,
  `decorators/`, `types/`, `lib/`) and file names do not repeat the folder role.
- Packages extend `@effex/config/ts-config.module.json` (no Node globals) or `ts-config.tooling.json`
  (Node tooling). The tooling package uses the tooling profile and `@effex/config/oxlint/tooling` (see the
  override for `packages/compiler/src/**` in `oxlint.config.ts`).
- Adding a package means registering it in three root files: `tsdown.config.ts` (the `builds` list),
  `vitest.config.ts` (alias list) and `tsconfig.json` (`paths`). Look at how `client-fetch` appears in each.
  Each package has `package.json` with `"build:types": "tsrs -p tsconfig.build.json"`, `tsconfig.build.json`
  and `README.md`; copy `packages/client-fetch` as the smallest example.
- Generated code folders are excluded from Oxlint and Oxfmt (precedent: `packages/client-grpc/test/generated`
  and `packages/client-fetch/test/generated`, listed in `oxlint.config.ts`).
- `scripts/check-docs.mjs` checks `docs/ARCHITECTURE.md`, `PACKAGES.md`, `AGENT-GUIDE.md`, `ROADMAP.md`,
  `README.md` and `AGENTS.md`: every link and every backticked path starting with `packages/`, `apps/`,
  `docs/` or `scripts/` must exist. Document the new packages in `docs/PACKAGES.md` only after they exist.
- Effex packages are not published (version `0.0.0`, `workspace:*` dependencies). A generated app outside
  this repository therefore needs a source for `@effex/*`; see "Where `@effex/*` comes from".

**What exists to build on**

| Need                   | Where                                                                                                                                                         | Behavior                                                                                                                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI parsing            | `effect/cli` (`Command`, `Flag`, `Argument`, `Prompt`)                                                                                                        | Positional `Argument`s and interactive `Prompt`s exist.                                                                                                                                                                                 |
| Module metadata        | `inspectModuleGraph(root, metadata, configuration)` from `@effex/core/runtime`                                                                                | Headless: runs no DI (used today by `RpcModule.getSchemas` and `getAsyncAPI`). It throws "inspection requires a zero-dependency factory capturing explicit values" for any registration built with `{ inject, useFactory }` (verified). |
| RPC declarations       | `rpcDeclarations` (`@effex/rpc`), adapter definitions carry `describe`                                                                                        | Today `RpcModule.getSchemas(root)` returns `RpcSchema[]`: gRPC `protoFiles`, tRPC OpenAPI, SOAP `wsdl`. These generators move into the tooling (Phase 7).                                                                               |
| Messaging declarations | `messagingDeclarations` (`@effex/messaging`), `getAsyncAPI` in `@effex/schema/messaging`                                                                      | Effex emits `receive` operations for consumers. Moves into the tooling (Phase 7).                                                                                                                                                       |
| HTTP declarations      | route metadata and `schemaMetadata` (`@effex/schema/http`), `Operation`                                                                                       | No OpenAPI generator exists. It is new, in the tooling (Phase 7).                                                                                                                                                                       |
| OpenAPI to `Paths`     | `generateApiPaths(document: unknown): string` from `@effex/client-fetch`                                                                                      | Returns the TypeScript source of the `Paths` interface.                                                                                                                                                                                 |
| `.proto` to types      | `proto-loader-gen-types` from `@grpc/proto-loader` 0.8.1                                                                                                      | `proto-loader-gen-types --grpcLib=@grpc/grpc-js --outDir=<dir> <file.proto>`; see `packages/client-grpc/README.md`.                                                                                                                     |
| Runnable fixtures      | `apps/example-cli`, `apps/example-protocols` (tRPC, SOAP, Socket.IO), `apps/example-kafka` (Kafka consume + publish), `apps/example-grpc`, `apps/example-uws` | Their `schema` scripts (`dist/cli.js`) print declarations today.                                                                                                                                                                        |
| Reference outputs      | `packages/client-fetch/test/generated`, `packages/client-grpc/test/greeter.proto` and `packages/client-grpc/test/generated`                                   | Use as expected-output fixtures.                                                                                                                                                                                                        |

**Client and adapter API the templates must use**

- `UseClient({ token, adapter })` takes an adapter token or an adapter definition (`kafkaClient({ connection })`,
  or `kafka()` from `@effex/messaging-kafka` shared with `UseMessaging`).
- `UseClient({ token, client })` takes a client definition: `fetchClient({ baseUrl })`, `fetchApi<Paths>(...)`,
  `grpcClient({ client, address, credentials })`.
- `UseMessaging({ adapter, handlers })`, `UseRpc({ adapter, handlers })` and the shorthands `UseGrpc`,
  `UseTrpc`, `UseSoap`; adapter definitions: `ws()`, `socketio()`, `kafka()`, `grpcServer()`, `trpcServer()`,
  `soapServer()`.
- Module shorthands `UseEvents`, `UseHttp`, `UseHealth`, `UseHealthService`, `UseCli`, `UseLogger`. Their
  `handlers`, `middleware` and `errorHandlers` are static; other options may be `{ inject, useFactory }`.
- Error handlers register only in `errorHandlers`; the first listed match wins and an unmarked handler is the
  catch-all. Use `EventPriority.FIRST` and `EventPriority.LAST` from `@effex/events` for extreme middleware
  order.

**App layout generated code must follow** (`apps/AGENTS.md`; the working example is `apps/example-cli`)

```text
src/app.ts                       composition root (@Module + @UseModule)
src/main.ts                      primary entrypoint
src/modules/<name>/<name>.module.ts
src/modules/<name>/{domain,application,infrastructure,presentation}/<code-kind>/...
src/contracts/{dtos,abstracts,consts}/
src/config/
src/infrastructure/<name>/
```

Feature modules cannot import one another. An app's `package.json`, `tsconfig.json` (extends
`@effex/config/ts-config.app.json` and adds the `@effect/language-service` plugin) and `tsdown.config.ts`
(`effexCompiler()` plugin, `format: "esm"`) are in `apps/example-cli`.

## Package layout

```text
packages/tooling   @effex/tooling   bin: effex      commands, generators, templates, matrix
packages/create    @effex/create    bin: create     thin wrapper that runs the tooling's create flow
```

Inside `packages/tooling`: `src/commands/` (one file per command), `src/generators/` (one per schema type,
plus `type/`), `src/matrix/` (the support matrix as data), `src/lib/` (file writing, patching, name casing,
dependency manifest edits), `templates/` (`.hbs` files by capability and adapter).

Data shape first, used by every command: the **capability matrix** is a typed table, so `module:add`,
`feature:add` and `schema:generate` cannot disagree.

```ts
type Capability = "http" | "events" | "messaging" | "rpc" | "client" | "cli" | "health" | "plain";
type SchemaType = "openapi" | "proto" | "wsdl" | "asyncapi" | "graphql";

interface AdapterSpec {
  readonly name: string; // "grpc", "trpc", "soap", "kafka", "custom", ...
  readonly schemas: readonly SchemaType[]; // what a module using it can generate
  readonly packages: readonly string[]; // dependencies the template needs
}

interface CapabilitySpec {
  readonly capability: Capability;
  readonly adapters: readonly AdapterSpec[]; // empty when the capability has none
  readonly schemas: readonly SchemaType[]; // for capabilities without adapters (http: openapi)
  readonly templates: string; // folder under templates/
  readonly patch: (source: string, input: ModuleInput) => string; // for feature:add
}
```

Schema support is per adapter, not per capability: RPC with gRPC generates proto, with tRPC OpenAPI, with
SOAP WSDL.

## Where `@effex/*` comes from

`create` and `module:add` write dependency entries. A published release would use the matching version.
Until then, and for every verification in this plan, the tooling accepts `--effex-source <path>` (default:
unset, meaning registry versions). With it, each `@effex/*` dependency is written as `link:<path>/packages/<name>`.
Third-party versions are read from this repository's `package.json` files at tooling build time (Effect 4.1.4,
tsdown 0.23.7, oxlint 1.93.0, oxfmt 0.78.0, vitest 5.1.0, typescript 7.1.0-beta, tsrs
0.25.0-ts7.1.0-beta), so templates cannot drift. Commands that add dependencies print the install command and
run the detected package manager only with `--install`.

## Writing files

Two operations, two rules:

- **Create** a new file: refuse when it exists unless `--force`. Print every path written.
- **Patch** an existing file (`app.ts`, a module, `package.json`): allowed without `--force` because it is
  an intentional edit, but it must be idempotent (running twice changes nothing), print a unified diff, and
  refuse with the reason when its anchor is not found.

## Phase 0: spikes (decide, do not build)

Each spike writes a short result at the end of this file under "Spike results". Throw the code away.
Fixtures: use the existing apps listed above; nothing needs to be generated first.

1. **Command framework.** Two commands on `effect/cli` (`Command`, `Argument`, `Prompt`): confirm
   `module:add user` plus a prompt for the capability works under `node`.
2. **Template engine.** Run one `addMany` of a small `.hbs` folder, one `modify` and one custom TypeScript
   action through `node-plop`'s programmatic API from a throwaway script. Record the install size and whether
   the output survives `oxfmt`. If it does not fit, pick the direct-strings fallback.
3. **Run generation inside the app, in CLI mode.** User modules use standard decorators that only tsrs lowers,
   so a plain `import()` of the source fails, and headless inspection (`inspectModuleGraph`) rejects any
   registration built with `{ inject, useFactory }` (verified: "inspection requires a zero-dependency
   factory capturing explicit values"). The app already has a better path: `createApplication(Root, { cli: true })`
   (`ApplicationOptions.cli`, `packages/app/src/types/application.ts`) boots the real application with DI
   and lazy options resolved, but starts no servers, consumers or jobs, so the process ends when its commands
   finish (`packages/app/README.md`, "Caller-owned configuration"; `apps/example-cli` is the pattern).
   An Effex CLI command (`UseCli`) can therefore generate a schema inside the app. The hook context exposes
   `metadata` and `root` (`ApplicationHookContext` in `packages/core/src/types/core.ts`).
   Spike: a throwaway command module, registered only in a separate CLI root
   (`@Module() @UseModule(AppModule) @UseModule(SchemaModule) class CliRoot {}` in `src/cli.ts`, so
   `main.ts` never carries it), that prints the declarations it can reach. Confirm (a) it works on
   `apps/example-protocols` and `apps/example-kafka` built with tsdown and `effexCompiler()`; (b) how a module
   running in the app reads the declarations of every module, including a shared adapter selected by token
   whose definition is provided in an imported module (candidates: `ApplicationHookContext.metadata` with
   `root`, `ModuleInfo`, the composed graph the runtime holds); (c) which providers are acquired in
   `cli` mode (a `UseLayer` that opens a database connection would be acquired too; adapters connect lazily
   and listeners do not start). `effex schema:generate` then runs the project's built CLI entry
   (`node dist/cli.js schema:generate ...`) and relays its output; the command prints
   JSON `{ "files": [{ "path": string, "content": string }] }` on stdout and nothing else.
4. **Patching.** Insert a decorator and its imports into an existing `*.module.ts`. Compare an anchored
   string edit with `oxc-parser`; prefer the parser if it handles decorators on classes.
   Exit: the four results are written down and each later phase names the approach it uses.

## Phase 1: package skeleton and the matrix

Deliverables: `packages/tooling` and `packages/create` registered in `tsdown.config.ts`, `vitest.config.ts`
and `tsconfig.json`; the typed matrix; an `effex` bin whose `--help` lists the five commands, each a stub
that exits non-zero with "not implemented".

Verify: `pnpm typecheck`, `pnpm lint`, `pnpm build`, then run the built bin with `--help`. Unit: the matrix
has an entry for every `Capability`; every schema type named in it is a `SchemaType`.

## Phase 2: `create`

Behavior: `pnpm create @effex <name>` (and `effex create <name>`) prompts for package manager and runtime
(Node, Bun), then writes a minimal app that mirrors `apps/example-cli`: `package.json`, `tsconfig.json`
extending `@effex/config/ts-config.app.json`, `tsdown.config.ts` with `effexCompiler()`, `oxlint.config.ts`
extending `@effex/config/oxlint/app` (which wires `architecture.js` and `architecture-boundaries.js`),
`src/app.ts`, `src/main.ts`, one `plain` module, and a `schema` script. Dependencies follow "Where
`@effex/*` comes from".

Verify (live, Node): `effex create demo --effex-source <repo> --install`, then `pnpm typecheck`,
`pnpm lint`, `pnpm build` and `node dist/index.js` exit zero in the new directory. Bun: assert the generated
files only (Bun is not installed in this repository's toolchain). Unit: the generated third-party pins equal
this repository's; the `@effex/create` wrapper runs the same flow.

## Phase 3: `module:add`

Behavior: `effex module:add <name> [--capability <c>] [--adapter <a>]`; missing choices are prompted. Writes
`src/modules/<name>/<name>.module.ts` plus the layer folders the capability needs, patches `src/app.ts` with
`@UseModule(<Name>Module)`, and adds the adapter's `packages` to `package.json`. `<name>` accepts `user`,
`user.module` or `UserModule`, normalized to a kebab file name and a Pascal class name.

Templates (generated from the matrix; none read `process.env` at import time). Config-driven values (ports,
URLs, credentials) are injected with `{ inject, useFactory }` or `UseLayer` providers. Schema generation runs
inside the app in CLI mode (Phase 0, spike 3), where injected options resolve, so no template has to avoid
injection for the generator's sake.

- `plain`: an empty `@Module()`.
- `http`: `@UseHttp({ handlers: [...] })` with one `@Get` handler.
- `events`: `@UseEvents({ handlers: [...] })` with one `@On` handler.
- `messaging`: adapter `ws | socketio | kafka | custom`; `@UseMessaging({ adapter, handlers })` with one
  `@OnMessage` handler. `custom` generates a class implementing `MessagingAdapter` whose `consume` throws
  `NotImplemented`.
- `rpc`: adapter `grpc | trpc | soap | custom`; `UseRpc` or its shorthand. `custom` implements `RpcAdapter`,
  `serve` throws `NotImplemented`.
- `client`: adapter `fetch | grpc | kafka | custom`. `fetch` and `grpc` use `UseClient({ token, client })`:
  `fetchApi<Paths>` with a `Paths` placeholder, or `grpcClient({ client })` with a note to run
  `type:generate --type protobuf`. `kafka` uses `UseClient({ token, adapter })`. `custom` implements
  `ClientAdapter`.
- `cli`: `@UseCli({ handlers: [...] })` with one command handler.
- `health`: `@UseHealth({ probes })`.
- A transport with both directions (Kafka) generates one shared adapter module that both `UseMessaging` and
  `UseClient` select by token, because one adapter class serves both over one connection.

`NotImplemented` is generated into the module's `domain/errors/` as `not-implemented.errors.ts`. It is an
ordinary error class with no Effex import, so it satisfies the layer rules; custom adapters live in the
module's `infrastructure/`.

Verify (live): in an app made by Phase 2, run `module:add` for every capability and adapter in the matrix,
then `pnpm typecheck`, `pnpm lint` and `pnpm build`. Unit: name normalization; creating an existing module
fails without `--force`; patching `app.ts` and `package.json` is idempotent.

## Phase 4: `feature:add`

Behavior: `effex feature:add <feature> --module <name|name.module|NameModule>` adds a capability to an
existing module using Phase 0's patching approach and the matrix's `patch`. A pair is supported when the
matrix says so (for example `http` on a module without `UseHttp`; `client` needs a token name). An
unsupported pair, a missing module or a duplicate feature exits non-zero with an actionable message that
names what is supported. It also adds the packages the feature needs.

Verify (live): `feature:add http --module user` on an app from Phase 3 patches `user.module.ts` and the app
typechecks. Unit: unsupported pair, duplicate feature, unknown module, each with its exact message.

## Phase 5: generic `MessagingClient` (separate change in `@effex/client`)

A prerequisite for the AsyncAPI half of `type:generate`. Change `MessagingClient<T>` (one payload type for
every destination) to a channel map:

```ts
interface MessagingClient<Channels extends object = Record<string, unknown>> {
  publish<D extends keyof Channels & string>(message: {
    readonly destination: D;
    readonly payload: Channels[D];
    readonly key?: MessageBytes;
    readonly headers?: MessageHeaders;
  }): Effect.Effect<void, unknown>;
}
```

The constraint is `object`, not `Record<string, unknown>`, so a generated `interface Channels` (which has no
index signature) satisfies it. `MessagingPublication`, `messagingClient` and `interceptMessagingClient` take
the same generic; the codec stays `MessagingCodec<unknown>`. The default keeps today's behavior (any
destination, any payload), so omitting `Channels` still works. Migrate callers (`packages/client-kafka`,
`packages/messaging-kafka`, `apps/example-kafka`, and the `client`, `messaging` and `client-kafka` READMEs) in
the same change; there is no backward-compatibility requirement.

Verify: `pnpm check`. A type test: with an `interface Channels { "orders.created": OrderCreated }`,
`publish` rejects a wrong payload and an unknown destination, and accepts anything without `Channels`.

## Phase 6: `type:generate`

Behavior: `effex type:generate --type <openapi | protobuf | asyncapi> --schema <path> [--out <path>]`.

- `openapi`: read the JSON document, call `generateApiPaths`, write `src/generated/paths.ts` (default).
  Needs `@effex/client-fetch`.
- `protobuf`: run `proto-loader-gen-types --grpcLib=@grpc/grpc-js --outDir <out> <schema>` through the
  project's installed `@grpc/proto-loader`. Default `src/generated/grpc`.
- `asyncapi`: needs Phase 5. Parse with `@asyncapi/parser`. Effex's own AsyncAPI emits `receive` operations,
  and Modelina generates only messages reachable from an operation it understands, so do not depend on
  operations: read every message from the parsed channels, hand each message's payload schema to
  `@asyncapi/modelina` (`TypeScriptGenerator`, `modelType: "interface"`, string-union enums, no `Map` for
  additional properties) with the message id as its name, and write
  `export interface Channels { "<channel address>": <Payload>; ... }`. Default `src/generated/channels.ts`.
  Modelina and the parser are dependencies of `@effex/tooling` only.
- An unknown `--type`, an unreadable file or a document that does not parse fails with a message that names
  the file and the supported types.
- The generated app's Oxlint and Oxfmt configuration excludes `src/generated`.

Verify: `openapi` output matches the fixture in `packages/client-fetch/test/generated` and typechecks against
`fetchApi<Paths>`. `protobuf` output on `packages/client-grpc/test/greeter.proto` typechecks against
`grpcClient`. `asyncapi`: a round trip: take the AsyncAPI document Effex generates for `apps/example-kafka`
(from the existing `getAsyncAPI`, or Phase 7's generator once moved), run `type:generate --type asyncapi`, and
typecheck `MessagingClient<Channels>` publishing the example's payload; also a wrong payload fails to
typecheck. Unit: each error case.

## Phase 7: schema generators move into the tooling

Moves every schema generator out of the runtime packages and adds the missing one. The metadata they read
stays where it is; only the document-producing code moves.

| Schema           | Reads                                                                                                        | Today                                            | Action                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `proto`          | `rpcDeclarations`, the gRPC compile plan (`compilePlan` in `@effex/rpc-grpc`, also used at runtime to serve) | `RpcAdapterDefinition.describe`, `getProtoFiles` | `compilePlan` is not exported today: add it to the package's public entry for the tooling, then delete `describe` and `getProtoFiles`. |
| `openapi` (tRPC) | tRPC procedures (`trpcMethods`, used at runtime)                                                             | `trpcOpenApi` inside `describe`                  | Move the document builder to the tooling; export only what runtime needs.                                                              |
| `wsdl`           | SOAP registrations                                                                                           | `describe` returns the configured `wsdl` string  | Tooling returns the WSDL the adapter is configured with.                                                                               |
| `asyncapi`       | `messagingDeclarations`, `schemaMetadata`                                                                    | `getAsyncAPI` in `@effex/schema/messaging`       | Move to the tooling; delete `getAsyncAPI`.                                                                                             |
| `openapi` (HTTP) | HTTP route metadata, `schemaMetadata.payload` and response models, `Operation`                               | none                                             | New: emit an OpenAPI 3.1 document from declared routes and schemas. Reads metadata only; serves no UI.                                 |
| `graphql`        | resolver metadata                                                                                            | none                                             | Added by Task 12.                                                                                                                      |

Delete `RpcModule.getSchemas`, `RpcAdapterDefinition.describe`, `getProtoFiles` and `getAsyncAPI`, and update
their READMEs and tests; there is no backward-compatibility requirement. Keep their tests' assertions by
moving each test to the tooling against the same fixtures.

Verify: each moved generator produces byte-identical output to the old one on the same fixture before the
old one is deleted (assert once, then delete). The HTTP generator: a unit test on a module with routes and
schemas yields the expected OpenAPI document, and the output validates as OpenAPI 3.1 and feeds
`generateApiPaths` without error.

## Phase 8: `schema:generate`

Behavior: `effex schema:generate <schema-type> --module <name|name.module|NameModule> [--out <path>]`.
`schema-type` is one of `openapi | proto | wsdl | asyncapi | graphql`. The command builds the project if
needed and runs its CLI entry in CLI mode (Phase 0, spike 3). Inside the app, the tooling's `SchemaModule`
(exported by `@effex/tooling`, a dev dependency, imported only by `src/cli.ts`'s `CliRoot`) holds a
`@UseCli` command that collects declarations from the whole composition root (so a shared adapter selected
by token still resolves its definition), filters them to the requested module's owner, and prints the files
as JSON. `create` and `module:add` scaffold `src/cli.ts` and the `CliRoot`; the generators in Phase 7 are
the code that command calls.

- **Support check first.** Compare the module's capabilities and adapters with the matrix. If none supports
  the type, fail with the missing capability and the types the module does support. Example: `openapi` on a
  module with only `UseMessaging` names `http` and `rpc` with `trpc` and lists `asyncapi`.
- **Output.** Each generator returns `readonly { path: string; content: string }[]` (gRPC returns one file
  per proto, others one). Default location `schemas/<module>/<file>` (`<name>.openapi.json`, `<name>.proto`,
  `<name>.wsdl`, `<name>.asyncapi.json`). JSON is written with two-space indent and a trailing newline. A
  file that exists fails without `--force`. With `--out -` the content goes to stdout.
- It opens no listener and starts nothing.

Verify: unit: `openapi` on a module without an OpenAPI-capable capability fails with the exact message;
`proto` on a gRPC module equals the checked-in proto fixture and no port is opened (assert with the port
free afterwards); a shared-token adapter selected by two modules resolves for both. Live: against
`apps/example-protocols` (tRPC OpenAPI, SOAP WSDL) and `apps/example-kafka` (AsyncAPI); check each generated
file against a fixture.

## Cross-cutting requirements

- Every template has a compile test: generate it, typecheck and lint it in a workspace-resolved temp
  directory with `--effex-source`, delete it. An API change then fails CI, not a user's project.
- Templates are chosen by the matrix, never copied per capability.
- Errors are actionable: they name the input, what is supported and the next command to try.
- Each command is a thin function over `lib/` and the generators; functions over 30 lines are review
  signals, and cognitive complexity stays within the configured Sonar limit.

## Definition of done

1. `pnpm check`, `pnpm docs:check` and `git diff --check` pass.
2. The roadmap's Task 17 checklist boxes are ticked only for behavior verified above.
3. `docs/PACKAGES.md` documents `@effex/tooling` and `@effex/create`; both packages have a README with a
   runnable example. `docs/ROADMAP.md` names the framework and template engine that were chosen.
4. The "Decisions to confirm" table is resolved or carried over explicitly, and the Spike results below are
   filled in.

## Risks

- Running generation inside the app (Phase 0, spike 3) is the riskiest piece. CLI mode starts no listeners
  but still acquires providers, so a `UseLayer` that opens a connection would open it. If spike 3 finds the
  hook context cannot reach every module's declarations, fall back to extending the headless
  `inspectModuleGraph` so it skips registrations that need injection and reports their options as unknown.
- Templates freeze unstable APIs. Counter: matrix-driven generation plus compile tests.
- Modelina, the AsyncAPI parser and `node-plop` are large. They stay in `@effex/tooling` and never enter a
  runtime dependency graph.
- Effex packages are unpublished, so everything outside this repository depends on `--effex-source` until a
  release exists.

## Spike results

(empty until Phase 0 runs)
