# CLI scaffolding application plan

Executable plan for [Task 17 in the roadmap](../ROADMAP.md#task-17-cli-scaffolding). It is written to run in
a fresh context: every fact it relies on is stated here with its source, and every phase ends in a check you
can run. Read `AGENTS.md`, `packages/AGENTS.md` and `apps/AGENTS.md` at the repository root first. Work one
phase at a time, commit after each, and do not start a phase before the previous one passes its
verification.

## Goal

Build `apps/effex`: a prebuilt **application**, not a package, that scaffolds Effex apps and modules and turns
external schemas into client types. Commands: `create`, `module:add`, `feature:add`, `type:generate`.

It is the first production application built on the framework, so it is built **with** the framework: Effex
modules, DI, `@effex/cli` commands (`UseCli`), `errorHandlers`, `@effex/logger`, and the application layout
and lint rules every app follows (`apps/AGENTS.md`). Rule for the whole plan: when the app needs something
the framework lacks, fix the framework package and use it from the app; do not work around the gap inside
the app. Every gap found is a finding to record under "Spike results" and in the relevant package's README.

It is not the schema generator. Generating a schema from a module's metadata needs the user's running
application, so it is a command the user adds to their own CLI app: see the
[schema generation plan](./schema-generation.md) (a package, `@effex/schema-cli`). The two meet once:
`create` can scaffold the user's `src/cli.ts` after that package exists.

The pipeline across both plans:

1. Modules declare metadata with `@effex/schema` and their capability decorators.
2. A pre-built command in the user's CLI app turns metadata into a schema (schema generation plan).
3. This application turns a schema, usually from an external service, into code (`type:generate`): the
   `Paths` interface for `fetchApi`, definitions for `grpcClient`, payload types and a `Channels` map for the
   async clients. It needs only the schema file, never the user's modules.

Non-goals: no UI, renderer or docs server; no new execution model; GraphQL, Database, Lock, Tasks and
Temporal choices appear only after their own tasks land.

## Decisions to confirm before publishing

These are recommendations, so implementation proceeds on them; only publishing waits.

| Decision           | Recommendation                                                                                                                                                                 | Why                                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Location           | `apps/effex`, `"private": false`, with `bin`                                                                                                                                   | An application, like the examples, but published.                                                                                                                                     |
| Published name     | One package, `@effex/create`, with two bins: `create` (what `pnpm create @effex <name>` runs) and `effex` (what `pnpm exec effex <command>` runs after it is a dev dependency) | The unscoped npm name `effex` belongs to another project (4.0.2), and `create-effex` was unpublished on 2026-11-25. One package, no wrapper. Run `npm view <name>` before publishing. |
| Command framework  | `@effex/cli` (dogfood), after Phase 1 closes its gaps                                                                                                                          | The app is the framework's first production use.                                                                                                                                      |
| Template engine    | `node-plop` (the library under Plop), embedded                                                                                                                                 | See "Template engine".                                                                                                                                                                |
| Bundling           | Bundle every `@effex/*` dependency and `effect` into `dist` with tsdown                                                                                                        | Effex packages are unpublished (`0.0.0`, `workspace:*`), so the app must ship standalone, and `pnpm dlx` starts faster with one file. Spike 4 measures it.                            |
| Stack in templates | tsdown, Oxlint, Oxfmt, Vitest, `@effex/config` profiles, `@effex/compiler` (tsrs)                                                                                              | This is what the repository uses. "Vite+" from the roadmap's first draft is not installed here, so templates do not use it unless you confirm it.                                     |

## Template engine

Compared on the needs that matter here: embeddable as a library, file insertion into existing files,
TypeScript custom actions, maintenance, and fit outside a Turborepo.

|                                     | Hygen                                                            | Plop (`node-plop`)                                             | Turborepo Gen (`@turbo/gen`)                        |
| ----------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------- |
| Last release                        | 6.2.11, September 2022                                           | plop 4.0.5 (January 2026), node-plop 0.32.3 (September 2025)   | 2.11.13, November 2026                              |
| Weekly downloads (2026-11-24 to 30) | about 476k                                                       | about 1.77M                                                    | about 2.35M                                         |
| Templates                           | EJS files with front matter (`to`, `inject`, `after`, `skip_if`) | Handlebars files; `add`, `addMany`, `modify`, `append` actions | Plop configs, run by the `turbo` binary             |
| Embeddable as a library             | Mainly a CLI binary                                              | Yes, `node-plop` has a programmatic API                        | No: needs the Turborepo CLI and a `turbo.json` repo |
| Custom logic                        | Limited to template scripts                                      | Actions are plain functions (TypeScript works)                 | Same as Plop, plus TS configs with no setup         |
| Fit for `create` outside a repo     | Weak (stale dependencies: `ora` 5, `chalk` 4)                    | Good                                                           | None: generators live inside a Turborepo workspace  |

Recommendation: **Plop, through `node-plop`**. Hygen has not been released since 2022. Turborepo Gen is Plop
plus workspace discovery and only runs inside a Turborepo, which Effex apps are not. Used as: `.hbs` templates
in `apps/effex/templates/<capability>/<adapter>/`, selected by the capability matrix; `addMany` writes a
template folder; custom TypeScript actions do patching and manifest edits. It sits behind one abstract
contract in infrastructure (see layout), so replacing it touches one folder. Plop does not replace the matrix
or the app's structure. If a spike finds `node-plop` too heavy (it pulls Handlebars and inquirer 9), the
fallback is writing template strings directly behind the same contract.

## Facts the plan depends on

Verified against the repository when this file was written.

**Repository rules**

- Node 24.11+ (24.x) or 26+, pnpm 12.23.0, TypeScript 7 beta. `pnpm check` = typecheck + lint + tests + build
  - format. Also run `pnpm docs:check` and `git diff --check`.
- One value export per implementation file (`effex/one-export-per-file`); type exports are free.
- An application follows `apps/AGENTS.md`; its lint profile is `app.rules` from `@effex/config/oxlint/app`,
  applied to `apps/*/src/**/*.ts` in `oxlint.config.ts`. The layout the rules enforce is in "Application
  layout" below. Reference apps: `apps/example-cli` (a CLI app), `apps/example-kafka`, `apps/example-protocols`.
- A new app is a workspace package under `apps/*` (`pnpm-workspace.yaml`) with `package.json`,
  `tsconfig.json` (extends `@effex/config/ts-config.app.json`, adds the `@effect/language-service` plugin)
  and `tsdown.config.ts` (`effexCompiler()` from `@effex/compiler`, `format: "esm"`); copy
  `apps/example-cli`. Root `tsconfig.json` already includes `apps/**/*.ts`. Root `vitest.config.ts` runs only
  `packages/**/*.test.ts` today, so add `apps/effex/test/**/*.test.ts` to its `include`.
- Generated code folders are excluded from Oxlint and Oxfmt (precedent: `packages/client-grpc/test/generated`,
  listed in `oxlint.config.ts`).
- `scripts/check-docs.mjs` checks links and backticked `packages/`, `apps/`, `docs/`, `scripts/` paths in
  `docs/ARCHITECTURE.md`, `PACKAGES.md`, `AGENT-GUIDE.md`, `ROADMAP.md`, `README.md` and `AGENTS.md`.
- Effex packages are not published (version `0.0.0`, `workspace:*`). A generated app outside this
  repository needs a source for `@effex/*`; see "Where `@effex/*` comes from".

**The CLI capability** (`@effex/cli`; `packages/cli/README.md`, `packages/cli/src/commands/flags.ts`)

- A command is a handler: `@On({ command, doc })` with `@Payload(fields)`; `UseCli({ handlers, errorHandlers })`
  registers it. The host provides `CliInvocation` (`name`, `version`, `args`) and `NodeServices.layer`.
- Every payload field becomes `Flag.String(name)` and is required. Missing today: optional flags, boolean
  flags (`--force`, `--install`), positional arguments. Effect's CLI has all three (`Flag`, `Argument` in
  `effect/cli`) and interactive `Prompt`s, so the framework gap is in `flags.ts`, not in Effect.
