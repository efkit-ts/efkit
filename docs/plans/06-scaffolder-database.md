# Plan 06: database choice in the scaffolder

**Status: plan.** Proposed work for [ROADMAP](../ROADMAP.md) item 06.
Orchestrator: [foundation 00–07](./foundation-00-07.md). Task 06.1 has no
dependency. 06.2 runs after plan 00 task 00.3, which migrates the scaffolder
templates to the `use`/`LazyOptions` forms; generated code uses those
forms. 06.3 needs plan 05 task 05.2; 06.4 needs 05.3 and 05.4.

## Every task ends the same way

Details: [per-task procedure](./foundation-00-07.md#per-task-procedure).

1. Targeted tests while iterating.
2. Docs edits listed per task.
3. ROADMAP: set the item 06 status paragraph to the task's **Status line**
   ([rules](./foundation-00-07.md#updating-the-roadmap)).
4. Adoption: `node .agents/skills/effect-api-table/scripts/refresh.mjs`, add
   the task's note, then `refresh.mjs --check`
   ([rules](./foundation-00-07.md#updating-the-adoption-tracker)).
5. After all edits, the [gate](./foundation-00-07.md#per-task-procedure):
   `pnpm exec oxfmt <changed files>`, `pnpm check`, `pnpm docs:check`,
   `refresh.mjs --check`. Then `git add <this task's files>`, then `git commit` with the task's message and
   `Roadmap 06.x.` in the body. `git status --short` must be empty.

No task here touches dispatch or DI, so there is no benchmark gate.

## Background

- The CLI app is [apps/efkit](../../apps/efkit/README.md). Follow
  [apps/AGENTS.md](../../apps/AGENTS.md) for every file you add: feature code
  in `src/modules/<name>/{presentation,application,infrastructure}/`, shared
  infrastructure in `src/infrastructure/<name>/`, shared contracts in
  `src/contracts/{dtos,abstracts,consts}/`, file suffixes `.handlers.ts`,
  `.service.ts`, `.abstract.ts`, `.dto.ts`. The `application/` layer cannot
  import Efkit or Effect.
- `module:add` today is one handler,
  [module-add.handlers.ts](../../apps/efkit/src/modules/module-add/presentation/handlers/module-add.handlers.ts).
  It declares `fields` (`name`, `capability`, `adapter`, `efkit-source`,
  `install`, `force`), selects a capability through `CapabilitySelector`
  ([capability-selector.service.ts](../../apps/efkit/src/infrastructure/prompts/services/capability-selector.service.ts)),
  and calls `ModuleScaffolder.addModule(input: ScaffoldInput)`
  ([module-scaffolder.service.ts](../../apps/efkit/src/infrastructure/scaffolding/services/module-scaffolder.service.ts)).
- `Prompter.choose(value, flag, choices)`
  ([choose.service.ts](../../apps/efkit/src/infrastructure/prompts/services/choose.service.ts))
  validates a supplied value. A missing value fails with
  `missing --<flag> (non-interactive)` when stdin is not a TTY; otherwise it
  runs `Prompt.Select`. Cancellation surfaces as `Terminal.QuitError`.
- `TemplateModuleScaffolder.write` renders
  `templates/<capability>/<variant>/{imports,declarations,decorators}.hbs`,
  `packages.json.hbs` and `files/**` with node-plop
  ([plop-renderer.service.ts](../../apps/efkit/src/infrastructure/templates/services/plop-renderer.service.ts)).
  It patches the module and `src/app.ts` with `patchModule`
  ([patch-module.lib.ts](../../apps/efkit/src/lib/patch-module.lib.ts)),
  merges dependencies into `package.json` using
  [versions.ts](../../apps/efkit/src/contracts/consts/versions.ts), checks
  every conflict before writing, and prints `run: <manager> install`.
- [createChainHandler](../../packages/events/src/events/create-chain-handler.ts)
  runs steps in order, passing each step's result to the next. Steps are DI
  providers (`@UseLayer`) with a `handle(value)` method. A failing step stops
  the chain.
- Tests: [scaffolding.test.ts](../../apps/efkit/test/scaffolding.test.ts)
  scaffolds into a temp directory with the real `NodeFileWriter`,
  `PlopRenderer` and `PackageInstaller`, and runs the built CLI with
  `execFileSync("node", ["apps/efkit/dist/index.js", ...])` after
  `pnpm --filter @efkit/create build`.
  [compile.test.ts](../../apps/efkit/test/compile.test.ts) builds and lints
  generated projects.
- `CommandLine` is `effect/process` (`import { CommandLine } from "effect/process"`).
  `CommandLine.display(words)` returns a display string that quotes words when
  needed. The `effect/cli` text prompt is `Prompt.String({ message })`.

## 06.1 Format displayed commands with `CommandLine`

**Goal.** Commands Efkit prints for the user are formatted by Effect. Commands
it runs keep structured arguments.

**Steps.**

1. In `TemplateModuleScaffolder.write`, replace
   ``console.log(`run: ${manager} install`);`` with
   ``console.log(`run: ${CommandLine.display([manager, "install"])}`);`` and add
   `import { CommandLine } from "effect/process";`.
2. Run `grep -rn "console.log(" apps/efkit/src`. Convert every other printed
   command the same way where the file may import Effect (infrastructure or
   presentation). For a file in an `application/` layer (for example
   [create.service.ts](../../apps/efkit/src/modules/create/application/services/create.service.ts)),
   leave it unchanged and name it in the commit body.
3. Add `"effect/process/CommandLine#display"` to `allowedUnstableApis` in the
   root [tsconfig.json](../../tsconfig.json), keeping the list sorted.

**Tests.** In scaffolding.test.ts:

1. In the existing test that spies on `console.log`, assert that one call
   received `"run: pnpm install"`.
2. A unit case: `CommandLine.display(["pnpm", "add", "a b"])` is not equal to
   `"pnpm add a b"` and contains `a b` inside quotes. This documents why the
   helper is used.

**Command.** `pnpm vitest run apps/efkit/test/scaffolding.test.ts`.

**Docs.** None. Output is unchanged for plain words.

**Status line.** `**Status.** Done: 06.1. Next: 06.2. Plan: [06](./plans/06-scaffolder-database.md).`
In item 06's **Effect adoption.** paragraph, change "Adopt `CommandLine`
(approved) to format commands for display" to "`CommandLine` (in use) formats
commands for display".

**Adoption.** Refresh, so `effect/process/CommandLine` becomes `in use`. Add
under **In use**:

> **Displayed commands:** `CommandLine.display` formats the commands the Efkit
> CLI prints; execution keeps structured `ChildProcess` arguments.

**Commit.** `refactor(efkit): format displayed commands with CommandLine`

## 06.2 Split `module:add` into a handler chain

**Goal.** Identical behavior, composed as
`createChainHandler(ResolveModuleOptions, ScaffoldModule)` so 06.3 can insert a
step.

**Steps.**

1. Move `fields` to
   `apps/efkit/src/modules/module-add/contracts/consts/module-add-fields.ts`
   as `export const moduleAddFields = { ... }`.
2. [scaffold.dto.ts](../../apps/efkit/src/contracts/dtos/scaffold.dto.ts): add

   ```ts
   export interface ModuleAddRequest {
     readonly input: ScaffoldInput;
     readonly database: string | undefined;
     readonly connection: string | undefined;
   }
   ```

3. `src/modules/module-add/presentation/handlers/resolve-module-options.handlers.ts`:
   `export class ResolveModuleOptions` with
   `handle(context: CommandContext<CommandPayload<typeof moduleAddFields>>)`.
   It contains the current handler body up to building the `ScaffoldInput`
   and returns `{ input, database: undefined, connection: undefined }`.
4. `.../handlers/scaffold-module.handlers.ts`: `export class ScaffoldModule`
   with `handle(request: ModuleAddRequest)` returning
   `scaffolder.addModule(request.input)`. Read the scaffolder with
   `yield* serviceKey(ModuleScaffolder)`, as today.
5. [module-add.handlers.ts](../../apps/efkit/src/modules/module-add/presentation/handlers/module-add.handlers.ts)
   keeps the exported name:

   ```ts
   export const ModuleAddHandler = createChainHandler(ResolveModuleOptions, ScaffoldModule);
   Command({ command: "module:add" })(ModuleAddHandler);
   Doc("Add a module to an Efkit application.")(ModuleAddHandler);
   Payload(moduleAddFields)(ModuleAddHandler);
   ```

   Import `createChainHandler` from the public entry that exports it
   (`grep -n "createChainHandler" packages/events/src/index.ts packages/events/src/chain.ts`).
   If `apps/efkit/package.json` lacks `@efkit/events`, add it and run
   `pnpm install`. If the type checker rejects the chain, read the
   `CheckedSteps` rules in create-chain-handler.ts. The first step must accept
   the event context, and each step must accept the previous step's output.

6. [module-add.module.ts](../../apps/efkit/src/modules/module-add/module-add.module.ts):
   add `@UseLayer(ResolveModuleOptions)` and `@UseLayer(ScaffoldModule)`.

**Tests.** No new behavior. One existing test must migrate:
[process.test.ts](../../apps/efkit/test/process.test.ts) calls
`invoke(new ModuleAddHandler(), {...})` directly (around line 346). A chain
handler resolves its steps through DI, so plain `new` throws
`Decorated method requires an instance constructed by Efkit DI`. Change that
test to dispatch through a DI-built instance. Either bootstrap a small module
with `@UseLayer(ResolveModuleOptions)`, `@UseLayer(ScaffoldModule)`,
`@UseLayer(ModuleAddHandler)` and the test's fake installer and scaffolding
providers, then call `app.get(ModuleAddHandler).handle(context)`, or dispatch
the `module:add` command through the CLI app the test already builds. Keep
every existing assertion, including `installer.calls` and the
`run: pnpm install` log.

Then run `pnpm --filter @efkit/create build` and `pnpm vitest run apps/efkit`.
Everything passes, including the CLI case that expects
`missing --capability (non-interactive)`.

**Docs.** None.

**Status line.** `**Status.** Done: 06.1, 06.2. Next: 06.3. Plan: [06](./plans/06-scaffolder-database.md).`

**Adoption.** Verify only. This task uses no new Effect API. Run
`refresh.mjs --check` and write `adoption: refreshed, no decision change` in
the commit body.

**Commit.** `refactor(efkit): compose module:add as a handler chain`

## 06.3 Database choice step and MikroORM scaffold

**Goal.** `module:add` accepts `--database` and `--connection`, prompts for
missing choices in a terminal, and generates a MikroORM connection, a starter
entity and a repository bound to the selected connection.

**Behavior.** Implement exactly this table.

| Flags                                                               | TTY                                                           | Non-TTY                                       |
| ------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------- |
| neither                                                             | prompt the ORM (`none` first), then the connection            | no database (today's behavior)                |
| `--database none`                                                   | no database                                                   | no database                                   |
| `--database none --connection x`                                    | fail `--connection requires a --database ORM`                 | same                                          |
| `--connection x` only                                               | prompt the ORM                                                | fail `missing --database (non-interactive)`   |
| `--database mikro-orm` only                                         | prompt existing connections plus `new`; for `new`, ask a name | fail `missing --connection (non-interactive)` |
| `--database mikro-orm --connection people`                          | reuse `people` if it exists; otherwise create it              | same                                          |
| unknown ORM                                                         | fail `Invalid --database "x"; choose: none, mikro-orm`        | same                                          |
| invalid connection name (not `/^[A-Za-z][A-Za-z0-9_-]*$/`)          | fail `Invalid --connection "x"`                               | same                                          |
| connection name already used by another ORM                         | fail `Connection "x" already uses <other orm>`                | same                                          |
| name with the same slug as an existing one (`people-a`, `people_a`) | fail `Connection "x" collides with existing connection "y"`   | same                                          |

Cancelling any prompt (`Terminal.QuitError`) fails the chain before
`ScaffoldModule` runs, so no file is written.

**File locations.** Generated files must pass the app architecture lint in
[architecture-app.js](../../packages/config/architecture-app.js) and
[architecture-conventions.js](../../packages/config/architecture-conventions.js):
`src/infrastructure/<name>/` may hold only `<name>.module.ts` at its root, and
a file in a code-kind folder `<kind>/` must be named `*.<kind>.ts` (as in the
existing `adapters/custom-rpc.adapters.ts` template). So connection files live
in `connections/*.connections.ts`, entity and table schemas in
`schemas/*.schemas.ts`, and repositories in `repositories/*.repositories.ts`.

**Generated files for a new connection `people` and module `user`:**

| Path                                                                | Content                                                                                                                        |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `src/infrastructure/database/database.module.ts`                    | `DatabaseModule` with the marker line and `@UseMikroOrm(..., { name: "people" })`; created once, patched for later connections |
| `src/infrastructure/database/connections/people.connections.ts`     | `export const peopleEntities = [User];` with the entity import; created with the connection, appended to for each module       |
| `src/infrastructure/database/schemas/user.schemas.ts`               | `defineEntity` with `id` and `name`, exported class `User` (no repository class)                                               |
| `src/modules/user/infrastructure/repositories/user.repositories.ts` | `UserRepository` service: `*list()` reads `repository(User, "people")` inside `database.fork`                                  |
| `src/modules/user/user.module.ts`                                   | gains `@UseLayer(UserRepository)` and its import                                                                               |
| `src/app.ts`                                                        | gains `@UseModule(DatabaseModule, { shared: true })` and the import, once                                                      |
| `.env.example`                                                      | gains `PEOPLE_DATABASE_URL=people.sqlite` (file created if missing)                                                            |
| `package.json`                                                      | gains `@efkit/mikro-orm`, `@mikro-orm/core`, `@mikro-orm/sqlite`                                                               |

The marker line `// efkit:connection mikro-orm people` sits directly above
each connection decorator in `database.module.ts`. It is how the scaffolder
lists existing connections.

**Steps.**

1. Fields: add `database: Optional(Schema.String)` and
   `connection: Optional(Schema.String)` to `moduleAddFields`.
   `ResolveModuleOptions` forwards `payload.database` and `payload.connection`.
2. [prompter.abstract.ts](../../apps/efkit/src/contracts/abstracts/prompter.abstract.ts):
   add

   ```ts
   abstract text(
     value: string | undefined,
     flag: string,
     message: string,
   ): Effect.Effect<string, Error | Terminal.QuitError, Prompt.Environment>;
   ```

   `TerminalPrompter.text` returns a supplied value, fails with
   `PromptInputError` `missing --${flag} (non-interactive)` when
   `!process.stdin.isTTY`, and otherwise returns `Prompt.String({ message })`.
   Add `"effect/cli/Prompt#String"` to the allowlist if typecheck asks.

3. [scaffold.dto.ts](../../apps/efkit/src/contracts/dtos/scaffold.dto.ts):

   ```ts
   export type DatabaseOrm = "mikro-orm";
   export interface DatabaseChoice {
     readonly orm: DatabaseOrm;
     readonly connection: string;
     readonly existing: boolean;
   }
   ```

   Add `readonly database?: DatabaseChoice | undefined;` to `ScaffoldInput`.
   Put `databaseOrms = ["mikro-orm"] as const` in
   `src/contracts/consts/database-orms.ts`.

4. `src/contracts/abstracts/connection-catalog.abstract.ts`:
   `export abstract class ConnectionCatalog { abstract list(orm: DatabaseOrm): Effect.Effect<readonly string[], Error>; }`.
5. `src/infrastructure/scaffolding/services/connection-catalog.service.ts`:
   `SourceConnectionCatalog extends ConnectionCatalog`, constructed with a
   `FileWriter`. `list(orm)` returns `[]` when
   `src/infrastructure/database/database.module.ts` does not exist. Otherwise
   it reads the file and collects `name` from every line matching
   `/^\s*\/\/ efkit:connection (\S+) (\S+)\s*$/` whose first group equals `orm`.
   Wrap the Promise calls with the `fromPromise` helper in
   [promise.lib.ts](../../apps/efkit/src/lib/promise.lib.ts). Provide it next
   to `TemplateModuleScaffolder` (`grep -rn "TemplateModuleScaffolder" apps/efkit/src`
   shows the provider).
6. `.../handlers/resolve-database-options.handlers.ts`:
   `ResolveDatabaseOptions.handle(request: ModuleAddRequest): Effect<ScaffoldInput, Error | Terminal.QuitError, Prompt.Environment>`.
   It implements the behavior table:

   ```ts
   export class ResolveDatabaseOptions {
     *handle(request: ModuleAddRequest) {
       const prompter = yield* serviceKey(Prompter);
       const catalog = yield* serviceKey(ConnectionCatalog);
       const choices = ["none", ...databaseOrms];
       if (
         request.database === undefined &&
         request.connection === undefined &&
         !process.stdin.isTTY
       ) {
         return request.input;
       }
       if (request.database === "none" && request.connection !== undefined) {
         return yield* Effect.fail(
           new DatabaseOptionError({ message: "--connection requires a --database ORM" }),
         );
       }
       const orm = yield* prompter.choose(request.database, "database", choices);
       if (orm === "none") return request.input;
       const existing = yield* catalog.list(orm);
       let connection = request.connection;
       if (connection === undefined) {
         const picked = yield* prompter.choose(undefined, "connection", [...existing, "new"]);
         connection =
           picked === "new"
             ? yield* prompter.text(undefined, "connection", "Connection name")
             : picked;
       }
       if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(connection)) {
         return yield* Effect.fail(
           new DatabaseOptionError({ message: `Invalid --connection "${connection}"` }),
         );
       }
       for (const other of databaseOrms) {
         for (const name of yield* catalog.list(other)) {
           if (other !== orm && name === connection) {
             return yield* Effect.fail(
               new DatabaseOptionError({
                 message: `Connection "${connection}" already uses ${other}`,
               }),
             );
           }
           if (name !== connection && connectionSlug(name) === connectionSlug(connection)) {
             return yield* Effect.fail(
               new DatabaseOptionError({
                 message: `Connection "${connection}" collides with existing connection "${name}"`,
               }),
             );
           }
         }
       }
       return {
         ...request.input,
         database: { orm, connection, existing: existing.includes(connection) },
       };
     }
   }
   ```

   If the handler style in this app is `handle() { return Effect.gen(...) }`
   (as in `ModuleAddHandler`), use that shape instead; the logic is the same.

   Declare `DatabaseOptionError` as a `Schema.TaggedError` with a `message`
   field in its own file, like `CapabilitySelectionError`. In a non-TTY run,
   `choose(undefined, "connection", …)` already fails with
   `missing --connection (non-interactive)`. A name typed as `new` in a
   terminal is reserved: reject it with the invalid-connection message.
   Connection names are unique across ORMs, because the generated environment
   variable (`<NAME>_DATABASE_URL`) and storage names derive from the name
   alone.
   `connectionSlug(name)` is `name.replace(/[-_]/g, "").toLowerCase()`: two
   names with the same slug (`people-a`, `people_a`, `peopleA`) would produce
   the same camel-cased identifiers and the same environment variable, so
   the second one is rejected. Put it in
   `src/lib/connection-slug.lib.ts` (lib imports no Efkit code).

7. Chain:
   `createChainHandler(ResolveModuleOptions, ResolveDatabaseOptions, ScaffoldModule)`.
   `ScaffoldModule.handle` now takes `ScaffoldInput`. Add
   `@UseLayer(ResolveDatabaseOptions)` to the module.
8. Templates, in a new folder `apps/efkit/templates/database/mikro-orm/`:
   - `connection/database.module.ts.hbs`: the whole new file.

     ```ts
     import { Module } from "@efkit/core";
     import { UseMikroOrm } from "@efkit/mikro-orm";
     import { SqliteDriver } from "@mikro-orm/sqlite";

     @Module()
     // efkit:connection mikro-orm {{connection}}
     @UseMikroOrm(
       function* () {
         return {
           driver: SqliteDriver,
           dbName: process.env["{{envName}}"] ?? "{{connection}}.sqlite",
           entities: {{camelCase connection}}Entities,
         };
       },
       { name: "{{connection}}" },
     )
     export class DatabaseModule {}
     ```

     The generator (plan 00 `LazyOptions`) defers the environment read to
     bootstrap. Compute `envName` in TypeScript (connection name upper-cased, `-` to `_`,
     plus `_DATABASE_URL`) and pass it in the template data. The file also
     imports `{{camelCase connection}}Entities` from
     `./connections/{{connection}}.connections.js`.

   - `connection/entities.ts.hbs` writes
     `src/infrastructure/database/connections/{{connection}}.connections.ts`:
     `export const {{camelCase connection}}Entities = [];`. MikroORM needs its
     entities at init, and Efkit registers none (plan 05.2), so each module
     the scaffolder adds appends its entity here.

   - `connection/imports.hbs`, `connection/decorators.hbs`: the imports and
     the marker plus decorator, used with `patchModule` to add a second
     connection to an existing `DatabaseModule`.
   - `connection/env.hbs`: `{{envName}}={{connection}}.sqlite`.
   - `module/entity.ts.hbs` → `src/infrastructure/database/schemas/{{kebab}}.schemas.ts`:
     `defineEntity` with `id` and `name`, exported class `{{pascalCase name}}`.
     No `repository` option and no repository class.
   - `module/repository.ts.hbs` →
     `src/modules/{{kebab}}/infrastructure/repositories/{{kebab}}.repositories.ts`:

     ```ts
     export class {{pascalCase name}}Repository {
       *list() {
         const database = yield* MikroOrmDatabase.key("{{connection}}");
         const items = yield* repository({{pascalCase name}}, "{{connection}}");
         return yield* database.fork(() => items.findAll());
       }
     }
     ```

   - `module/imports.hbs` and `module/decorators.hbs`:
     `@UseLayer({{pascalCase name}}Repository)` and its import, relative to
     `src/modules/<name>/`.
   - `packages.json.hbs`:
     `{ "dependencies": ["@efkit/mikro-orm", "@mikro-orm/core", "@mikro-orm/sqlite"], "devDependencies": [] }`.
9. `TemplateModuleScaffolder.write`, when `input.database` is set. Extract a
   private helper `planDatabase(input, name)` that returns the file operations,
   and keep `write` under the cognitive-complexity limit.
   1. Render `module/imports.hbs` and `module/decorators.hbs`, and append them
      to the capability fragments before `patchModule` builds `updatedModule`.
   2. When `!input.database.existing`: if `database.module.ts` does not exist,
      plan to create it from the template. Otherwise patch it with the
      `connection/` fragments. Plan to append `env.hbs` plus a newline to
      `.env.example`, creating it when missing. If `src/app.ts` does not
      contain `DatabaseModule`, patch it with
      `import { DatabaseModule } from "./infrastructure/database/database.module.js";`
      and `@UseModule(DatabaseModule, { shared: true })`.
   3. Plan the entity file under `src/infrastructure/database/schemas/`. It is
      outside the module directory, so use an explicit path, not the module
      `files/` loop. Plan the repository file inside the module directory.
   4. Append the entity to `src/infrastructure/database/connections/<connection>.connections.ts`:
      add its import at the top and its class name inside the array. Put the
      patch in `apps/efkit/src/lib/add-array-entry.lib.ts` (pure string
      function, no Efkit imports). It must be idempotent: a second run leaves
      the file unchanged.
   5. Merge `packages.json.hbs` into the manifest with the existing
      `version()` helper.
   6. Run every conflict check (entity or repository file exists and no
      `--force`) **before the first write**, then perform the writes in the
      existing order.
10. [versions.ts](../../apps/efkit/src/contracts/consts/versions.ts): add
    `"@mikro-orm/core"` and `"@mikro-orm/sqlite"` with the exact versions
    pinned in [packages/mikro-orm/package.json](../../packages/mikro-orm/package.json).
    If the "uses the workspace dependency pins" test compares against a
    workspace manifest, keep it passing.

**Tests.** In scaffolding.test.ts, using the existing temp-project setup:

1. `addModule` for `user` with
   `database: { orm: "mikro-orm", connection: "people", existing: false }`
   writes every file in the generated-files table. Assert the marker line,
   the decorator, the `entities` import, `peopleEntities` containing `User`,
   the `@UseLayer(UserRepository)` line, the app `UseModule` line, the
   `.env.example` line and the manifest dependencies.
2. A second module `post` with `{ connection: "people", existing: true }`
   changes only its feature module, its entity and repository files,
   `connections/people.connections.ts` (now `[User, Post]`) and the manifest.
   `database.module.ts`, `app.ts` and `.env.example` are byte-identical. A
   third module with a new connection `audit` adds a second marker and
   decorator to the same `DatabaseModule`, a new `connections/audit.connections.ts` and one
   `.env.example` line.
3. `add-array-entry` unit cases: the first insertion, a second distinct entry
   (both kept, in order), and a repeated entry (file unchanged).
4. `new SourceConnectionCatalog(files).list("mikro-orm")` returns
   `["people", "audit"]` after test 2, and `[]` in a fresh project.
5. `ResolveDatabaseOptions` with a fake `Prompter` (an object extending the
   abstract class, returning scripted answers) and a fake `ConnectionCatalog`
   covers every row of the behavior table. Stub `process.stdin.isTTY` with
   `vi.spyOn` or `Object.defineProperty`, and restore it.
6. Cancellation: a fake prompter whose `choose` fails with
   `new Terminal.QuitError()` makes the dispatched chain fail. A snapshot of
   the temp project (paths plus contents) is identical before and after.
7. The CLI (built `dist/index.js`, non-TTY):
   `module:add --name=s --capability=plain --connection=x` fails with
   `missing --database (non-interactive)`. Running
   `module:add --name=s --capability=plain` in a non-TTY still succeeds
   without a database, and the existing non-TTY expectations still hold.

8. Generated code compiles and lints: in
   [compile.test.ts](../../apps/efkit/test/compile.test.ts), reuse its
   project-creation, `--efkit-source` link, install, build and lint helpers
   exactly. Add one case that creates a project, runs
   `module:add --name people --capability plain --database mikro-orm --connection people`,
   then builds, type-checks and lints it. 06.5 adds the runtime smoke test.

**Command.** `pnpm --filter @efkit/create build && pnpm vitest run apps/efkit/test/scaffolding.test.ts apps/efkit/test/compile.test.ts`.

**Docs.** [apps/efkit/README.md](../../apps/efkit/README.md) `module:add`: the
two flags, the prompt order, the non-interactive rules from the table, the
generated files, the marker comment and its role, and the
`.env.example` variable.

**Status line.** `**Status.** Done: 06.1–06.3. Next: 06.4. Plan: [06](./plans/06-scaffolder-database.md).`

**Adoption.** Refresh (`Prompt` is already in use). Extend the "Displayed
commands" note: "`module:add` asks for missing database choices with
`Prompt.Select` and a new connection name with `Prompt.String`; a
`Terminal.QuitError` stops the command before any file is written."

**Commit.** `feat(efkit): choose a MikroORM connection in module:add`

## 06.4 TypeORM and Drizzle scaffolds

**Goal.** `--database typeorm` and `--database drizzle` generate the same
shape of files for their ORM.

**Steps.**

1. Widen `DatabaseOrm` to `"mikro-orm" | "typeorm" | "drizzle"` and
   `databaseOrms` to `["mikro-orm", "typeorm", "drizzle"]`. The choices become
   `none, mikro-orm, typeorm, drizzle`.
2. `templates/database/typeorm/`:
   - `connection/data-source.ts.hbs` writes
     `src/infrastructure/database/connections/{{connection}}.connections.ts`:

     ```ts
     import "reflect-metadata"; // TypeORM requires it; the host initializes it.
     import { DataSource } from "typeorm";

     export const {{camelCase connection}}DataSource = new DataSource({
       type: "sqljs",
       location: process.env["{{envName}}"] ?? "{{connection}}.sqlite",
       autoSave: true,
       synchronize: true,
       entities: [],
     });
     ```

     Check the `sqljs` options in the installed `typeorm` typings.

   - `connection/database.module.ts.hbs`, `imports.hbs` and `decorators.hbs`:
     marker `// efkit:connection typeorm {{connection}}` and
     `@UseTypeOrm({{camelCase connection}}DataSource, { name: "{{connection}}" })`
     (the `DataSource` is a value; Efkit initializes it at bootstrap).
   - `connection/env.hbs`.
   - `module/entity.ts.hbs`: an `EntitySchema` named `{{pascalCase name}}`
     with `id` (primary, generated) and `name` columns, exported as
     `{{pascalCase name}}Schema`. No decorators.
   - `module/repository.ts.hbs` writes
     `src/modules/{{kebab}}/infrastructure/repositories/{{kebab}}.repositories.ts`.
     `@efkit/typeorm` registers no repositories (plan 05.3), so the generated
     class uses the `repository` shorthand over the `DataSource`:
     `*list() { const persons = yield* repository({{pascalCase name}}Schema, "{{connection}}"); return yield* Effect.promise(() => persons.find()); }`.
   - `module/imports.hbs`, `module/decorators.hbs`:
     `@UseLayer({{pascalCase name}}Repository)`.
   - `packages.json.hbs`: `@efkit/typeorm`, `typeorm`, `sql.js`,
     `reflect-metadata`.
   - The scaffolder adds each new entity to the data source's `entities: [`
     array with the `add-array-entry` helper from 06.3: the import at the top,
     the schema name inside the array.
3. `templates/database/drizzle/`:
   - `connection/database.module.ts.hbs`, `imports.hbs`, `decorators.hbs`:
     marker `// efkit:connection drizzle {{connection}}` and

     ```ts
     @UseDrizzle(
       function* () {
         const client = new PGlite(process.env["{{envName}}"] ?? "./{{connection}}-data");
         return { database: drizzle(client), close: () => client.close() };
       },
       { name: "{{connection}}" },
     )
     ```

   - `connection/env.hbs`: `{{envName}}=./{{connection}}-data`.
   - `module/schema.ts.hbs` writes
     `src/infrastructure/database/schemas/{{kebab}}.schemas.ts`:
     `export const {{camelCase name}}Table = pgTable("{{snakeCase name}}", { id: serial().primaryKey(), name: text().notNull() });`.
   - `module/repository.ts.hbs` writes
     `src/modules/{{kebab}}/infrastructure/repositories/{{kebab}}.repositories.ts`:
     a class `{{pascalCase name}}Repository` with
     `*list() { const db = yield* drizzleDatabase<PgliteDatabase>("{{connection}}"); return yield* Effect.promise(() => db.select().from({{camelCase name}}Table)); }`.
     `PgliteDatabase` is the `drizzle-orm/pglite` database type; check its
     exported name in the installed `drizzle-orm`.
   - `module/imports.hbs`, `module/decorators.hbs`:
     `@UseLayer({{pascalCase name}}Repository)`.
   - `packages.json.hbs`: `@efkit/drizzle`, `drizzle-orm`,
     `@electric-sql/pglite`.
4. [versions.ts](../../apps/efkit/src/contracts/consts/versions.ts): add
   `typeorm`, `sql.js`, `reflect-metadata`, `drizzle-orm` and
   `@electric-sql/pglite` with the exact versions pinned in
   `packages/typeorm` and `packages/drizzle`.
5. Check that every plop helper used (`camelCase`, `snakeCase`, `pascalCase`)
   exists in node-plop. Compute any missing value in TypeScript instead.

**Tests.** In scaffolding.test.ts:

1. Repeat 06.3 tests 1, 2 and 4 for `typeorm` and for `drizzle` (for TypeORM, the
   entity lands in the data source's `entities` array).
2. The behavior table's "unknown ORM" row now lists all four choices.
3. Cross-ORM names: after a `mikro-orm` connection `people` exists,
   `--database typeorm --connection people` fails with
   `Connection "people" already uses mikro-orm` and writes nothing.
   With `people-a` existing, `--connection people_a` fails with
   `Connection "people_a" collides with existing connection "people-a"`.
4. Repeat 06.3 test 8 (build, type-check, lint) for `typeorm` and `drizzle`.

**Command.** `pnpm --filter @efkit/create build && pnpm vitest run apps/efkit/test/scaffolding.test.ts apps/efkit/test/compile.test.ts`.

**Docs.** efkit README `module:add`: the three ORMs, their starter drivers
(SQLite through `@mikro-orm/sqlite`, `sql.js`, PGlite), and that TypeORM's
data source file initializes `reflect-metadata` at the application boundary.

**Status line.** `**Status.** Done: 06.1–06.4. Next: 06.5. Plan: [06](./plans/06-scaffolder-database.md).`

**Adoption.** Verify only. This task uses no new Effect API. Run
`refresh.mjs --check` and write `adoption: refreshed, no decision change` in
the commit body.

**Commit.** `feat(efkit): scaffold TypeORM and Drizzle connections`

## 06.5 Generated-project driver smoke tests

**Goal.** Prove each generated project installs, builds and talks to its
database.

**Steps.** Extend [compile.test.ts](../../apps/efkit/test/compile.test.ts).
Read it first. It already creates projects, links `--efkit-source`, installs
and builds or lints them. Reuse its helpers and install mechanism exactly; do
not invent a second one. For each ORM (`mikro-orm`, `typeorm`, `drizzle`):

1. Create a project and run
   `module:add --name people --capability plain --database <orm> --connection people --efkit-source <repo root>`.
2. Install, build and type-check as the existing test does.
3. The built `dist/index.js` (from `src/main.ts`) runs the application and exports nothing, so a
   smoke script cannot import `AppModule` from it. Instead write a dedicated
   entry `src/smoke.ts` into the temp project. It imports `AppModule` from
   `./app.js`, bootstraps it with `bootstrap` from `@efkit/app/host`, and
   creates the schema: MikroORM through
   `app.get(MikroOrmDatabase.key("people")).orm.schema.create()`, TypeORM
   through `synchronize` (nothing to do), Drizzle with a `create table` run
   on `app.get(drizzleDatabase("people"))`. It then inserts
   one row and reads it back through the generated repository, prints the
   row's name, and calls `app.shutdown()`. Build it with the project's own
   compiler setup so decorators and `serviceKey` are lowered. Copy the
   generated `tsdown.config.ts` to `tsdown.smoke.config.ts` with
   `entry: ["src/smoke.ts"]` and `outDir: "dist-smoke"`, then run
   `pnpm exec tsdown --config tsdown.smoke.config.ts` in the temp project.
4. Run `node dist-smoke/smoke.js` (check the emitted file name) and assert it
   prints the name and exits 0.

Give each case a 180 000 ms timeout. Skip a case only under the same
condition the existing compile tests use to skip, with the same reason.

**Tests.** Steps 1–4 are this task's tests, one case per ORM.

**Command.** `pnpm --filter @efkit/create build && pnpm vitest run apps/efkit/test/compile.test.ts`.

**Docs.** None beyond 06.4.

**Status line.** `**Status.** Done. Plan: [06](./plans/06-scaffolder-database.md).`
Change the mermaid node to `n06["06 Database scaffolding (done)"]`.

**Adoption.** Verify only. This task uses no new Effect API. Run
`refresh.mjs --check` and write `adoption: refreshed, no decision change` in
the commit body.

**Commit.** `test(efkit): smoke-test generated database projects`
