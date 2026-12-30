# Development

> For agents and contributors who install, run, check or build the workspace. Kind: procedure.

This procedure covers workspace commands and tooling. [AGENTS.md](../AGENTS.md#development-and-validation)
says which checks to run for a change. Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Prerequisites

Use Node.js 24.11+ (24.x) or 26+ and pnpm 12.30.1; `package.json` is the source of truth
(`engines.node`, `packageManager`). CI uses Bun 1.5.0 to build the workspace for every test target
and run compatible checks, script tests and documentation assembly; it keeps Node.js 24.11.0 for
dependency-cruiser and the Node test targets.

## Install

Run `pnpm install` from the repository root; CI runs `pnpm install --frozen-lockfile`.

The install enables Husky hooks. Before a commit, hooks run type-aware Oxlint fixes and Oxfmt on
staged files, then validate the commit message with commitlint. Astro and Svelte script blocks are
linted; Oxfmt skips formatting them and keeps its configured ignores. If formatting conflicts with
unstaged edits, the hook aborts and restores the original changes. CI runs full workspace checks but
not commit messages; releases still depend on Conventional Commits.

## Copilot cloud agent

The [Copilot setup workflow](../.github/workflows/copilot-setup-steps.yml) prepares GitHub
Actions-based cloud-agent sessions, not Cloud sandbox sessions. GitHub runs the default-branch
workflow, so merge a workflow change before it prepares sessions; it also runs on a pull request
changing it or manual dispatch. It follows CI's checkout, pnpm and Node setup and frozen install,
verifies versions and checks that `node_modules/effect/AGENTS.md` is readable. Its checkout has
read-only contents access.

A failed setup step stops the remaining setup steps, but the agent can still start. Treat that as
incomplete preparation: inspect the setup job and agent session logs, report the failed step, the
checks run and their results, and any checks that could not run; do not claim the environment is
ready. The CI `services` job supplies Redis, MongoDB and Kafka and remains the gate for
service-dependent tests; this setup does not provide them.

Use the default agent for bounded fixes, regression tests, documentation and work within one
package. For measured runtime performance work, select the [Performance agent](../.github/agents/performance.agent.md)
in the GitHub agent selector or when assigning an issue; it uses the session's default model and
follows the [performance guide](./performance.md). Cloud measurements may be inconclusive. Retain
normal CI and human review, especially for architecture, lifecycle, concurrency and performance
changes. GitHub's [custom agent reference](https://docs.github.com/en/copilot/reference/custom-agents-configuration)
lists supported tool aliases; unrecognized tools are ignored.

After the setup reaches the default branch, pilot it with a separate bounded issue with acceptance
criteria. Verify setup logs, skill discovery and use, maintainer-owned adoption decisions, focused
checks and reported limitations; review the output and CI status as a human.

## Commands

Run these from the repository root. Each is a script in `package.json`.

| Script                   | What it does                                                                                                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm build`             | Bundles the workspace packages with tsdown from `tsdown.config.ts`, then runs `build:types` in every package that declares it.                                                      |
| `pnpm typecheck`         | Runs `scripts/typecheck.mjs`: `effect-tsgo tsc --noEmit` for the workspace and six UI projects, `oxc-tsrx-lint --type-check` for `.tsrx` files, then `astro check` for `apps/docs`. |
| `pnpm lint`              | Builds `@efkit/oxlint-plugin`, runs Oxlint's type-aware rules on tsrs, then lints `.tsrx` files with `@tsrx/oxc`.                                                                   |
| `pnpm lint:fix`          | Runs the lint steps with Oxlint suggestions and applies safe fixes to `.tsrx` files.                                                                                                |
| `pnpm knip`              | Reports unused files, exports and dependencies from `knip.jsonc`.                                                                                                                   |
| `pnpm deps`              | Runs dependency-cruiser over `packages`, `apps`, `examples` and `scripts`, skipping generated build output, and reports imports that break package layering.                        |
| `pnpm test`              | Runs unit tests on Bun, Node and Node with uWebSockets.js.                                                                                                                          |
| `pnpm test:integration`  | Runs `*.integration.test.ts` suites on Bun, Node and Node with uWebSockets.js.                                                                                                      |
| `pnpm test:bun`          | Runs the Bun test target on Bun 1.5.0 or later.                                                                                                                                     |
| `pnpm test:node`         | Runs the test suite on Node.                                                                                                                                                        |
| `pnpm test:uws`          | Runs the test suite on Node with the uWebSockets.js HTTP host.                                                                                                                      |
| `pnpm format`            | Formats the workspace with Oxfmt and `.tsrx` files with `@tsrx/oxc`.                                                                                                                |
| `pnpm format:check`      | Checks workspace and `.tsrx` formatting.                                                                                                                                            |
| `pnpm check`             | Runs `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm knip`, `pnpm deps`, `pnpm test` and `pnpm format:check`, in that order.                                                     |
| `pnpm docs:check`        | Runs `scripts/check-docs.mjs`: links, repository paths, opening lines and the index of the agent documents.                                                                         |
| `pnpm docs:site:check`   | Builds the documentation site, then runs the `@efkit/docs` checks `apps/docs/scripts/check-site.mjs` lists.                                                                         |
| `pnpm benchmark:verify`  | Builds the workspace and the benchmark, then runs the benchmark suite with `--verify`: every cell is exercised, no timings are taken and no report is written.                      |
| `pnpm benchmark`         | Builds the workspace and the benchmark, runs the full benchmark suite and formats `apps/benchmark/REPORT.md`; the suite writes it after every cell passes.                          |
| `pnpm example:cli`       | Builds the workspace and the CLI example, then starts it.                                                                                                                           |
| `pnpm example:grpc`      | Builds the workspace and the gRPC example, then starts the server.                                                                                                                  |
| `pnpm example:grpc:bun`  | Builds the workspace and gRPC example, then starts its built server on Bun.                                                                                                         |
| `pnpm example:uws`       | Builds the workspace and the uWebSockets.js example, then starts the server.                                                                                                        |
| `pnpm example:ui-ripple` | Builds the workspace and the UI example, then starts the server-rendered pages.                                                                                                     |
| `pnpm example:ui-react`  | Builds the workspace and the React UI example, then starts it.                                                                                                                      |

When running dependency-cruiser under Bun, use `bun x depcruise` without `--bun` so its Node
shebang runs it on Node; with `--bun` it scans only part of the workspace and reports a missing
TypeScript transpiler. `.dependency-cruiser.mjs` derives public entrypoints from package manifests
and checks package layering; application layering stays with the Oxlint preset.

[releasing.md](./releasing.md) has the release procedure. [performance.md](./performance.md)
describes the benchmark commands.

## Example applications

Each example builds with tsdown and starts from its `dist`; run them from the repository root.
`pnpm test:integration` also builds and runs both UI examples and the built gRPC example.

- **CLI:** `pnpm example:cli Ada` logs `Hello, Ada!` through Pino and shuts down. See the
  [greeting module](../examples/example-cli/src/modules/greeting/greeting.module.ts),
  [app module](../examples/example-cli/src/app.ts) and
  [entrypoint](../examples/example-cli/src/main.ts).
- **gRPC:** `pnpm example:grpc` starts the unary greeter on loopback port 50051;
  `pnpm example:grpc:bun` runs the built server on Bun. See the
  [gRPC example README](../examples/example-grpc/README.md).
- **uWebSockets.js:** `pnpm example:uws` serves on `http://127.0.0.1:3000`. See the
  [uWebSockets.js example README](../examples/example-uws/README.md).
- **UI:** `pnpm example:ui-ripple` and `pnpm example:ui-react` serve on `http://localhost:5173`.
  See the [Ripple README](../examples/example-ui-ripple/README.md) and
  [React README](../examples/example-ui-react/README.md).
- **Kafka and protocols:** commands and ports are in the
  [Kafka README](../examples/example-kafka/README.md) and
  [protocols README](../examples/example-protocols/README.md).

## Type-checking and linting

- `pnpm typecheck` runs `scripts/typecheck.mjs`: `effect-tsgo tsc --noEmit` over the root project
  and each project with its own profile, `oxc-tsrx-lint --type-check` over `.tsrx` files, then
  `astro check` for `apps/docs`. TypeScript and Effect errors fail the check; Effect warnings stay
  visible and advisory because `tsconfig.json` sets `ignoreEffectWarningsInTscExitCode: true`.
  Suggestion diagnostics are omitted from CLI output (`includeSuggestionsInTsc: false`) and remain
  in the editor.
- The final `pnpm --filter @efkit/docs typecheck` runs `astro sync && astro check` on the docs app
  sources, including `.astro` components, under `apps/docs/tsconfig.json` (`strictest`).
  `apps/docs/tsconfig.typedoc.json` covers the API reference only: TypeDoc documents published
  declarations from its entry points and the docs build type-checks them with the same file.
  `apps/docs/examples` listings are excluded as page excerpts.
- `pnpm lint` loads the Efkit architecture plugin and enables Oxlint type-aware rules with
  `--type-aware`. `effect-tsgo --tsrs-lint` selects tsrs; the backend runs in tsrs fast mode, and
  `TSRS_FAST=0` disables it. `oxlint.config.ts` extends `@efkit/config/oxlint/base`, which loads the
  `efkit` plugin from `@efkit/oxlint-plugin`, so the command builds that package first. A separate
  `@tsrx/oxc` lane lints `.tsrx` files with `oxlint.tsrx.json` and does not load the JavaScript
  Efkit plugin.
- tsrs owns service-key analysis, standard decorator lowering and declaration emission.
  `tsrsTransform()` in `packages/core/compiler/src/compiler/tsrs-transform.ts` lowers decorators for
  the tsdown build and Vitest. tsdown bundles on Rolldown.
- `@effect/tsgo`, TypeScript, Oxlint and tsrs are pinned to a combination `@effect/tsgo` supports.
  The `effect-tsgo` wrappers run packaged Effect binaries without rewriting `node_modules` or the
  shared pnpm store. The plugin configuration key is `@effect/language-service`.
- A `@effect-diagnostics-next-line` directive at an interop boundary keeps an untagged error or
  arbitrary thrown value as is; failure type and identity stay unchanged.

### TSRX tooling

The UI example and Ripple fixture projects select `ripple/compiler` and Ripple JSX types in their
TypeScript configs. `pnpm typecheck` runs `oxc-tsrx-lint --type-check` over discovered `.tsrx` files
using each file's owning tsconfig and the `oxlint-tsgolint` bundled by `@tsrx/oxc`; the `.ts`/`.tsx`
type-aware lane stays on tsrs. `pnpm lint` lints `.tsrx`; `pnpm format` formats it through
`@tsrx/oxc` alongside Oxfmt. `.tsrx` formatting uses `oxfmt.tsrx.json` to preserve tabs and omit
semicolons. The TSRX VS Code extension supplies its TypeScript plugin on the classic TypeScript
backend.

The installed Ripple compiler can fail to generate editor mappings for a file containing `@try`
with `No source map entry`. TypeScript 7's content mapper uses the same transform and does not
resolve it.

### Effect diagnostic severity

The `@effect/language-service` plugin entry in `tsconfig.json` disables the `unstableApiUsage` and
`experimentalApiUsage` rules through `diagnosticSeverity`: the workspace relies on unstable and
experimental Effect APIs everywhere and accepts their use. `apps/efkit/tsconfig.json`, the UI
examples' configs and the scaffolder's application templates set the same option.
`node_modules/@effect/tsgo/schema.json` lists every rule with its default severity. The
`reflect-metadata` rules are in [AGENTS.md](../AGENTS.md#development-and-validation).

## Tests

Follow the [test coverage rules](../AGENTS.md#test-coverage). Tooling details:

- CI runs Bun once and splits each Node target into three Vitest shards. `pnpm test` runs the unit
  suites on all three targets.
- `#test-platform` selects Bun's server and services, Node's `node:http` and services, or
  uWebSockets.js with Node services. The uWebSockets.js adapter and example suites run only on that
  target because Bun cannot load the native Node addon.
- `pnpm test:integration` sets `EFKIT_TEST_INTEGRATION=1` and runs `*.integration.test.ts` on all
  three targets, including the Vite build and dev server on UI examples and the built gRPC example.
- Under `bun --bun`, `vitest.config.ts` removes the `node` Bun puts on the path, so child `node`,
  `pnpm`, `tsdown` and `vite` processes run on Node while the application under test runs on
  `process.execPath`. CLI tests that change the working directory run in forked processes.
  Memory-retention tests use `collectGarbage()` from `#test-platform` instead of a runtime-specific
  flag.
- The live `@efkit/feature-launchdarkly` test starts `ldcli dev-server`. `EFKIT_TEST_LDCLI` names
  that binary; it defaults to `ldcli` on the path and skips when absent. CI's `integration` job
  installs it from its release.
- `vitest.config.ts` loads `tsrsTransform()` and maps each `@efkit/*` package to its source.
- `@effect/vitest` provides scoped Effect tests: `it.effect` uses the test clock and test console;
  `it.live` uses live services. Use `it.live` or an ordinary Vitest test when real time, a host
  boundary or Promise behavior matters.

## Effect

Root `effect` matches the runtime pin, so `node_modules/effect/AGENTS.md` and source match. Read
[the Effect guidance](../AGENTS.md#learning-more-about-effect) before writing Effect code.

To install the official [Effect skill](https://github.com/Effect-TS/skills) and other agent skills
locally, install them from your local `skills-lock.json` (listed in `.gitignore`, so it is per
machine):

```sh
DISABLE_TELEMETRY=1 DO_NOT_TRACK=1 pnpm dlx skills experimental_install \
  --agent github-copilot --frozen-lockfile
```

## Shared profiles

`@efkit/config` is a development dependency holding the shared TypeScript and Oxlint profiles.
In this workspace, the root `tsconfig.json` extends `@efkit/config/ts-config.json`, library builds
extend `@efkit/config/ts-config.module.json`, compiler and linter packages extend
`@efkit/config/ts-config.tooling.json`, and `oxlint.config.ts` extends `@efkit/config/oxlint/base`.

Consumers extend `@efkit/config/ts-config.json`, `ts-config.module.json`, `ts-config.app.json`,
`ts-config.ripple.json` (Ripple UI) or `ts-config.react.json` (React UI); compiler and linter
packages use `ts-config.tooling.json`. Oxlint exports are `@efkit/config/oxlint`, `oxlint/base`,
`oxlint/package`, `oxlint/module`, `oxlint/app`, `oxlint/basic-modular`, `oxlint/ripple`,
`oxlint/react` and `oxlint/tooling`. JSON and config assets need no build;
[packages/core/config/README.md](../packages/core/config/README.md) describes each profile.
