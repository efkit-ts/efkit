# Plan: roadmap items 00 and 03–07 (orchestrator)

**Status: plan.** Everything in `docs/plans` is proposed work. Nothing in it
describes the current API until the task that adds it is committed. Source:
[ROADMAP](../ROADMAP.md) items 00 and 03–07.

This file orders the work and defines the procedures every task shares. Each
item has its own plan:

| Item | Plan                                                             | Summary                                                                             |
| ---- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 00   | [Unified Effect inputs](./00-effect-inputs.md)                   | `use` providers, `LazyOptions`, `createDecorator`, discovered factory reads         |
| 03   | [Request and transient DI](./03-request-transient-di.md)         | `lifetime` on providers, `OperationScope`, EventBus operations                      |
| 04   | [Event execution timeout](./04-event-timeout.md)                 | Caller and `@On` budgets, `EventTimeoutError`                                       |
| 05   | [Named ORM connections](./05-named-orm-connections.md)           | Owner context in dispatch, MikroORM names, TypeORM and Drizzle connection lifetimes |
| 06   | [Database choice in the scaffolder](./06-scaffolder-database.md) | `CommandLine`, `module:add` chain, ORM templates, smoke tests                       |
| 07   | [Approved data codecs](./07-data-codecs.md)                      | CSV, NDJSON and JSON-array import and export in `@efkit/http`                       |

The plans are written for an unattended agent with no other context. Follow
them literally. When the code differs from a snippet, keep the intent, adapt
the snippet, and record the difference in the commit message.

## Order

Run the tasks top to bottom. Item 03 is the first priority; item 00 runs
before it because 03's providers use 00's `use` form. Never start a task
while the previous one is uncommitted.

| #   | Task                                              | Depends on       | Package(s)                |
| --- | ------------------------------------------------- | ---------------- | ------------------------- |
| 1   | 00.1 `use` providers and the factory driver       | —                | core, all providers       |
| 2   | 00.2 `Lazy` and `createDecorator`                 | 00.1             | core, app (test)          |
| 3   | 00.3 `LazyOptions` everywhere                     | 00.2             | core, all packages, apps  |
| 4   | 03.1 Declare and validate provider lifetimes      | 00.3             | core                      |
| 5   | 03.2 Transient providers                          | 03.1             | core                      |
| 6   | 03.3 Request providers and `OperationScope`       | 03.2             | core                      |
| 7   | 03.4 EventBus admits operations                   | 03.3             | events                    |
| 8   | 04.1 Caller execution budget                      | 03.4             | events                    |
| 9   | 04.2 Handler execution budget on `@On`            | 04.1             | events                    |
| 10  | 05.1 Owner Effect context in dispatch             | 03.4, 04.2       | core, events, http (test) |
| 11  | 05.2 Named MikroORM connections                   | 05.1             | mikro-orm                 |
| 12  | 05.3 `@efkit/typeorm`                             | 05.1             | new package               |
| 13  | 05.4 `@efkit/drizzle`                             | 05.1             | new package               |
| 14  | 06.1 Format displayed commands with `CommandLine` | —                | apps/efkit                |
| 15  | 06.2 Split `module:add` into a handler chain      | 00.3             | apps/efkit                |
| 16  | 06.3 Database choice step and MikroORM scaffold   | 05.2, 06.2       | apps/efkit                |
| 17  | 06.4 TypeORM and Drizzle scaffolds                | 05.3, 05.4, 06.3 | apps/efkit                |
| 18  | 06.5 Generated-project driver smoke tests         | 06.4             | apps/efkit                |
| 19  | 07.1 Typed CSV import                             | —                | http                      |
| 20  | 07.2 NDJSON and JSON-array import                 | 07.1             | http                      |
| 21  | 07.3 Streamed record export responses             | 07.1             | http                      |
| 22  | 07.4 Import/export example routes                 | 07.2, 07.3       | apps/example-uws          |

Each task is isolated. After it is committed, the repository compiles, every
test passes, and nothing depends on a later task. Tasks with no listed
dependency (06.1, 07.x) may run earlier. Each 00 task migrates the whole repository in one commit, because nothing
keeps the old forms alive. 04.1 depends on 03.4
because both edit `#runRoute` in the EventBus and 04.1's snippet starts from
03.4's version of it.

**Provider forms in later plans.** Plans 03–07 are written against the
post-00 API: `UseLayer({ token, use })`, `LazyOptions` (a value or a
generator) and `createDecorator`. Factories are plain generators everywhere,
in apps, packages and tests; core discovers what they read at bootstrap.
Class fixtures in tests keep `serviceKey(Token, this)` plus facts, as today.