- A command handler is an ordinary service; it can run an Effect `Prompt` because `NodeServices.layer`
  provides `Terminal`.

**What exists to build on for generation**

| Need                  | Where                                                                                                                       | Behavior                                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| OpenAPI to `Paths`    | `generateApiPaths(document: unknown): string` from `@effex/client-fetch`                                                    | Returns the TypeScript source of the `Paths` interface.                                                             |
| `.proto` to types     | `proto-loader-gen-types` from `@grpc/proto-loader` 0.8.1                                                                    | `proto-loader-gen-types --grpcLib=@grpc/grpc-js --outDir=<dir> <file.proto>`; see `packages/client-grpc/README.md`. |
| AsyncAPI to types     | `@asyncapi/parser` and `@asyncapi/modelina`                                                                                 | Prototyped: payload interfaces from channel messages; see Phase 7.                                                  |
| Reference outputs     | `packages/client-fetch/test/generated`, `packages/client-grpc/test/greeter.proto` and `packages/client-grpc/test/generated` | Use as expected-output fixtures.                                                                                    |
| Runnable fixture apps | `apps/example-cli`, `apps/example-protocols`, `apps/example-kafka`, `apps/example-grpc`, `apps/example-uws`                 | Targets for live checks.                                                                                            |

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

**App layout the generated apps follow** (`apps/AGENTS.md`; working example `apps/example-cli`)

