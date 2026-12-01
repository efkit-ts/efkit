# CLI scaffolding application plan

Executable plan for [Task 17 in the roadmap](../ROADMAP.md#task-17-cli-scaffolding). It is written for an
implementer with no prior context: decisions are made, facts are stated with their source, and every phase
lists the files to touch, the commands to run and what must pass. Do not redesign; follow the steps. If a
step contradicts the repository, stop and report the difference instead of improvising.

Nothing is published: every check is a local test (`--effex-source` pointing at this repository, and a locally
packed tarball in Phase 9).

Read first: `AGENTS.md`, `packages/AGENTS.md`, `apps/AGENTS.md`. Work one phase at a time, run the phase's
checks, commit, then start the next. Schema generation is a separate plan
([schema generation plan](./schema-generation.md)); the two are independent.

## Goal and design (decided)

**Approval for breaking changes in framework packages:** the user decided that backward compatibility is not
needed; this overrides the "preserve exports" line of `AGENTS.md` for the changes listed in Phases 0, 1 and 7.

`apps/effex` is a prebuilt **application**, not a package: it scaffolds Effex apps and modules and turns
external schemas into client types. It is the first production application built on the framework, so it is
built **with** the framework: modules, DI, `@effex/cli` commands, `errorHandlers`, `@effex/logger` with the new
`@effex/logger-consola`, and the application layout and lint rules of `apps/AGENTS.md`. When the app needs
something the framework lacks, fix the framework package (Phases 0 to 2) and use it; never work around it in
the app.

Commands (flags only; positional arguments are not part of v1):

| Command         | Flags (`*` = required)                                                                         | Does                                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `create`        | `*--name`, `--cli`, `--runtime`, `--package-manager`, `--effex-source`, `--install`, `--force` | writes a minimal app                                                                                             |
| `module:add`    | `*--name`, `--capability`, `--adapter`, `--effex-source`, `--install`, `--force`               | writes `src/modules/<name>/` and wires it into `src/app.ts`                                                      |
| `feature:add`   | `*--feature`, `*--module`, `--adapter`, `--effex-source`, `--install`                          | adds a capability to an existing module                                                                          |
| `type:generate` | `*--type`, `*--schema`, `--header`, `--out`, `--force`                                         | writes client types from a schema given as a file path or an http(s) URL (JSON or YAML for OpenAPI and AsyncAPI) |

`pnpm create @effex demo` runs the `create` bin, which turns `demo` into `create --name demo`. Prompts: a
required-looking choice that is missing (`--capability`, `--adapter`, `--runtime`, `--package-manager`) is
asked with Effect's `Prompt` when stdin is a TTY and fails with "missing --<flag> (non-interactive)" when it
is not. `--yes` is not needed.

Decisions (do not revisit):

1. **Location and shape:** `apps/effex`, layout in "Application layout". Published as one package named
   `@effex/create` with two bins, `create` (`dist/create.js`, built from `src/cli.ts`) and `effex` (`dist/index.js`, built from `src/main.ts`). The unscoped npm
   name `effex` belongs to another project (version 4.0.2) and `create-effex` was unpublished on 2026-11-25.
   The names are provisional.
2. **Command framework:** `@effex/cli`. It needs three framework changes first: colon in command names,
   optional flags, boolean flags (Phases 0 and 1).
3. **Rendering:** `node-plop`'s Handlebars host. Verified: `const plop = await nodePlop();
   plop.renderString("Hello {{pascalCase name}} {{kebabCase name}}", { name: "user list" })` returns
   `Hello UserList user-list` (node-plop 0.32.3, about 24 MB installed). Only `renderString` and its built-in
   case helpers are used; reading and writing files is the app's own `FileWriter`, because the file rules below
   differ from Plop's actions. Hygen (last release 2022) and Turborepo Gen (needs a Turborepo) were rejected.
4. **Patching:** anchored string edits, no parser. A patch inserts text at a documented anchor and refuses with
   a clear message when the anchor is missing.
5. **Bundling:** only the `@effex/*` packages are bundled into `dist` (tsdown `deps.alwaysBundle:
   [/^@effex\//]`); they are listed in `devDependencies` of `apps/effex` so the published manifest does not ask
   npm for unpublished packages. `effect`, `@effect/platform-node`, `consola`, `node-plop`, `@asyncapi/parser`
   and `@asyncapi/modelina` stay external runtime `dependencies`. Verified in Phase 9.
6. **Stack in generated apps:** tsdown, Oxlint, Oxfmt, Vitest, `@effex/config` profiles, `@effex/compiler`.
   The roadmap's early "Vite+" is not installed in this repository, so it is not used.
7. **Logger:** the application and every CLI-style generated app use `@effex/logger-consola` by default
   (Phase 2).
8. **Where `@effex/*` comes from in generated apps:** without `--effex-source`, `"latest"` (never exercised while nothing is published; unit-tested as text only);
   with `--effex-source <path>`, `link:<absolute path>/packages/<name>`. The linked repository must be built
   (`pnpm build` there) because package exports point at `dist`.

## Facts (verified)

**Repository rules**

- Node 24.11+ (24.x) or 26+, pnpm 12.23.0, TypeScript 7 beta. `pnpm check` = typecheck + lint + tests + build +
  format; also run `pnpm docs:check` and `git diff --check`. Root `pnpm build` builds only the packages listed
  in `tsdown.config.ts`; an app is built with `pnpm --filter <name> build`.
- One value export per implementation file (lint rule `effex/one-export-per-file`); type exports are free.
- To add a package, copy `packages/client-fetch`: `package.json` (with `"build:types": "tsrs -p
  tsconfig.build.json"`), `tsconfig.build.json`, `README.md`, `src/`, `test/`; register it in the root
  `tsdown.config.ts` and `vitest.config.ts` (add the name to the name list at the top of each) and in
  `tsconfig.json` `paths`; then `pnpm install --prefer-offline`.
- An app lives in `apps/<name>`, is a pnpm workspace package, and copies `apps/example-cli`: `package.json`,
  `tsconfig.json` (extends `@effex/config/ts-config.app.json`, adds the `@effect/language-service` plugin) and
  `tsdown.config.ts` (`effexCompiler()` from `@effex/compiler`, `format: "esm"`). Its `src` is linted with
  `app.rules` (`oxlint.config.ts` override for `apps/*/src/**/*.ts`) and typechecked by the root `pnpm typecheck`
  (`include` covers `apps/**/*.ts`).
- The root `vitest.config.ts` runs only `packages/**/*.test.ts`. Phase 3 adds `apps/effex/test/**/*.test.ts` to
  its `include`. Decorators in tests are lowered by the tsrs plugin.
- Generated code folders are excluded from Oxlint/Oxfmt (precedent: `packages/client-grpc/test/generated` in
  `oxlint.config.ts`).
- `scripts/check-docs.mjs` checks every link and backticked `packages/`, `apps/`, `docs/`, `scripts/` path in
  `docs/ARCHITECTURE.md`, `PACKAGES.md`, `AGENT-GUIDE.md`, `ROADMAP.md`, `README.md`, `AGENTS.md`.

**The CLI capability** (`@effex/cli`; the README's decorator names are stale, trust this list)

- `@Command({ command })` and `@Doc(text)` from `@effex/cli`; flags with `@Payload({ key: schema })` from
  `@effex/schema/cli`; register with `UseCli({ handlers, errorHandlers })` from `@effex/cli`. A handler is
  `class { handle(context: CommandContext<CommandPayload<typeof fields>>) {} }` and may return a value, a
  Promise or an Effect. Reference: `apps/example-grpc/src/cli.ts`.
- Host: `createApplication(Root, { config: { logger: { level } } })` piped through
  `Effect.provideService(CliInvocation, { name, version, args: process.argv.slice(2) })` and
  `Effect.provide(NodeServices.layer)` (`@effect/platform-node`), run with `NodeRuntime.runMain`, which sets
  a non-zero exit code on failure.
- Today (`packages/cli/src/commands/flags.ts`): every payload field becomes `Flag.String(name)`, is required,
  and is decoded with `Schema.toCodecStringTree`; command names must match `/^[a-zA-Z][a-zA-Z0-9_-]*$/`
  (`packages/cli/src/commands/name.ts`, used by `decorators/command.ts`); flag syntax is `--key=value`.
  Effect's CLI has `Flag.optional` (yields `Option`), `Flag.Boolean`, `Prompt`, and accepts `module:add` as a
  subcommand name (verified).
- In-process test harness: `run(root, args)` in `packages/cli/test/commands.test.ts`.

**Generation inputs**

| Need               | Where                                                                                                                    | Behavior                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| OpenAPI to `Paths` | `generateApiPaths(document: unknown): string`, `@effex/client-fetch`                                                     | Returns the TypeScript source of `export interface Paths ...`.                                                      |
| `.proto` to types  | `proto-loader-gen-types` (`@grpc/proto-loader` 0.8.1)                                                                    | `proto-loader-gen-types --grpcLib=@grpc/grpc-js --outDir=<dir> <file.proto>`; see `packages/client-grpc/README.md`. |
| AsyncAPI to types  | `@asyncapi/parser`, `@asyncapi/modelina` (prototyped)                                                                    | See Phase 8.                                                                                                        |
| Reference outputs  | `packages/client-fetch/test/generated`, `packages/client-grpc/test/greeter.proto`, `packages/client-grpc/test/generated` | Expected-output fixtures.                                                                                           |

**Template sources** (a template is the cited file with names substituted; keep its imports and call shapes)

| Capability / adapter              | Copy from                                                                                                       |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| http                              | `apps/example-uws/src/modules/greeting/greeting.module.ts` and `presentation/handlers/get-greeting.handlers.ts` |
| events                            | `apps/example-uws/src/modules/greeting/presentation/handlers/greeting-events.handlers.ts`                       |
| messaging / socketio, rpc / trpc  | `apps/example-protocols/src/modules/greeter/greeter.module.ts` and its `presentation/handlers/`                 |
| messaging / kafka, client / kafka | `apps/example-kafka/src/modules/orders/orders.module.ts` and its handlers                                       |
| rpc / grpc                        | `apps/example-grpc/src/modules/greeter/greeter.module.ts` and `presentation/handlers/say-hello.handlers.ts`     |
| client / fetch                    | `packages/client-fetch/README.md` (`UseClient({ token, client: fetchApi<Paths>({ baseUrl }) })`)                |
| client / grpc                     | `packages/client-grpc/README.md` (full `grpcClient({ client, address, credentials, timeout })`)                 |
| cli                               | `apps/example-grpc/src/cli.ts`                                                                                  |
| health                            | `UseHealth` in `packages/health/README.md`                                                                      |

Out of v1 (not scaffolded): `messaging/ws` (needs an HTTP module in the same module), GraphQL, Database, Lock,
Tasks, Temporal.

**App layout rules** (`apps/AGENTS.md`)

```text
src/app.ts                       composition root (@Module + @UseModule)
src/main.ts                      primary entrypoint (host: args, logging, exit codes)
src/modules/<name>/<name>.module.ts
src/modules/<name>/{domain,application,infrastructure,presentation}/<code-kind>/...
src/contracts/{dtos,abstracts,consts}/
src/config/
src/infrastructure/<name>/
```

Feature modules cannot import each other. Domain has no external dependencies; application cannot import Effex
or Effect; contracts are non-executable (types and constants only). Handler files are
`presentation/handlers/<name>.handlers.ts`.

## Application layout (`apps/effex`)

```text
apps/effex/
  package.json  tsconfig.json  tsdown.config.ts  README.md  .effex-templates (empty marker file)
  templates/<capability>/<adapter|default>/
      imports.hbs  declarations.hbs  decorators.hbs  packages.json  files/**/*.hbs
  test/                         unit tests, fixtures, compile tests
  src/
    main.ts                     effex bin host
        cli.ts                      create bin host (turns `demo` into `create --name demo`); `src/cli.ts` is an allowed app-root file, other new names are rejected by the layout lint
    app.ts                      composition root
    config/                     paths.ts (templates dir), versions.ts is NOT here (see contracts/consts)
    contracts/
      consts/                   capabilities.ts (the matrix), versions.ts (pins)
      dtos/                     ModuleInput, GeneratedFile, Patch
      abstracts/                FileWriter, TemplateRenderer, Prompter, SchemaSource (abstract classes)
    infrastructure/
      filesystem/               FileWriter implementation (create, patch, diff)
      templates/                TemplateRenderer over node-plop
      prompts/                  Prompter over Effect Prompt
      logging/                  LoggingModule over @effex/logger-consola
            manifest/                 package.json dependency edits and --effex-source resolution
      schemas/                  SchemaSource implementations: file-source.ts, http-source.ts
    modules/
      create/ module-add/ feature-add/ type-generate/
        each: <name>.module.ts, domain/, application/ (plain TypeScript, no Effex or Effect imports),
        presentation/handlers/ (the @Command handlers that call the use cases)
```

Template folder contract (the matrix names the folder):

- `imports.hbs`: import lines, one per line.
- `declarations.hbs` (optional): module-level code between the imports and `@Module()`: tokens, constants, adapter
  definitions (the Kafka and tRPC examples need them).
- `decorators.hbs`: decorator lines that go under `@Module()`.
- `files/**/*.hbs`: extra files relative to `src/modules/<name>/`; the path itself is rendered (for example
  `presentation/handlers/list-{{kebabCase name}}.handlers.ts.hbs`), the `.hbs` suffix is dropped.
- `packages.json`: `{ "dependencies": ["@effex/http", ...], "devDependencies": [...] }` names only; versions come
  from `contracts/consts/versions.ts` and "Where `@effex/*` comes from".

Data available to templates: `name` (as typed), `pascalCase name`, `kebabCase name`, `camelCase name`,
`adapter`. The module file is always
`import { Module } from "@effex/core";\n<imports>\n\n<declarations>\n@Module()\n<decorators>\nexport class <Pascal>Module {}\n`.

The matrix (`contracts/consts/capabilities.ts`) is a typed constant; `module:add`, `feature:add` and the
compile tests all read it:

```ts
export type Capability =
  | "http"
  | "events"
  | "messaging"
  | "rpc"
  | "client"
  | "cli"
  | "health"
  | "plain";

export interface CapabilitySpec {
  readonly capability: Capability;
  readonly adapters: readonly string[]; // empty = no adapter choice (folder "default")
  readonly addable: boolean; // feature:add allowed (false for "plain")
  readonly detect: RegExp; // matches the decorator in an existing module, e.g. /@Use(Http)\(/
}
```

| Capability  | Adapters                           | addable | detect                      |
| ----------- | ---------------------------------- | ------- | --------------------------- |
| `plain`     | none                               | no      | n/a                         |
| `http`      | none                               | yes     | `/@UseHttp\(/`              |
| `events`    | none                               | yes     | `/@UseEvents\(/`            |
| `health`    | none                               | yes     | `/@UseHealth\(/`            |
| `cli`       | none                               | yes     | `/@UseCli\(/`               |
| `messaging` | `socketio`, `kafka`, `custom`      | yes     | `/@UseMessaging\(/`         |
| `rpc`       | `grpc`, `trpc`, `custom`           | yes     | `/@Use(Rpc\|Grpc\|Trpc)\(/` |
| `client`    | `fetch`, `grpc`, `kafka`, `custom` | yes     | `/@UseClient\(/`            |

`custom` adapters generate a class implementing `MessagingAdapter`, `RpcAdapter` or `ClientAdapter` in the
module's `infrastructure/` whose methods throw `NotImplemented`; `NotImplemented` is an ordinary error class
generated into the module's `domain/errors/not-implemented.errors.ts` (no Effex import). Kafka messaging and
Kafka client generate one shared adapter wiring as in `apps/example-kafka` (one adapter, `UseMessaging` and
`UseClient` select it by token).

## File rules

- **Create** a new file: refuse when it exists unless `--force`; print `created <path>`.
- **Patch** an existing file (`src/app.ts`, a module file, `package.json`): allowed without `--force` because it
  is an intentional edit; must be idempotent (a second run prints `unchanged <path>`), print a unified diff,
  and refuse with `cannot patch <path>: anchor "<text>" not found` when the anchor is missing.
- `src/app.ts` anchors: the import goes after the last line starting with `import `; the `@UseModule(<Pascal>Module)`
  line goes after the last existing `@UseModule(` line, or directly under `@Module()` when there is none.
- Module file anchors (for `feature:add`): imports after the last `import ` line; decorators directly above the
  line matching `/^(export )?class \w+Module\b/`.

## Where `@effex/*` comes from

`--effex-source <path>` writes each `@effex/<name>` dependency as `link:<absolute path>/packages/<name>`;
without it, `"latest"`. Third-party pins live in `contracts/consts/versions.ts` and equal this repository's:
`effect` 4.1.4, `@effect/platform-node` 4.1.4, `tsdown` 0.23.7, `oxlint` 1.93.0, `oxfmt` 0.78.0, `vitest`
5.1.0, `typescript` 7.1.0-beta, `tsrs` 0.25.0-ts7.1.0-beta, `consola` 3.4.2, `yaml` 2.9.1, plus per-adapter pins copied from
the template-source examples' `package.json` files. A unit test reads the repository's `package.json` files and
fails when a pin differs. Commands that add dependencies print `run: <pm> install` and run the package manager
only with `--install`.

## Phase 0: allow `:` in command names (change in `packages/cli`)

Skip if `packages/cli/src/commands/command-label.ts` exists (the schema generation plan does the same step).

1. Create `packages/cli/src/commands/command-label.ts`:

   ```ts
   const label = /^[a-zA-Z][a-zA-Z0-9_-]*(:[a-zA-Z][a-zA-Z0-9_-]*)*$/;

   /** A command name: words joined by single colons, e.g. `module:add`. */
   export function isCommandLabel(value: unknown): boolean {
     return (
       typeof value === "string" && label.test(value) && !Object.hasOwn(Object.prototype, value)
     );
   }
   ```

2. In `packages/cli/src/decorators/command.ts` use `isCommandLabel(model.command)` instead of
   `isCommandName(model.command)`; keep `isCommandName` for payload keys.
3. Tests in `packages/cli/test/commands.test.ts`: `@Command({ command: "module:add" })` dispatches for
   `run(Root, ["module:add", "--count=2"])`; `"a::b"` and `"a:"` throw `TypeError`.
4. Fix the stale names in `packages/cli/README.md` (`@On({ command })` becomes `@Command({ command })`;
   `Payload` comes from `@effex/schema/cli`).

Done when: `pnpm exec vitest run packages/cli` and `pnpm typecheck` pass.

## Phase 1: optional and boolean flags (change in `packages/cli`)

Types go in the existing `packages/cli/src/types/command.ts` (where `CommandFields` and `CommandPayload`
live); values in two new files, exported from `packages/cli/src/index.ts`:

```ts
// packages/cli/src/types/command.ts (additions and the widened CommandFields)
export interface OptionalField<
  S extends Schema.ConstraintDecoder<unknown> = Schema.ConstraintDecoder<unknown>,
> {
  readonly kind: "optional";
  readonly schema: S;
}
export interface SwitchField {
  readonly kind: "switch";
}
export interface CommandFields {
  readonly [key: string]:
    | Schema.ConstraintDecoder<unknown>
    | OptionalField
    | SwitchField
    | CommandFields;
}
// packages/cli/src/commands/optional.ts:  export function Optional<S extends Schema.ConstraintDecoder<unknown>>(schema: S): OptionalField<S>
// packages/cli/src/commands/switch.ts:    export const Switch: SwitchField = { kind: "switch" }
```

`CommandPayload` maps: schema -> its `Type`; `OptionalField<S>` -> `S["Type"] | undefined`; `SwitchField` ->
`boolean`. Usage: `@Payload({ name: Schema.String, adapter: Optional(Schema.String), force: Switch })`.

Behavior in `packages/cli/src/commands/flags.ts` (`group()`): for a marker, build the flag as
`Flag.optional(Flag.String(name))` (optional) or `Flag.Boolean(name)` (switch); schemas: optional ->
`Schema.optionalKey(Schema.toCodecStringTree(field.schema))`, switch -> `Schema.Boolean`. `Flag.optional` yields
an `Option`, so add a normalization step before decoding: walk the plan, replace each optional value by
`Option.getOrUndefined(value)` and delete the key when it is `undefined`; return `decode = (raw) =>
decodeStruct(normalize(raw))`. A `Switch` absent on the command line decodes to `false`. Required fields keep
today's behavior and error messages. Update `packages/schema/src/events/cli/payload.ts` types only if its
signature needs the widened `CommandFields` (it imports the type from `@effex/cli`).

Tests in `packages/cli/test/commands.test.ts`: optional present and absent (payload has the key or not);
switch given (`--force`) and absent (`false`); an optional with an invalid value fails validation with the
same error shape as a required one; unknown flag and missing required still fail before dispatch.
Update `packages/cli/README.md` (a short section "Optional and boolean flags") and
`docs/request-lifecycles.md` if its CLI section describes flags.

Done when: `pnpm exec vitest run packages/cli`, `pnpm typecheck`, `pnpm lint` pass.

## Phase 2: `@effex/logger-consola` (new package)

Mirror `packages/logger-pino`. Files:

```text
packages/logger-consola/package.json         name @effex/logger-consola, version 0.0.0, deps effect 4.1.4 and consola 3.4.2, devDependency @effex/logger workspace:*
packages/logger-consola/tsconfig.build.json  same as logger-pino
packages/logger-consola/README.md
packages/logger-consola/src/index.ts         export { makeConsolaLogger } from "./services/consola-logger.js";
packages/logger-consola/src/services/consola-logger.ts
packages/logger-consola/test/consola.test.ts
```

Register `logger-consola` in root `tsdown.config.ts` (copy the `logger-pino` entry), `vitest.config.ts` (copy the
`logger-pino` alias; keep `@effex/logger-consola` before `@effex/logger`) and `tsconfig.json` `paths`; run
`pnpm install --prefer-offline`.

Adapter (`consola-logger.ts`):

```ts
import type { ConsolaInstance } from "consola";
import { Logger } from "effect";

export function makeConsolaLogger(consola: ConsolaInstance): Logger.Logger<unknown, void> {
  return Logger.make((options) => {
    const { message, cause, annotations, spans } = Logger.formatStructured.log(options);
    const details = {
      ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
      ...(Object.keys(spans).length > 0 ? { spans } : {}), // check the type of `spans`; omit when empty
      ...(cause === undefined ? {} : { cause }),
    };
    const args = Object.keys(details).length > 0 ? [details] : [];
    switch (options.logLevel) {
      case "Fatal":
        consola.fatal(message, ...args);
        break;
      case "Error":
        consola.error(message, ...args);
        break;
      case "Warn":
        consola.warn(message, ...args);
        break;
      case "Info":
        consola.info(message, ...args);
        break;
      case "Debug":
        consola.debug(message, ...args);
        break;
      case "Trace":
      case "All":
        consola.trace(message, ...args);
        break;
      case "None":
        throw new TypeError("Cannot write an Effect log at level None");
    }
  });
}
```

(Check the field types of `Logger.formatStructured.log` as `makePinoLogger` does; keep the output quiet when there
are no annotations.) The README states: Effect's minimum level filters first; create consola with `level: 5` so
it does not discard what Effect accepts; the adapter never changes or closes the instance (copy the wording of
`packages/logger-pino/README.md`).

Tests (copy `packages/logger-pino/test/pino.test.ts`): a `consola.create({ level: 5, reporters: [{ log: (entry)
=> entries.push(entry) }] })` capture; assert `entry.type` is `fatal|error|warn|info|debug|trace` for the six
Effect levels with `References.MinimumLogLevel` set to `"Trace"`; Effect's minimum level drops lower levels; a
consola instance created with `level: 1` drops info; annotations arrive as the second argument; use through
`LoggerModule` from `@effex/logger` as the pino test does. Consola level numbers: fatal and error 0, warn 1, log 2,
info 3, debug 4, trace 5.

Docs: `docs/PACKAGES.md` (a section after `@effex/logger-pino` in the same shape), `README.md` package table row.

Done when: `pnpm exec vitest run packages/logger-consola`, `pnpm check`, `pnpm docs:check` pass.

## Phase 3: application skeleton

Create `apps/effex` per "Application layout" with stubs, plus:

- `package.json`: `"name": "@effex/create"`, `"version": "0.0.0"`, `"type": "module"`, `"bin": { "create":
  "dist/create.js", "effex": "dist/index.js" }`, `"files": ["dist", "templates", ".effex-templates"]`, scripts
  `"build": "tsdown"`, `"start": "node dist/index.js"`; `dependencies`: `@effect/platform-node` 4.1.4,
  `effect` 4.1.4, `consola` 3.4.2, `yaml` 2.9.1, `node-plop` 0.32.3, `@asyncapi/parser` and `@asyncapi/modelina` (latest at the
  time; record the versions). `devDependencies`: the `@effex/*` packages the app imports (`app`, `core`, `events`,
  `cli`, `schema`, `logger`, `logger-consola`, `client-fetch`) plus `@effex/compiler` and `@effex/config`, and
  everything the templates import for compile tests: `@effex/http`, `@effex/health`, `@effex/messaging`,
  `@effex/messaging-kafka`, `@effex/messaging-socketio`, `@effex/rpc`, `@effex/rpc-grpc`, `@effex/rpc-trpc`,
  `@effex/client`, `@effex/client-grpc`, `@effex/client-kafka`, `kafkajs`, `socket.io`, `@grpc/grpc-js`,
  `@grpc/proto-loader`, `@effect/tsgo` (copy versions from the example apps' `package.json` files).
- `tsdown.config.ts`: copy `apps/example-cli`; `entry: { index: "src/main.ts", create: "src/cli.ts" }`;
  `deps.alwaysBundle: [/^@effex\//, "effect", /^@effect\//]`; `banner: "#!/usr/bin/env node"` if tsdown supports it
  (otherwise add the shebang in the entry files; Phase 9 verifies the bin runs).
- `src/main.ts` (host) follows `apps/example-grpc/src/cli.ts` with `name: "effex"`, `version` from
  `package.json`, `config.logger.level: "Info"`; `src/cli.ts` is the same but rewrites `args`: when the first
  argument exists and does not start with `-`, `args = ["create", "--name", first, ...rest]`, else `["create",
  ...args]`.
- `src/infrastructure/logging/logging.module.ts`:
  `@Module({ visibility: "global" }) @UseLogger(makeConsolaLogger(consola.create({ level: 5 }))) export class
  LoggingModule {}`; `src/app.ts` imports it and the four feature modules.
- Four feature modules, each a stub `@Command` handler that throws `Error("not implemented")`, wired with
  `@UseCli({ handlers: [...] })` inside the module; a root `@UseCli({ handlers: [] })` is not needed.
- `contracts/consts/capabilities.ts` with the matrix above; `contracts/abstracts/*` with the four abstract
  classes (`FileWriter`, `TemplateRenderer`, `Prompter`, `SchemaSource`) and their DTOs; `config/paths.ts`
  finds `templates/` by walking up from `import.meta.url` until a directory contains `.effex-templates`.
- Add `"apps/effex/test/**/*.test.ts"` to `test.include` in `vitest.config.ts`.
- `pnpm install --prefer-offline`.

Done when: `pnpm typecheck`, `pnpm lint` pass; `pnpm --filter @effex/create build` succeeds; `node
apps/effex/dist/index.js --help` lists `create`, `module:add`, `feature:add`, `type:generate`; `node
apps/effex/dist/index.js create --name x` exits non-zero printing "not implemented"; a unit test asserts the
matrix has one entry per `Capability` and every non-empty `adapters` folder exists once templates exist (skip that
half until Phase 5).

## Phase 4: `create`

Behavior: writes into `<cwd>/<name>` (refuse when it exists and is non-empty unless `--force`). Files (rendered
from `templates/app/default/`, which uses the same folder contract but with paths relative to the project root):
`package.json`, `tsconfig.json` (extends `@effex/config/ts-config.app.json`, adds the `@effect/language-service`
plugin), `tsdown.config.ts` (`effexCompiler()`, `format: "esm"`), `oxlint.config.ts` (extends
`@effex/config/oxlint/app`; ignore patterns `**/dist/**`, `src/generated/**`), `.gitignore`, `src/app.ts`,
`src/main.ts`, `src/config/application.ts`, `src/modules/<name>/<name>.module.ts` is NOT created (the app starts
empty: `AppModule` has no imports). Model them on `apps/example-cli` (`package.json`, `tsconfig.json`,
`tsdown.config.ts`, `src/app.ts`, `src/main.ts`).

`--cli` switches `main.ts` to the CLI host of `apps/example-grpc/src/cli.ts`, adds
`src/infrastructure/logging/logging.module.ts` (consola, as Phase 3) and its dependencies. Without `--cli`, no
logger package is added. `--runtime node|bun` changes only the `start` script and `@types` dependency
(`@types/node` or `bun-types`); `--package-manager pnpm|npm|yarn|bun` only the printed install command.

Dependencies are written with the rules in "Where `@effex/*` comes from".

Verify (live, Node; run `pnpm build` at the repo root and `pnpm --filter @effex/create build` first, and again after any change to the app): in a temp directory,
`node <repo>/apps/effex/dist/index.js create --name demo --runtime node --package-manager pnpm --effex-source
<repo> --install`, then in `demo`: `pnpm typecheck` (script `effect-tsgo tsc --noEmit`, add it as a script
and `@effect/tsgo` to the devDependencies), `pnpm lint`, `pnpm build`, `node dist/index.js` all exit 0. Repeat with
`--cli`. Unit tests: with in-memory `FileWriter` and `Prompter` fakes, the written file list for each flag
combination; `--force` and the refuse-when-exists path; the version-pin test.

## Phase 5: `module:add`

Behavior per "Template folder contract" and "File rules": render `imports`/`decorators`, assemble the module
file, write `files/**` under `src/modules/<kebabCase name>/`, patch `src/app.ts`, add `packages.json`
dependencies to `package.json` (patch rules). `--name` accepts `user`, `user.module` or `UserModule`
(strip a `.module` or `Module` suffix, then kebab/Pascal). Missing `--capability`/`--adapter` are prompted
(Prompter) or fail non-interactively. A capability with adapters and no `--adapter` is an error listing them.

Create the template folders for every matrix entry, copying the sources in "Template sources". Required shapes:

- `http/default`: `@UseHttp({ handlers: [List<Pascal>Handler] })`, handler `presentation/handlers/list-<kebab>.handlers.ts`:
  `@Get("/<kebab>") export class List<Pascal>Handler { handle() { return HttpServerResponse.text("<kebab>"); } }`
  (imports `Get` from `@effex/http`, `HttpServerResponse` from `effect/http`).
- `events/default`: `@UseEvents({ handlers: [<Pascal>Handler] })`, handler with `@On("<kebab>.created")` from
  `@effex/events`.
- `health/default`: `@UseHealth({ probes: [] })`; `cli/default`: `@UseCli({ handlers: [<Pascal>Command] })` with a
  `@Command({ command: "<kebab>" })` handler printing one line (copy `apps/example-grpc/src/cli.ts`'s handler).
- `messaging/socketio|kafka`, `rpc/grpc|trpc`, `client/fetch|grpc|kafka`: copy from the cited example files.
  `client/grpc` must use the full constructor from `packages/client-grpc/README.md` (`client`, `address`,
  `credentials`, optional `timeout`), written against the names of the greeter fixture (`ProtoGrpcType`, `greeter.v1.Greeter`, `GreeterClient`; import path `../../generated/...`) with a comment telling the user to run `effex type:generate --type protobuf --schema <file>.proto` and edit the names.
- `*/custom`: the adapter class implementing the interface from `@effex/messaging` (`MessagingAdapter`),
  `@effex/rpc` (`RpcAdapter`) or `@effex/client` (`ClientAdapter`), every method throwing `new NotImplemented()`,
  plus `domain/errors/not-implemented.errors.ts`.
- `plain`: no imports, no decorators, no files.

Compile test (`apps/effex/test/compile.test.ts`): for every matrix entry (capability x adapter) except `client/grpc` (it needs generated types and is added to the test in Phase 8), generate into
`apps/effex/.generated/<capability>-<adapter>/` (git-ignored; delete after) as a full project via the Phase 4
`create` plus `module:add` with `--effex-source <repo root>`, then run `pnpm exec effect-tsgo tsc --noEmit -p
<that tsconfig>` and `pnpm exec oxlint -c <that oxlint config> <that src>`. Both must exit 0. The generated
`tsconfig.json` extends the repository's `@effex/config` profile; imports of third-party libraries resolve through
`apps/effex/node_modules` (devDependencies from Phase 3). Mark this test `slow` and run it with `pnpm exec
vitest run apps/effex/test/compile.test.ts`; it is part of Definition of done.

Unit tests: name normalization (`user`, `user.module`, `UserModule`, `user-list`, `user_list`); refusing an
existing module; patching `src/app.ts` and `package.json` is idempotent; missing anchor error text.

## Phase 6: `feature:add`

Behavior: `effex feature:add --feature <capability> --module <name> [--adapter <a>]`. Read
`src/modules/<kebab>/<kebab>.module.ts`; fail with `module "<x>" not found: expected <path>` if missing;
fail with `<Module> already uses <capability>` when the matrix `detect` regex matches; fail with
`feature "<x>" is not addable; choose one of: <list>` for `plain` or an unknown value. Otherwise render the
same template folder as `module:add`, write its `files/**` (create rules), patch the module file (imports and
decorators per "File rules"), and patch `package.json`.

Verify: unit: each error text above; the patch is idempotent; the patched module equals the one `module:add`
would have produced for the same capability (compare to a `module:add` of the capability on a fresh name,
ignoring the name). Live: in the Phase 4 `demo` app, `module:add --name user --capability plain`, then
`feature:add --feature http --module user`, then `pnpm typecheck`, `pnpm lint`, `pnpm build` exit 0. The
compile test of Phase 5 also runs `feature:add` for every addable entry on a `plain` module.

## Phase 7: generic `MessagingClient` (change in `packages/client`)

Prerequisite for the AsyncAPI half of `type:generate`. Today (`packages/client/src/types/messaging.ts`)
`MessagingClient<T>` has one payload type for every destination. Change it to a channel map and update
every caller in the same change (no backward compatibility):

```ts
export type MessagingPublication<Channels extends object = Record<string, unknown>> = {
  [D in keyof Channels & string]: {
    readonly destination: D;
    readonly payload: Channels[D];
    readonly key?: MessageBytes;
    readonly headers?: MessageHeaders;
  };
}[keyof Channels & string];

export interface MessagingClient<Channels extends object = Record<string, unknown>> {
  publish(message: MessagingPublication<Channels>): Effect.Effect<void, unknown>;
}
```

The mapped union pairs each destination with its own payload (a generic `D` would accept a union destination
with another channel's payload). `messagingClient` and `interceptMessagingClient` (same package) take the same generic; `MessagingPublication` becomes the union above (today it is `{ destination, payload: T, key?, headers? }`);
`MessagingCodec` stays untyped. `Channels extends object` (not `Record<string, unknown>`) lets a generated
`interface Channels` satisfy it. Callers to update (find with `rg -n "MessagingClient|MessagingPublication|
messagingClient|interceptMessagingClient" packages apps docs`): `packages/client-kafka`,
`packages/messaging-kafka`, `apps/example-kafka`, the READMEs of `client`, `messaging`, `client-kafka`. Wherever
`MessagingClient<Order>` meant "payload type Order", write `MessagingClient<{ [destination: string]: Order }>`
(or a named channel map).

Tests: type tests with `expectTypeOf` or `// @ts-expect-error` in `packages/client/test`: with `interface
Channels { "orders.created": OrderCreated }`, `publish({ destination: "orders.created", payload })` compiles, a wrong payload, an unknown destination, and a destination from one channel with another channel's payload do not; with no type argument anything compiles.

Done when: `pnpm check` passes.

## Phase 8: `type:generate`

Flags: `--type openapi|protobuf|asyncapi`, `--schema <path | url>`, optional `--header`, `--out`, `--force`.
Each type is a use case (plain TypeScript in `modules/type-generate/application/`) over the abstract
`SchemaSource`, plus a writer; defaults: `openapi` -> `src/generated/paths.ts`, `protobuf` ->
`src/generated/grpc/`, `asyncapi` -> `src/generated/channels.ts`. Existing outputs follow the create rules.
Errors: `Unknown type "<x>"; supported: openapi, protobuf, asyncapi`; `cannot read <path>`; `cannot download
<url>: <reason>`; `<location> is not valid <type>: <reason>`.

**Schema sources (file or download).** `SchemaSource.read(location, { header? }): Promise<string>` returns the
text. A `location` starting with `http://` or `https://` is downloaded by `infrastructure/schemas/http-source.ts`;
anything else is a file path read by `file-source.ts` (no other URL scheme is accepted: a `file:` URL fails with
`unsupported schema location "<x>"`). Download rules (decided):

- Node's global `fetch`, redirects followed, `AbortSignal.timeout(30000)` (the timeout comes from
  `config/`, so tests can shorten it), response body limited to 10 MiB (fail with `cannot download <url>: larger
  than 10 MiB`), non-2xx fails with `cannot download <url>: HTTP <status>`, network errors keep their message.
  `Content-Type` is ignored: the text is parsed as YAML/JSON by the use case.
- `--header "Name: value"` adds one request header (for example `Authorization: Bearer ...`); a value without a
  colon fails with `--header must look like "Name: value"`. The value is never printed or logged. One header only
  while `@effex/cli` flags cannot repeat.
- `protobuf` needs files on disk: a downloaded `.proto` is written to a temp directory
  (`fs.mkdtemp` under `os.tmpdir()`), the generator runs on it, and the directory is removed in a `finally`.
  A downloaded proto that `import`s other files fails inside the generator; report its output verbatim.
- Tests use a local `node:http` server on port 0 (no real network): 200 with JSON, 200 with YAML, 404,
  a redirect, an oversized body, no response (with a short timeout), and a request that must carry the header
  (the server echoes failure with 401 when it is missing). Unit tests for the use cases use an in-memory
  `SchemaSource` fake.

- **openapi:** read the text through `SchemaSource` (a path or URL, `.json`, `.yaml` or `.yml`; always parse with `parse` from the `yaml` package, since YAML 1.2 includes JSON), call `generateApiPaths`, write the string. Fixtures: a small OpenAPI document as `test/fixtures/openapi.json` and the same content as `test/fixtures/openapi.yaml`; the expected output is what `generateApiPaths` returns for it, checked in as
  `test/fixtures/paths.ts`, from both inputs (the two outputs must be identical), and `test/compile` typechecks it with `fetchApi<Paths>` (copy the use from
  `packages/client-fetch/test`).
- **protobuf:** spawn `<project>/node_modules/.bin/proto-loader-gen-types --grpcLib=@grpc/grpc-js --outDir <out> <file>` in the target directory (`<file>` is the path, or the downloaded temp file); if the binary is missing fail with `install @grpc/proto-loader in the
  project`. Test with `packages/client-grpc/test/greeter.proto` and compare the file list to
  `packages/client-grpc/test/generated`; typecheck against `grpcClient`.
- **asyncapi:** `@asyncapi/parser` `new Parser().parse(text)` (it accepts YAML and JSON text, so pass the text from `SchemaSource` unchanged) then `@asyncapi/modelina` `TypeScriptGenerator({
  modelType: "interface", enumType: "union" })`. Rules (decided):
  1. Collect messages from `document.channels().all()` (every channel, every message), not from operations
     (Effex emits `receive` operations and Modelina skips messages without a `send` operation).
  2. Message identifier: `message.id()`; payload interface name: PascalCase of it; on a name collision append
     the channel id; two identical collisions fail with an error naming both.
  3. Hand Modelina each message's payload schema as JSON (`message.payload().json()`); component `$ref`s are
     already dereferenced by the parser.
  4. `Channels` keys are the channel `address()` (fall back to `id()`); a channel with several messages maps
     to the union of their payload names; two channels with one address merge their unions.
  5. Output: the interfaces Modelina returns (with `export`), then `export interface Channels { "<address>":
     <Payload | Payload>; ... }`, sorted by address, one blank line between blocks.
     Verify (round trip): build an AsyncAPI 3 fixture by hand in `test/fixtures/asyncapi.json`, and the same document as `test/fixtures/asyncapi.yaml` (both inputs must give identical output), with two channels
     (`orders.created`, `orders.cancelled`; each with `receive`), run the command, compare to the checked-in
     `test/fixtures/channels.ts`, and compile `MessagingClient<Channels>` publishing to both channels (wrong payload
     and unknown destination fail via `// @ts-expect-error`). If Modelina's output differs from what the rules
     imply (enum style, `additionalProperties`), set the generator option instead of post-processing text.
- Generated apps (Phase 4 template) already ignore `src/generated` in Oxlint and Oxfmt.

In this phase also add the `client/grpc` case to the compile test: copy `packages/client-grpc/test/greeter.proto` into the generated project, run `type:generate --type protobuf`, then typecheck and lint.

Done when: `pnpm exec vitest run apps/effex`, `pnpm check` pass.

## Phase 9: local package shape (no publishing)

1. `pnpm --filter @effex/create build`; confirm `dist/index.js` and `dist/create.js` exist, start with a shebang and import no `@effex/*` specifier (`rg -n "from \"@effex/" apps/effex/dist` prints nothing); run both with `--help`.
2. `cd apps/effex && pnpm pack --pack-destination /tmp/effex-pack`; the packed `package.json` must list no `@effex/` entry under `dependencies` (`tar -xOf /tmp/effex-pack/*.tgz package/package.json`); install the tarball in an empty temp
   directory (`npm init -y && npm i /tmp/effex-pack/*.tgz`); run `npx create demo --effex-source <repo>` and
   `npx effex module:add --name user --capability plain` inside `demo`; both exit 0 and write files (so
   `templates/` is in the tarball).
3. `apps/effex/README.md`: every command with a runnable example and every flag; `docs/PACKAGES.md` gets an
   "Applications" note for `apps/effex`; `docs/ROADMAP.md` ticks the Task 17 boxes that now pass.

Done when: the tarball smoke test passes, then `pnpm check`, `pnpm docs:check`, `git diff --check`,
`pnpm benchmark:verify`.

## Definition of done

1. All phase "Done when" checks pass, plus `pnpm check`, `pnpm docs:check`, `git diff --check`.
2. `pnpm exec vitest run apps/effex` passes including the compile test.
3. The roadmap's Task 17 boxes are ticked only for behavior verified above.
4. Every framework gap found while building the app is fixed in its package and listed in
   `apps/effex/README.md` under "Framework changes this app required".

## Risks and fallbacks

- **Optional/boolean flag decoding (Phase 1)** depends on Effect CLI and Schema internals; if
  `Schema.optionalKey` or `Flag.optional` behave differently from the sketch, keep the public API
  (`Optional`, `Switch`, the payload types and the tests) and adapt the implementation.
- **node-plop:** only `renderString` is used. If installing it fails, replace the renderer with
  `handlebars` directly behind `TemplateRenderer`; templates and tests do not change (register the same
  `pascalCase`, `kebabCase`, `camelCase` helpers).
- **Compile test duration:** it generates and typechecks every matrix entry; run it per phase with a filter
  (`-t "<capability>"`) while developing, and the whole suite once before the commit.
- **Templates freeze unstable APIs;** the compile test is the guard, so a framework change fails CI here first.
- **Effex packages are unpublished,** so everything outside this repository depends on `--effex-source` until a
  release exists.