## Before the first task

1. Read, in order: [AGENTS.md](../../AGENTS.md),
   [packages/AGENTS.md](../../packages/AGENTS.md), the AGENTS.md of every
   package the task touches, and `node_modules/effect/AGENTS.md` (required
   before writing Effect code).
2. Run `git status --short`. If files are modified or staged that the plans
   did not create, commit them first on their own, with their own message
   (for example `docs: update roadmap`), or stop and report. Never mix them
   into a task commit.
3. Run `pnpm install --frozen-lockfile` once.

## Per-task procedure

Every task in every item plan ends with the same eight steps. The item plans
list the task-specific values (tests, docs, status line, adoption note, commit
message).

1. **Baseline.** If the task lists a benchmark gate, record the baseline
   before editing ([Benchmark gate](#benchmark-gate)).
2. **Implement** the steps. Keep the source rules: one value export per
   implementation file, cross-package imports only through public
   entrypoints, no `reflect-metadata` in Efkit libraries, no
   AsyncLocalStorage, and `Effect.runPromise`/`runSync` only at host or
   third-party callback boundaries.
3. **Test.** Add the listed tests and run the task's targeted command while
   iterating.
4. **Docs.** Make the listed documentation edits. Describe only behavior that
   exists after this task.
5. **ROADMAP.** Follow [Updating the roadmap](#updating-the-roadmap).
6. **Effect adoption.** Follow
   [Updating the adoption tracker](#updating-the-adoption-tracker).
7. **Gate.** After every edit, including docs, roadmap and adoption:

   ```sh
   pnpm exec oxfmt <every file you changed>
   pnpm check        # typecheck, lint, all tests, build, format check
   pnpm docs:check
   node .agents/skills/effect-api-table/scripts/refresh.mjs --check
   ```

   `pnpm check` is required for every task, because each commit must leave
   the whole repository green. `pnpm lint` (inside it) applies fixes; review
   the diff and rerun the gate if it changed anything. If `pnpm typecheck`
   reports an unstable Effect API, add the exact `"module#export"` string to
   `allowedUnstableApis` in the root [tsconfig.json](../../tsconfig.json),
   keeping the list sorted.

8. **Commit.** Stage only this task's files (`git add <paths>`, including
   `pnpm-lock.yaml` when a manifest changed) and commit with the listed
   message. Use Conventional Commits and put the task ID and any benchmark
   numbers in the body (`Roadmap 03.1.`). Confirm `git status --short` is
   empty.

If a gate fails twice after honest fixes, do not commit. Leave the work
uncommitted, write the failure and its evidence in the final report, and stop.

## Benchmark gate

Tasks that touch DI resolution or the dispatch path must prove the existing
path did not slow down.

```sh
# Before editing: a baseline worktree at the current commit.
git worktree add ../efkit-baseline HEAD
(cd ../efkit-baseline && pnpm install --frozen-lockfile --offline)

# After implementing: interleave three runs of each side.
for i in 1 2 3; do
  (cd ../efkit-baseline && pnpm --filter @efkit/events bench:bus) > /tmp/bus-before-$i.txt 2>&1
  pnpm --filter @efkit/events bench:bus > /tmp/bus-after-$i.txt 2>&1
done
```

Use `pnpm --filter @efkit/core bench:di` instead when a task says `bench:di`.
Both scripts print median nanoseconds per labeled case. Compare the median of
the three runs per case. The gate passes when no case is more than 3% slower.
If one is slower, run three more interleaved pairs and judge all six. Then
`pnpm benchmark:verify` must pass. Write the numbers into the commit body as
synthetic component medians (`literal dispatch: 2736 → 2741 ns/op`), never as
application speedups. Remove the worktree with
`git worktree remove ../efkit-baseline` after the commit.

## Updating the roadmap

[ROADMAP.md](../ROADMAP.md) is planning only. For the item the task belongs
to:

- Keep a status paragraph as the first paragraph under the item heading,
  before **Concept.** While in progress:
  `**Status.** Done: 03.1, 03.2. Next: 03.3. Plan: [03](./plans/03-request-transient-di.md).`
- When the item's last task lands:
  `**Status.** Done. Plan: [03](./plans/03-request-transient-di.md).` Then
  append ` (done)` to the item's node label in the mermaid graph, for example
  `n03["03 DI lifetimes (done)"]`.
- If the task changes a decision the roadmap states, edit that sentence in the
  same commit. Planned deviations are listed in [Decisions](#decisions-that-differ-from-the-roadmap-text).
- When an Effect module changes from approved to in use, update the wording in
  the item's **Effect adoption.** paragraph (for example `CommandLine`
  `(approved)` → `(in use)`).

Then run `pnpm exec oxfmt docs/ROADMAP.md` and `pnpm docs:check`.

## Updating the adoption tracker

The tracker is [effect-adoption.md](../effect-adoption.md). Its rules are in
[.agents/skills/effect-api-table/SKILL.md](../../.agents/skills/effect-api-table/SKILL.md).

1. Run `node .agents/skills/effect-api-table/scripts/refresh.mjs` (network).
   It marks modules newly imported by `packages/*/src` or `apps/*/src` as
   `in use` and re-sorts the tables. Resolve its report as the skill says.
2. Edit the **Decision notes** as the task specifies. Change a `rejected`
   note only where a task says so; those changes are user decisions recorded
   in the roadmap.
3. When a task creates a package, re-evaluate every `unhelpful` row for it (the
   skill's "When creating a new package" steps) and record any change.
4. Verify:

   ```sh
   node .agents/skills/effect-api-table/scripts/refresh.mjs --check
   pnpm exec oxfmt --check docs/effect-adoption.md
   ```

5. If `refresh.mjs` cannot run (no network), do not edit generated rows by
   hand. Stop before committing and report the task as blocked on the
   adoption refresh.

Every task runs `refresh.mjs` and commits whatever it changes, because usage
evidence moves whenever imports move. Tasks that use Effect APIs also add or
extend the decision note they specify. Tasks marked "Verify only" add no
note: after the refresh, run `refresh.mjs --check` and write
`adoption: refreshed, no decision change` in the commit body.

## Decisions that differ from the roadmap text

Apply each when the named task lands and edit the roadmap sentence in that
commit.

1. **Lifetimes on class and symbol tokens only (03.1).** Providers whose token
   is an Effect `Context.Key` stay singletons, because an unbound `yield* Key`
   reads the Effect context, which never holds a per-operation value. Class
   methods read scoped values through compiled class-token bindings; symbol
   tokens are read with `serviceKey(symbol)` inside `use` generators (00.1).
2. **Timeouts on `@On` and dispatch options only (04).** Route decorators such
   as `@Get` and `Command` do not forward a timeout in this plan.
3. **Owner context only for Effect-key providers (05.1).** The tracker rejects
   projecting the owner module's context per dispatch for class services
   (about 30% slower). Dispatch projects only Effect-key services: it drops
   managed keys the owner cannot read, adds the owner's readable Effect-key
   providers, and lets incoming values win for readable keys (caller
   overrides). It copies the context only when something changes, so ordinary
   routes keep the existing path. The decision note is narrowed accordingly.
4. **No shared database contract (05.3, 05.4).** On purpose there is no
   `db-*` family. Each ORM package owns only its named connections' lifetime
   (Effect acquires and releases them) and injects the ORM's own object.
   TypeORM and Drizzle keep their own transaction APIs, with the transaction
   object passed explicitly; only MikroORM's own context joins nested
   services. This follows `@nestjs/typeorm` and the Drizzle modules for Nest
   (see [plan 05, Prior art](./05-named-orm-connections.md#prior-art-checked)).
   Replace the roadmap sentences "Finish TypeORM and Drizzle around a shared
   connection and unit-of-work contract while keeping each ORM's query API."
   and "Transactions stay explicit and nested services on that connection join
   the active transaction." as 05.3 specifies. MikroORM's `repository()` is
   likewise a shorthand over a connection's manager, not a registration
   (05.2), so the roadmap's `UseRepository(entity, { connection })`
   paragraph is replaced there.
5. **Codec scope (07).** `Csv`, `Ndjson` and `JsonArray` are adopted. `Xml`,
   `Tar`, `Zip`, `Ini`, `Json5`, `Jsonc`, `Toml`, `Base64`, `Base64Url`, `Hex`,
   `EncodingError` and `SchemaBinary` stay approved until a tool or feature
   needs them, as the roadmap says.

## Final check after the last task

```sh
pnpm check
pnpm docs:check
pnpm benchmark:verify
node .agents/skills/effect-api-table/scripts/refresh.mjs --check
git status --short   # must be empty
```

Report the commits, the benchmark medians recorded in commit bodies, and every
deviation from the plans.