```text
src/app.ts                       composition root (@Module + @UseModule)
src/main.ts                      primary entrypoint
src/modules/<name>/<name>.module.ts
src/modules/<name>/{domain,application,infrastructure,presentation}/<code-kind>/...
src/contracts/{dtos,abstracts,consts}/
src/config/
src/infrastructure/<name>/
```

Feature modules cannot import one another. Domain has no external dependencies; application cannot import
Effex or Effect; infrastructure and presentation depend inward. Contracts are non-executable. Process
arguments, logging, exit codes and transport belong in the host (`main.ts`).

## Application layout (`apps/effex`)

The same rules apply to this app. Feature modules are the commands; shared infrastructure holds what they
share.

```text
apps/effex/
  package.json  tsconfig.json  tsdown.config.ts  README.md
  templates/<capability>/<adapter>/*.hbs        template files (data, not source)
  test/                                         unit and compile tests, fixtures
  src/
    main.ts            host: CliInvocation, NodeServices, exit codes, logging
    app.ts             composition root
    config/            tool settings (default output folders, version pins)
    contracts/
      consts/          the capability matrix (data), schema and package-manager enums
      dtos/            ModuleInput, GeneratedFile, FeatureRequest ...
      abstracts/       FileWriter, Patcher, TemplateRenderer, PackageManager, SchemaReader, Prompter
    infrastructure/
      filesystem/      FileWriter implementation: create-or-refuse, idempotent patch, diff output
      templates/       node-plop implementation of TemplateRenderer
      patching/        oxc-parser (or anchored-edit) implementation of Patcher
      manifest/        package.json and dependency edits, `--effex-source` resolution
      schemas/         SchemaReader implementations (OpenAPI JSON, .proto, AsyncAPI)
      prompts/         Prompter over Effect `Prompt`
    modules/
      create/          `create`: writes a new app
      module-add/      `module:add`
      feature-add/     `feature:add`
      type-generate/   `type:generate`
        each: domain/ (names, matrix rules, errors), application/ (use-case services, plain TypeScript,
        no Effex or Effect imports), presentation/ (the `@UseCli` command handlers and payloads,
        mapping use-case results to output and errors to exit codes)
```

Data shape first, used by every command: the **capability matrix** is a typed constant in
`contracts/consts/`, so `module:add` and `feature:add` cannot disagree.

