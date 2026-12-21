# Development

> For agents and contributors who install, run, check or build the workspace. Kind: procedure.

This procedure covers the workspace commands and tooling. [AGENTS.md](../AGENTS.md#development-and-validation)
says which checks to run for a change. Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Prerequisites

Use Node.js 24.11+ (24.x) or 26+ and pnpm 12.30.1. `package.json` is the source of truth for both:
`engines.node` is `^24.11.0 || >=26.0.0` and `packageManager` is `pnpm@12.30.1`. `pnpm-lock.yaml`
pins the same pnpm version. CI runs on Node.js 24.11.0.

## Install

Run `pnpm install` from the repository root. It installs the dependencies of every workspace
package. CI runs `pnpm install --frozen-lockfile`.

The install enables Husky hooks for this checkout. Before a commit, the hooks
run the type-aware Oxlint fixes and Oxfmt on staged files, then validate the
commit message with commitlint. Astro and Svelte script blocks are linted, but
the current Oxfmt configuration skips formatting those files and retains its
configured ignores. If formatting conflicts with unstaged edits, the hook
aborts and restores the original changes. CI runs the full workspace checks but
does not validate commit messages. Releases still depend on Conventional Commits.

## Copilot cloud agent

The [Copilot setup workflow](../.github/workflows/copilot-setup-steps.yml) prepares GitHub
Actions-based cloud-agent sessions, not Cloud sandbox sessions. GitHub uses the workflow from
the default branch, so a change to it must be merged before it prepares agent sessions. The
workflow can also run on a pull request changing it or by manual dispatch in Actions. It follows
CI's checkout, pnpm and Node setup and frozen install, verifies the versions and checks that
`node_modules/effect/AGENTS.md` is readable. Its checkout has read-only contents access.

Inspect the setup job and agent session logs: a failed setup step stops the remaining setup steps,
but the agent can still start. Treat that as incomplete preparation, report the failed step and
do not claim the environment is ready. Report the exact checks run, their results and any checks
that could not run. The CI `node` job supplies Redis, MongoDB and Kafka and remains the
gate for service-dependent tests; those services are not provided by this setup.

Start with the default agent for bounded fixes, regression tests, documentation and work within
one package. For a measured runtime performance investigation or optimization, select the
[Performance agent](../.github/agents/performance.agent.md) in the GitHub agent selector or
when assigning an issue. It uses the session's default model and follows the
[performance guide](./performance.md); cloud measurements may be inconclusive. The profile
is available on GitHub after it reaches the default branch. Retain normal CI and human review,
especially for architecture, lifecycle, concurrency and performance changes. GitHub's
[custom agent reference](https://docs.github.com/en/copilot/reference/custom-agents-configuration)
describes supported tool aliases and notes that unrecognized tools are ignored.

After the setup reaches the default branch, use a separate issue with bounded scope and acceptance
criteria for an Actions-based pilot. Verify setup logs, skill discovery and use, maintainer-owned
adoption decisions, focused checks and reported limitations; review the output and CI status as a
human.

## Commands

Run these from the repository root. Each is a script in `package.json`.

| Script                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm build`                | Bundles the workspace packages with tsdown from `tsdown.config.ts`, then runs `build:types` in every package that declares it.                                                                                                                                                                                                                                                                                                                                                   |
| `pnpm typecheck`            | Runs `scripts/typecheck.mjs`: `effect-tsgo tsc --noEmit`, then once more for `packages/ui/ui-ripple`, `packages/ui/ui-platform-ripple` and `examples/example-ui-ripple`, whose Ripple types declare a global `JSX` that conflicts with the workspace's, and for `packages/ui/ui-react`, `packages/ui/ui-platform-react` and `examples/example-ui-react`, which extend the React profile, then runs `astro check` for `apps/docs`, whose `.astro` files the compiler cannot read. |
| `pnpm lint`                 | Builds `@efkit/oxlint-plugin`, then runs `effect-tsgo oxlint --type-aware --fix`.                                                                                                                                                                                                                                                                                                                                                                                                |
| `pnpm lint:fix`             | Runs the `pnpm lint` steps with `--fix-suggestions` in place of `--fix`.                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pnpm knip`                 | Reports unused files, exports and dependencies from `knip.jsonc`.                                                                                                                                                                                                                                                                                                                                                                                                                |
| `pnpm deps`                 | Runs dependency-cruiser over `packages`, `apps`, `examples` and `scripts`, skipping generated build output, and reports imports that break package layering.                                                                                                                                                                                                                                                                                                                     |
| `pnpm test`                 | Runs Vitest once over the unit tests.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `pnpm test:integration`     | Runs only the `*.integration.test.ts` files under `packages/`.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `pnpm test:bun`             | Runs the unit tests of the package test directories `vitest.bun.config.ts` lists, on Bun with Bun's platform services in place of Node's. Needs Bun installed; CI pins 1.4.5 in the `bun` job.                                                                                                                                                                                                                                                                                   |
| `pnpm test:bun:integration` | Runs only the `*.integration.test.ts` files under `packages/`, on Bun with the same config as `pnpm test:bun`.                                                                                                                                                                                                                                                                                                                                                                   |
| `pnpm format`               | Formats the workspace with Oxfmt.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `pnpm format:check`         | Checks formatting with Oxfmt.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `pnpm check`                | Runs `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm knip`, `pnpm deps`, `pnpm test` and `pnpm format:check`, in that order.                                                                                                                                                                                                                                                                                                                                                  |
| `pnpm docs:check`           | Runs `scripts/check-docs.mjs`: links, repository paths, opening lines and the index of the agent documents.                                                                                                                                                                                                                                                                                                                                                                      |
| `pnpm docs:site:check`      | Builds the documentation site, then runs the `@efkit/docs` checks `apps/docs/scripts/check-site.mjs` lists.                                                                                                                                                                                                                                                                                                                                                                      |
| `pnpm benchmark:verify`     | Builds the workspace and the benchmark, then runs the benchmark suite with `--verify`: every cell is exercised, no timings are taken and no report is written.                                                                                                                                                                                                                                                                                                                   |
| `pnpm benchmark`            | Builds the workspace and the benchmark, runs the full benchmark suite and formats `apps/benchmark/REPORT.md`; the suite writes it after every cell passes.                                                                                                                                                                                                                                                                                                                       |
| `pnpm example:cli`          | Builds the workspace and the CLI example, then starts it.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `pnpm example:grpc`         | Builds the workspace and the gRPC example, then starts the server.                                                                                                                                                                                                                                                                                                                                                                                                               |
| `pnpm example:uws`          | Builds the workspace and the uWebSockets.js example, then starts the server.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `pnpm example:ui-ripple`    | Builds the workspace and the UI example, then starts the server-rendered pages.                                                                                                                                                                                                                                                                                                                                                                                                  |

[releasing.md](./releasing.md) has the release procedure. [performance.md](./performance.md)
describes the two benchmark commands.

## Example applications

The workspace has five example applications. Each builds with tsdown and starts from its `dist`.
Run them from the repository root.

- **CLI.** `pnpm example:cli Ada` logs `Hello, Ada!` through Pino with pretty output, then shuts
  down. The [greeting module](../examples/example-cli/src/modules/greeting/greeting.module.ts)
  constructs its service Layer from the settings the module owns. The
  [app module](../examples/example-cli/src/app.ts) imports the greeting module, and the
  [entrypoint](../examples/example-cli/src/main.ts) composes and runs the scoped application.
- **gRPC.** `pnpm example:grpc` starts the unary gRPC greeter on loopback port 50051. The
  [gRPC example README](../examples/example-grpc/README.md) has the `grpcurl` call, `GRPC_PORT` and
  schema generation.
- **uWebSockets.js.** `pnpm example:uws` starts an HTTP application with service keys and
  signal-aware shutdown on `http://127.0.0.1:3000`. The
  [uWebSockets.js example README](../examples/example-uws/README.md) has its routes, `HOST`, `PORT`,
  WebSockets and schema generation.
- **UI.** `pnpm example:ui-ripple` starts Vite on `http://localhost:5173`, serving pages, layouts and
  slots rendered by Ripple and hydrated in the browser: `/`, `/users`, `/users/2` (the detail as a
  slot over the list), `/dashboard?range=week` and `/counter` (a server action). The
  [UI example README](../examples/example-ui-ripple/README.md) has the layout of its modules and what it
  does not do yet. The same example on React is `pnpm example:ui-react`, which serves
  `examples/example-ui-react` on the same address; the
  [React example README](../examples/example-ui-react/README.md) has its layout.
  `pnpm test:integration` also builds and runs both examples.
- **Kafka.** The [Kafka example README](../examples/example-kafka/README.md) documents its own
  commands: create two topics on a local broker, then run `pnpm build`,
  `pnpm --filter @efkit/example-kafka build` and
  `KAFKA_BROKERS=127.0.0.1:9092 pnpm --filter @efkit/example-kafka start`.
- **Protocols.** The [protocols example README](../examples/example-protocols/README.md) documents its
  own commands: `pnpm build`, `pnpm --filter @efkit/example-protocols build` and
  `pnpm --filter @efkit/example-protocols start` serve tRPC and JSON-RPC on port 3001 and Socket.IO on port 3003.

## Type-checking and linting

- `pnpm typecheck` runs `scripts/typecheck.mjs`, which starts with the Effect-aware TypeScript
  7.1 compiler through `effect-tsgo tsc --noEmit` over the root project, then runs it for each
  project excluded from the root one because it has a profile of its own, and ends with the
  documentation application's own type-check. TypeScript and Effect errors fail the check. Effect
  warnings stay visible and advisory: `tsconfig.json` sets `ignoreEffectWarningsInTscExitCode` to
  `true`. Suggestion-level diagnostics are omitted from the CLI output, because
  `includeSuggestionsInTsc` is `false`, and remain available in the editor.
- The last step, `pnpm --filter @efkit/docs typecheck`, runs `astro sync && astro check` over the
  documentation application's sources, the `.astro` components among them. `apps/docs/tsconfig.json` is that
  application's source project, on Astro's `strictest` profile. `apps/docs/tsconfig.typedoc.json`
  is the project of the API reference only: TypeDoc documents the published declarations, which
  it takes as entry points, and the documentation build type-checks them with the same file.
  The listings under `apps/docs/examples` are excluded: they are excerpts shown on pages, not
  modules of the application.
- `pnpm lint` keeps the Efkit architecture plugin and enables Oxlint's type-aware engine,
  `oxlint-tsgolint`, through `--type-aware`. `oxlint.config.ts` extends
  `@efkit/config/oxlint/base`, which loads the `efkit` plugin from `@efkit/oxlint-plugin`, so the
  command builds that package first.
- tsrs owns service-key analysis, standard decorator lowering and declaration emission.
  `tsrsTransform()` in `packages/core/compiler/src/compiler/tsrs-transform.ts` is the plugin that
  lowers decorators for the tsdown build and for Vitest. tsdown bundles on Rolldown.
- `@effect/tsgo`, TypeScript, Oxlint and `oxlint-tsgolint` are pinned to a combination that
  `@effect/tsgo` supports. The `effect-tsgo` wrappers run the packaged Effect binaries without
  rewriting `node_modules` or the shared pnpm store. The plugin configuration key is
  `@effect/language-service`.
- A `@effect-diagnostics-next-line` directive at an interop boundary keeps an untagged error or an
  arbitrary thrown value as it is. The failure type and its identity stay unchanged.

### TSRX tooling

The UI example and Ripple fixture projects select `ripple/compiler` and Ripple JSX types in their
TypeScript configurations. The TSRX VS Code extension supplies its TypeScript plugin on the classic
TypeScript backend. The workspace's native TypeScript 7 check does not check `.tsrx` files; Vite
and Vitest compile them for builds and tests.

The installed Ripple compiler can fail to generate editor mappings for a file containing `@try`
with `No source map entry`. The TypeScript 7 content mapper uses the same transform, so it does not
resolve that failure. Oxfmt does not format `.tsrx`; TSRX's formatter uses Prettier and
`@tsrx/prettier-plugin`.

### Effect diagnostic severity

The `@effect/language-service` plugin entry in `tsconfig.json` turns the `unstableApiUsage` and
`experimentalApiUsage` rules off through `diagnosticSeverity`: the workspace relies on unstable
and experimental Effect APIs and accepts their use everywhere, so the compiler reports neither.
`apps/efkit/tsconfig.json`, the UI examples' configs and the application templates the scaffolder
writes set the same option. `node_modules/@effect/tsgo/schema.json` lists every rule with its
default severity.

- The `reflect-metadata` rule, for Efkit libraries and for third-party ones, is in
  [AGENTS.md](../AGENTS.md#development-and-validation).

## Tests

- `pnpm test` runs `vitest run` once. It covers `packages/**/*.test.ts`,
  `apps/efkit/test/**/*.test.ts` and `examples/example-*/test/**/*.test.ts`, and skips
  `*.integration.test.ts`.
- `pnpm test:integration` sets `EFKIT_TEST_INTEGRATION=1` and runs only
  `packages/**/*.integration.test.ts`: the tests that listen on or connect to a port.
- The live test of `@efkit/feature-launchdarkly` starts `ldcli dev-server`, the local server the
  LaunchDarkly CLI ships for testing flags. `EFKIT_TEST_LDCLI` names that binary; it is `ldcli`
  on the path when unset, and the test is skipped when the CLI is absent. CI's `node` job
  installs it from its release.
- `pnpm test:bun` runs the unit tests of `@efkit/feature` on Bun too: the package names no
  platform adapter. The LaunchDarkly and Unleash adapters wrap Node SDKs, so their unit tests
  run on Node alone.
- `vitest.config.ts` loads `tsrsTransform()` as a plugin and maps each `@efkit/*` package to its
  source.
- `@effect/vitest` provides scoped Effect tests. `it.effect` runs a test with the test clock and
  test console. `it.live` runs it with the live services. Use `it.live` or an ordinary Vitest test
  when real time, a host boundary or Promise behavior is part of the test.

[AGENTS.md](../AGENTS.md#test-coverage) has the test coverage rules.

## Effect

Root `effect` is installed at 4.2.0, the pin the runtime packages use, so agents can read
`node_modules/effect/AGENTS.md` and the matching source. Follow the guidance in
[AGENTS.md](../AGENTS.md#learning-more-about-effect) before writing Effect code.

To use the official [Effect skill](https://github.com/Effect-TS/skills) and the other agent skills
locally, install them from your local `skills-lock.json`. `.gitignore` lists that file, so it
belongs to one machine.

```sh
DISABLE_TELEMETRY=1 DO_NOT_TRACK=1 pnpm dlx skills experimental_install \
  --agent github-copilot --frozen-lockfile
```

## Shared profiles

`@efkit/config` is a development dependency that holds the shared TypeScript and Oxlint profiles.
In this workspace, the root `tsconfig.json` extends `@efkit/config/ts-config.json`, library builds
extend `@efkit/config/ts-config.module.json`, compiler and linter packages extend
`@efkit/config/ts-config.tooling.json`, and `oxlint.config.ts` extends
`@efkit/config/oxlint/base`.

TypeScript consumers can extend `@efkit/config/ts-config.json`,
`@efkit/config/ts-config.module.json`, `@efkit/config/ts-config.app.json`,
`@efkit/config/ts-config.ripple.json` for Ripple UI applications or
`@efkit/config/ts-config.react.json` for React UI applications. Compiler and linter packages use
`@efkit/config/ts-config.tooling.json`. The Oxlint exports are `@efkit/config/oxlint`,
`@efkit/config/oxlint/base`, `@efkit/config/oxlint/package`, `@efkit/config/oxlint/module`,
`@efkit/config/oxlint/app` and `@efkit/config/oxlint/tooling`. The JSON and config assets need no
build. [packages/core/config/README.md](../packages/core/config/README.md) describes each profile.
