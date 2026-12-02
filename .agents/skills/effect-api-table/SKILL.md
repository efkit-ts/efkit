---
name: effect-api-table
description: Maintain the Effect API adoption table in docs/plans/effect-adoption.md and use it to pick Effect tools. Use after upgrading Effect, when creating a new package, when an Effect module is approved, planned or rejected, or when designing a feature and choosing which Effect modules to use before writing custom code or adding a dependency.
---

# Effect API table

The table in [docs/plans/effect-adoption.md](../../../docs/plans/effect-adoption.md)
lists every module of `effect`, `@effect/platform-node` and
`@effect/openapi-generator`, with what it supports and whether Effex adopts it.

The document has two generated sections:

- **Effect API table:** the main table. Use it for lookups and refreshes.
- **Unlikely to be used:** the `ai`, `chat`, `crypto`, `reactivity`, `sql`,
  `testing` and `ui` groups. **Skip this section** unless the user explicitly
  asks you to scan or refresh it. Don't read it for feature lookups or include it
  in **unhelpful** re-evaluations on your own.

## Columns and values

| Column            | Source                                       | Allowed values                                                 |
| ----------------- | -------------------------------------------- | -------------------------------------------------------------- |
| Feature           | Generated from the API indexes               | Link to the module's API page                                  |
| Brief description | Generated from the module's source docs      | First sentence; `_(unstable)_` marks unstable modules          |
| Supports          | Maintained by hand                           | The Effex purpose or capability the module could serve; `—`  |
| Use status        | Maintained by hand                           | `helpful`, `unhelpful`, `unsure`                               |
| Adopt             | By hand, except `in use`, which is detected  | `in use`, `planned`, `approved`, `rejected`, `—` (undecided)   |

- `in use`: imported by Effex production source (`packages/*/src`, `apps/*/src`).
  The script sets and clears it; tests don't count.
- `planned`: approved and covered by a plan in `docs/plans`.
- `approved`: will be used, but not planned yet.
- `rejected`: never planned. **Never use it.**
- `unhelpful`: doesn't help its **Supports** purpose. Don't use it, and
  re-evaluate it whenever a new package is created.

Only the user decides `approved`, `planned` and `rejected`. Propose these
changes; don't make them on your own judgement.

## Refresh the table

Run from the repository root (network access required):

```sh
node .agents/skills/effect-api-table/scripts/refresh.mjs
```

The script:

1. Fetches the three API indexes from `https://effect.website/docs/v4/api/`.
2. Reads each module's description from the installed package sources, or from
   the published package at the installed `effect` version if it isn't installed.
3. Scans Effex source imports and sets or clears `in use`.
4. Keeps existing **Supports**, **Use status** and **Adopt** values, adds new
   modules as `—` / `unsure` / `—`, drops modules that no longer exist, and
   formats the document with the repository's `oxfmt` config.
5. Prints `added`, `removed`, `nowUsed`, `noLongerUsed` and `violations`, and
   exits with status 1 if there are violations.

By default the script refreshes only the main table and leaves the unlikely
section untouched. Add `--unlikely` only when the user asks to scan or refresh
that section.

Use `--check` to report differences without writing; it exits with status 1 if
the table is out of date.

Then resolve the report:

- **added:** fill in **Supports** and **Use status** for each new module.
- **removed:** remove or update any decision note that names the module.
- **nowUsed:** a module became `in use`. If it was `approved` or `planned`,
  update the decision notes.
- **noLongerUsed:** the module was reset to `—`. Ask whether it should become
  `rejected` or stay undecided.
- **violations:** a `rejected` or `unhelpful` module is imported, or a cell has an
  invalid value. Remove the import or ask the user to reconsider the decision.
  Never weaken a rejection to make the check pass.

Edit only the **Supports**, **Use status** and **Adopt** cells by hand, and the
decision notes above the table. The script regenerates the other cells and
everything between the `effect-api-table` markers.

## When to use this skill

**After an Effect upgrade:** update every Effect pin in the workspace, run
`pnpm install`, then refresh the table and resolve the report.

**When creating a new package:**

1. Find the Effect modules that fit the package's purpose: search the
   **Supports** and **Brief description** columns.
2. Re-evaluate every `unhelpful` row against the new package. List them with:

   ```sh
   sed -n '/effect-api-table:start/,/effect-api-table:end/p' docs/plans/effect-adoption.md \
     | rg '^\| \[' | rg '\| unhelpful +\|'
   ```

   Change a row to `helpful` and update **Supports** if the package gives it a
   purpose.
3. Refresh the table.

**When designing a feature:**

1. Look up the modules that cover the feature's needs before writing custom
   code or adding a third-party dependency.
2. Prefer modules that are `helpful` and `in use`, `planned` or `approved`.
3. Evaluate relevant `unsure` modules and record the result.
4. Never use `rejected` or `unhelpful` modules.
5. Propose any adoption decision the feature needs to the user.

**After a user decision:** set **Adopt** for the affected rows, add the reason
to the decision notes, refresh the table, and make sure it reports no
violations.

## Verify

```sh
node .agents/skills/effect-api-table/scripts/refresh.mjs --check
pnpm exec oxfmt --check docs/plans/effect-adoption.md
```