```ts
type Capability = "http" | "events" | "messaging" | "rpc" | "client" | "cli" | "health" | "plain";

interface AdapterSpec {
  readonly name: string; // "grpc", "trpc", "soap", "kafka", "custom", ...
  readonly packages: readonly string[]; // dependencies the template needs
}

interface CapabilitySpec {
  readonly capability: Capability;
  readonly adapters: readonly AdapterSpec[]; // empty when the capability has none
  readonly templates: string; // folder under templates/
}
```

The patch step for `feature:add` is a `Patcher` implementation selected by capability, not a function in the
matrix, so the matrix stays data and `contracts/` stays non-executable.

## Where `@effex/*` comes from

`create`, `module:add` and `feature:add` write dependency entries. A published release uses the matching
version. Until then, and for every verification in this plan, the app accepts `--effex-source <path>` (default
unset, meaning registry versions). With it, each `@effex/*` dependency is written as
`link:<path>/packages/<name>`. Third-party versions are read from this repository's `package.json` files at
build time (Effect 4.1.4, tsdown 0.23.7, oxlint 1.93.0, oxfmt 0.78.0, vitest 5.1.0, typescript 7.1.0-beta,
tsrs 0.25.0-ts7.1.0-beta), so templates cannot drift. Commands that add dependencies print the install
command and run the detected package manager only with `--install`.

## Writing files

Two operations, two rules:

- **Create** a new file: refuse when it exists unless `--force`. Print every path written.
- **Patch** an existing file (`app.ts`, a module, `package.json`): allowed without `--force` because it is an
  intentional edit, but it must be idempotent (running twice changes nothing), print a unified diff, and
  refuse with the reason when its anchor is not found.

## Phase 0: spikes (decide, do not build)

Each spike writes a short result at the end of this file under "Spike results". Throw the code away.
Fixtures: the existing example apps; nothing needs to be generated first.

1. **Framework gaps.** Build a two-command probe in `apps/example-cli`'s shape with `@effex/cli`: one with a
   required flag, one that needs an optional flag, a boolean flag and a positional argument. Record exactly
   what fails today and sketch the smallest `@Payload` API that fits Effect's `Flag.optional`, `Flag.Boolean`
   and `Argument`. Also confirm a command name containing `:` parses.
2. **Template engine.** Run one `addMany` of a small `.hbs` folder, one `modify` and one custom TypeScript
   action through `node-plop`'s programmatic API. Record install size and whether the output survives
   `oxfmt`. If it does not fit, pick the direct-strings fallback.
3. **Patching.** Insert a decorator and its imports into an existing `*.module.ts`. Compare an anchored
   string edit with `oxc-parser`; prefer the parser if it handles decorators on classes.
4. **Bundling and publishing shape.** Build `apps/example-cli` with every `@effex/*` package and `effect`
   bundled (tsdown `deps.alwaysBundle`), including tsrs lowering of decorators, then run the single file with
   `node`. Record size, startup time, and whether a `bin` entry with a shebang works. Decide the `files` and
   `bin` of the published package.
5. **Lint fit.** Scaffold the empty `apps/effex` skeleton (Phase 2 layout, one stub command) and run
   `pnpm lint`; confirm the planned folders pass `app.rules` and see what the one-export and layer rules
   require of `templates/` and `test/`.

Exit: the five results are written down and each later phase names the approach it uses.

## Phase 1: close the `@effex/cli` gaps (change in `packages/cli`)

