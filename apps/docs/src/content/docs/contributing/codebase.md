---
title: Codebase overview
description: The folders of the repository and the rules that keep packages in order.
---

Efkit is a pnpm workspace. Every folder under `packages/` that has a
`package.json` is one npm package, and a package's name never changes with its
folder: `packages/http/http` is `@efkit/http`.

## Folders

| Folder                  | Holds                                                                                                                                                                                                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`         | The building blocks: `@efkit/utils`, `@efkit/core`, `@efkit/app` and `@efkit/events`. The tooling: `@efkit/compiler`, `@efkit/config` and `@efkit/oxlint-plugin`.                                                                                                                |
| `packages/<capability>` | One folder per capability, named after its page under Capabilities: `cli`, `databases`, `file-storage`, `graphql`, `http`, `messaging`, `observability`, `resilience`, `rpc`, `schemas`, `tasks` and `websockets`. Each holds that capability's packages, its adapters included. |
| `packages/extensions`   | The [extensions](/extensions/): `rest`, `upload`, `change-tracker`, `state-machine`, `apidocs`, `renderer`, `renderer-jsx`, `schema-cli` and the outbound `client*` packages.                                                                                                    |
| `apps/`                 | `efkit` is the `@efkit/create` scaffolder, `docs` is this site, and `benchmark` measures the runtime.                                                                                                                                                                            |
| `examples/`             | Five example applications: a CLI, gRPC, Kafka, protocols and uWebSockets.js.                                                                                                                                                                                                     |
| `docs/`                 | The design references and procedures, starting with [architecture](https://github.com/efkit-ts/efkit/blob/next/docs/architecture.md) and the [package map](https://github.com/efkit-ts/efkit/blob/next/docs/packages.md).                                                        |
| `scripts/`              | Release preparation and publication, documentation assembly, and checks.                                                                                                                                                                                                         |

## Rules between packages

- Core depends on `@efkit/utils` only. A capability depends on core and on
  other capabilities, never on `@efkit/app`. An application composes core with
  the capabilities it selects.
- Across a package boundary, import the package's public entrypoints.
- `@efkit/config` is a development dependency and stays out of the runtime
  dependency graph.
- `@efkit/messaging` consumes messages. An application that only publishes
  never installs it.
- An application is a composition root; nothing imports it.

`pnpm deps` checks these rules on the resolved imports.

## Inside a package

`src/` is organized by code kind: `services/`, `decorators/`, `types/`, `lib/`
and `contracts/`. The public entrypoints are barrels at the root of `src/`,
`index.ts` among them. A file has at most one value export. The README
documents the public API, and `test/` holds the tests.

The [module authoring guide](https://github.com/efkit-ts/efkit/blob/next/docs/module-authoring.md)
and [AGENTS.md](https://github.com/efkit-ts/efkit/blob/next/AGENTS.md) hold the
rules for writing a module, a capability or an extension.

## Where a new package goes

Put a new package in the folder of its capability, or in `packages/extensions`
when it is an extension. A new capability also needs a page under Capabilities
in the sidebar: the documentation build fails when a capability folder and its
page do not match.
