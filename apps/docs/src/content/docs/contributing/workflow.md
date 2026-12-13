---
title: Development workflow
description: Set up the workspace, run the checks, test, build and write documentation.
---

## Set up

1. Fork the repository and clone your fork.
2. Install Node.js 24.11+ (24.x) or 26+ and pnpm 12.23.0. `corepack enable`
   installs the pnpm version that `package.json` names.
3. Run `pnpm install` at the repository root. It installs every workspace
   package and enables the Git hooks.
4. Create a branch from an up-to-date `next`.

## Checks

Run these from the repository root.

| Command                 | Runs                                                   |
| ----------------------- | ------------------------------------------------------ |
| `pnpm build`            | Bundles every package and emits its declaration files. |
| `pnpm typecheck`        | Type-checks the workspace.                             |
| `pnpm lint`             | Runs the type-aware Oxlint rules.                      |
| `pnpm test`             | Runs the unit tests.                                   |
| `pnpm test:integration` | Runs the tests that listen on or connect to a port.    |
| `pnpm deps`             | Checks the imports against the rules between packages. |
| `pnpm knip`             | Reports unused files, exports and dependencies.        |
| `pnpm format`           | Formats the workspace with Oxfmt.                      |
| `pnpm check`            | All of the above, and fails if the formatting changed. |

Start with the packages you touched. `pnpm exec vitest run packages/http/http/test`
runs the tests of one package.

## Tests

A unit test does not bind a socket. A test that listens on or connects to a
port is named `*.integration.test.ts`, and `pnpm test` skips it. A fix comes
with a test that fails without the fix.

## Commit

The hooks format and fix the staged files, then validate the commit message
with commitlint. [Pull requests](/contributing/pull-requests/#commit-message)
describes the message format.

## Build and run an example

`pnpm example:cli`, `pnpm example:grpc` and `pnpm example:uws` build the
workspace and start the matching example.

## Write documentation

- The site is a Starlight application in `apps/docs`. `pnpm --filter @efkit/docs dev`
  serves it and reloads on a change.
- Pages live under `apps/docs/src/content/docs`. A new page joins the sidebar
  in `apps/docs/astro.config.mjs`.
- A capability page and its package folder share a name. Adding one without
  the other fails the documentation build.
- `pnpm docs:check` validates the links and paths of `README.md` and of the
  documents under `docs/`. `pnpm docs:site:check` builds the site and runs its
  checks, which include every internal link.