The framework change the app needs, delivered on its own: optional flags (a field whose schema accepts
`undefined` becomes `Flag.optional`), boolean flags, and positional arguments, following spike 1's API.
Required flags keep today's behavior. Update `packages/cli/README.md` and `docs/request-lifecycles.md` if the
payload section changes. Dispatch and validation behavior stay as described there ("Unknown flags and
missing required flags fail before dispatch").

Verify: new tests in `packages/cli/test/commands.test.ts`: optional present and absent, boolean flag on and
off, positional argument, unknown flag, missing required. `pnpm check`.

## Phase 2: application skeleton and the matrix

Deliverables: `apps/effex` per "Application layout" with `main.ts` (host: `CliInvocation`,
`NodeServices.layer`, exit code from the result), `app.ts`, empty feature modules each with a stub command that
exits non-zero with "not implemented", the typed matrix in `contracts/consts/`, and the abstract contracts.
Add `apps/effex/test/**/*.test.ts` to the root `vitest.config.ts` `include`. Logging goes through
`@effex/logger`; every failure maps to a message with a non-zero exit code in the host.

Verify: `pnpm typecheck`, `pnpm lint`, `pnpm build`, then `node apps/effex/dist/index.js --help` lists
`create`, `module:add`, `feature:add`, `type:generate`. Unit: the matrix has an entry for every `Capability`.

## Phase 3: `create`

Behavior: `effex create <name>` (and `pnpm create @effex <name>`) prompts for package manager and runtime
(Node, Bun), then writes a minimal app that mirrors `apps/example-cli`: `package.json`, `tsconfig.json`
extending `@effex/config/ts-config.app.json`, `tsdown.config.ts` with `effexCompiler()`, `oxlint.config.ts`
extending `@effex/config/oxlint/app` (which wires `architecture.js` and `architecture-boundaries.js`),
`src/app.ts`, `src/main.ts` and one `plain` module. When the schema generation package exists it also writes
`src/cli.ts` (see that plan). Dependencies follow "Where `@effex/*` comes from".

Verify (live, Node): `effex create demo --effex-source <repo> --install`, then `pnpm typecheck`, `pnpm lint`,
`pnpm build` and `node dist/index.js` exit zero in the new directory. Bun: assert the generated files only (Bun
is not in this repository's toolchain). Unit: the generated third-party pins equal this repository's.

## Phase 4: `module:add`

Behavior: `effex module:add --name <name> [--capability <c>] [--adapter <a>]` (a positional `<name>` once
Phase 1 provides it); missing choices are prompted. Writes `src/modules/<name>/<name>.module.ts` plus the
layer folders the capability needs, patches `src/app.ts` with `@UseModule(<Name>Module)`, and adds the
adapter's `packages` to `package.json`. `<name>` accepts `user`, `user.module` or `UserModule`, normalized to a
kebab file name and a Pascal class name.

Templates (selected by the matrix; none read `process.env` at import time). Config-driven values (ports, URLs,
credentials) are injected with `{ inject, useFactory }` or `UseLayer` providers.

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

`NotImplemented` is generated into the module's `domain/errors/` as `not-implemented.errors.ts`: an ordinary
error class with no Effex import, so it satisfies the layer rules. Custom adapters live in the module's
`infrastructure/`.

Verify (live): in an app made by Phase 3, run `module:add` for every capability and adapter in the matrix,
then `pnpm typecheck`, `pnpm lint` and `pnpm build`. Unit: name normalization; creating an existing module
fails without `--force`; patching `app.ts` and `package.json` is idempotent.

## Phase 5: `feature:add`

Behavior: `effex feature:add --feature <feature> --module <name|name.module|NameModule>` adds a capability to
an existing module using spike 3's patching approach. A pair is supported when the matrix says so (for
example `http` on a module without `UseHttp`; `client` needs a token name). An unsupported pair, a missing
module or a duplicate feature exits non-zero with an actionable message that names what is supported. It also
adds the packages the feature needs.

Verify (live): `feature:add --feature http --module user` on an app from Phase 4 patches `user.module.ts` and
the app typechecks. Unit: unsupported pair, duplicate feature, unknown module, each with its exact message.

## Phase 6: generic `MessagingClient` (separate change in `@effex/client`)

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

Verify: `pnpm check`. A type test: with an `interface Channels { "orders.created": OrderCreated }`, `publish`
rejects a wrong payload and an unknown destination, and accepts anything without `Channels`.

## Phase 7: `type:generate`

Behavior: `effex type:generate --type <openapi | protobuf | asyncapi> --schema <path> [--out <path>]`. Each
type is a `SchemaReader` plus a writer behind the abstract contracts.

- `openapi`: read the JSON document, call `generateApiPaths`, write `src/generated/paths.ts` (default). The
  app depends on `@effex/client-fetch`.
- `protobuf`: run `proto-loader-gen-types --grpcLib=@grpc/grpc-js --outDir <out> <schema>` through the target
  project's installed `@grpc/proto-loader`. Default `src/generated/grpc`.
- `asyncapi`: needs Phase 6. Parse with `@asyncapi/parser`. Effex's own AsyncAPI emits `receive` operations,
  and Modelina generates only messages reachable from an operation it understands, so do not depend on
  operations: read every message from the parsed channels, hand each message's payload schema to
  `@asyncapi/modelina` (`TypeScriptGenerator`, `modelType: "interface"`, string-union enums, no `Map` for
  additional properties) with the message id as its name, and write
  `export interface Channels { "<channel address>": <Payload>; ... }`. Default `src/generated/channels.ts`.
  Modelina and the parser are dependencies of this application only.
- An unknown `--type`, an unreadable file or a document that does not parse fails with a message that names
  the file and the supported types.
- A generated app's Oxlint and Oxfmt configuration excludes `src/generated`.

Verify: `openapi` output matches the fixture in `packages/client-fetch/test/generated` and typechecks against
`fetchApi<Paths>`. `protobuf` output on `packages/client-grpc/test/greeter.proto` typechecks against
`grpcClient`. `asyncapi`: a round trip: take an AsyncAPI document generated for `apps/example-kafka` (from
`getAsyncAPI` today, or the schema generation package's output once that plan lands), run
`type:generate --type asyncapi`, and typecheck `MessagingClient<Channels>` publishing the example's payload;
a wrong payload fails to typecheck. Unit: each error case.

## Phase 8: publish shape

Apply spike 4: `package.json` name, `bin` (`create`, `effex`), `files`, a built single-file `dist`, a
`README.md` that documents every command with a runnable example, and `docs/PACKAGES.md` (or an
applications section) documenting the app. Verify by packing the app (`pnpm pack`), installing the tarball in a
temp directory and running `create` and `module:add` from the installed bin.

## Cross-cutting requirements

- Every template has a compile test: generate it, typecheck and lint it in a workspace-resolved temp
  directory with `--effex-source`, delete it. An API change then fails CI, not a user's project.
- Templates are chosen by the matrix, never copied per capability.
- Errors are actionable: they name the input, what is supported and the next command to try.
- Use cases (`application/`) are plain TypeScript services with abstract contracts for everything external;
  tests run them against in-memory fakes of `FileWriter`, `Prompter` and the others.
- Functions over 30 lines are review signals, and cognitive complexity stays within the configured Sonar
  limit.

## Definition of done

1. `pnpm check`, `pnpm docs:check` and `git diff --check` pass.
2. The roadmap's Task 17 checklist boxes are ticked only for behavior verified above.
3. `apps/effex` has a README with a runnable example per command; `docs/ROADMAP.md` names the decisions that
   were taken.
4. Every framework gap the app hit is fixed in its package and recorded under "Spike results".
5. The "Decisions to confirm" table is resolved or carried over explicitly.

## Risks

- The app is the first production consumer, so it will find framework gaps. Phase 1 covers the known ones
  (optional, boolean and positional arguments); budget for more, and fix them in the packages.
- Templates freeze unstable APIs. Counter: matrix-driven generation plus compile tests.
- Bundling decorators lowered by tsrs into one file is unproven (spike 4).
- Modelina, the AsyncAPI parser and `node-plop` are large. They stay in this application, a prebuilt tool,
  and never enter a user's runtime dependency graph.
- Effex packages are unpublished, so everything outside this repository depends on `--effex-source` until a
  release exists.

## Spike results

(empty until Phase 0 runs)
