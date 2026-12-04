---
name: effect-api-table
description: Maintain the Effect API adoption tracker in docs/effect-adoption.md. Review module evidence, distinguish framework work from direct application use, and group decisions by next action. Use after upgrading Effect, adding a package, evaluating or changing an adoption decision, or choosing Effect APIs for a new feature.
---

# Effect API table

The [adoption tracker](../../../docs/effect-adoption.md) inventories
`effect`, `@effect/platform-node` and `@effect/openapi-generator`. It links
to execution plans; it is not itself a plan.

The document has two generated sections:

- **Effect API table:** the main inventory, grouped by next action.
- **Unlikely to be used:** the `ai`, `chat`, `crypto`, `reactivity`, `sql`,
  `testing` and `ui` groups. **Skip this section** unless the user explicitly
  asks you to scan or refresh it. Don't read it for feature lookups or include it
  in **unhelpful** re-evaluations on your own.

## Columns and values

| Column            | Source                                     | Allowed values                                                   |
| ----------------- | ------------------------------------------ | ---------------------------------------------------------------- |
| Feature           | Generated from the API indexes             | Package and API name linking to its documentation                |
| Brief description | Generated from the module's source docs    | First sentence; `_(unstable)_` marks unstable modules            |
| Supports          | Reasoned by the agent                      | `Framework: …`, `Applications: …`, or `—` if no purpose is known |
| Use status        | Reasoned by the agent                      | `helpful`, `unhelpful`, `unsure`                                 |
| Adopt             | Reasoned by the agent, except observed use | `approved`, `planned`, `in use`, `user-side`, `rejected`, `—`    |

- `in use`: imported by Efkit production source (`packages/*/src`, `apps/*/src`).
  The script sets and clears it; tests don't count.
- `planned`: approved and covered by a plan in `docs/plans`.
- `approved`: will be used, but not planned yet.
- `rejected`: Efkit has decided not to use it. Do not use it unless the user
  makes a new decision in response to changed requirements.
- `user-side`: helpful with an `Applications:` purpose and no Efkit work
  needed. Authors can use the module through existing Effect APIs.
- `unhelpful`: doesn't help its **Supports** purpose. Don't use it, and
  re-evaluate it whenever a new package is created.

Only the user decides `approved`, `planned` and `rejected`. Propose these
changes; don't make them on your own judgement.

## Review before changing classifications

Run from the repository root (network access required):

```sh
node .agents/skills/effect-api-table/scripts/refresh.mjs --review
```

This writes `modules.json` to a private temporary directory and prints its
path. It does not change the tracker. Inspect the entries relevant to the
request: `description` comes from Effect source, `current` contains the
existing cells (or `null` for a new module), `importedBy` lists observed
Efkit source imports, and `removed` lists retired API URLs. The report is
evidence, not a recommendation.

For each entry under review:

1. Identify a concrete use. Compare the module's API with the Efkit
   integration or application task it would serve. An import or a promising
   name does not prove that the module solves the task.
2. Use `Framework:` if Efkit uses the module for a named responsibility or
   could add or improve a concrete integration. Use `Applications:` if an
   author can use it directly without an Efkit wrapper or new capability.
   For example, `BigDecimal` is `Applications: Exact decimal fields with
   Schema.BigDecimal or Schema.BigDecimalFromString` / `helpful` / `user-side`.
   Efkit already accepts Effect schemas; no per-datatype adoption is needed.
3. Use `helpful` for an evidenced fit, `unhelpful` for an evaluated poor
   fit, and `unsure` when not yet evaluated. Set `user-side` only for an
   evidenced direct application use with no framework work. Keep
   `approved`, `planned`, and `rejected` decisions unless the user changes
   them. Update the hand-maintained cells yourself; the script does not
   infer usefulness, audience, or adoption decisions from a namespace.

The script puts each main module in one table, in this order:

1. **Planned**: `planned` — follow the linked plan.
2. **Approved**: `approved` — plan the work.
3. **Helpful, undecided**: `helpful` + `—` — decide whether to adopt.
4. **Needs evaluation**: `unsure` + `—` — assess a concrete need.
5. **Rejected: revisit if needs change**: `rejected` — reopen only if the
   rejection's rationale may no longer hold.
6. **No framework action**: `in use`, `user-side`, or `unhelpful` + `—`.

## Write back and refresh

Edit **Supports**, **Use status** and **Adopt** in the tracker, plus any
affected decision note above the table. If a reviewed module does not have
a row yet, refresh once to seed it with `—` / `unsure` / `—`, then record
the decision and refresh again. Do not move rows by hand; refresh sorts
them by the statuses after observing imports:

```sh
node .agents/skills/effect-api-table/scripts/refresh.mjs
```

The script:

1. Fetches the three API indexes from `https://effect.website/docs/v4/api/`.
2. Reads each module's description from the installed package sources, or from
   the published package at the installed `effect` version if it isn't installed.
3. Scans Efkit source imports and sets or clears `in use`.
4. Keeps authored purposes, usefulness and adoption decisions except for
   observed `in use` changes. Renders each main action category across
   namespaces and formats it with the repository's `oxfmt` config.
5. Prints `added`, `removed`, `nowUsed`, `noLongerUsed` and `violations`, and
   exits with status 1 without writing on a violation.

By default the script refreshes only the main table and leaves the unlikely
section untouched. Add `--unlikely` only when the user asks to scan or refresh
that section.

Use `--check` to report differences without writing; it exits with status 1 if
the table is out of date.

Then resolve the report:

- **added:** fill in **Supports** and **Use status** for each new module.
- **removed:** remove or update any decision note that names the module.
- **nowUsed:** a module became `in use`. Review whether its stated purpose
  still fits and update any affected decision notes.
- **noLongerUsed:** the module was reset to `—`. Review whether it's
  `user-side`, still a framework candidate, or needs a user decision.
- **violations:** a `rejected` or `unhelpful` module is imported, or a cell has an
  invalid value. Remove the import or ask the user to reconsider the decision.
  Never weaken a rejection to make the check pass.

Remove the temporary review file after writing back and verifying the tracker.

## When to use this skill

**After an Effect upgrade:** update every Effect pin in the workspace, run
`pnpm install`, then refresh the table and resolve the report.

**When creating a new package:**

1. Find the Effect modules that fit the package's purpose: search the
   **Supports** and **Brief description** columns.
2. Re-evaluate every `unhelpful` row against the new package. List them with:

   ```sh
   sed -n '/effect-api-table:start/,/effect-api-table:end/p' docs/effect-adoption.md \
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
pnpm exec oxfmt --check docs/effect-adoption.md
```
