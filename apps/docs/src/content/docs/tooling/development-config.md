---
title: Development configuration
description: Choose TypeScript and Oxlint profiles.
---

`@efkit/config` provides development configuration. It is not a runtime
dependency. The package is not published yet; a local scaffold links it from
the development workspace.

## TypeScript profiles

Choose the profile for your project:

| Export                                 | Intended use                     |
| -------------------------------------- | -------------------------------- |
| `@efkit/config/ts-config.json`         | Strict environment-neutral base. |
| `@efkit/config/ts-config.module.json`  | Portable libraries and modules.  |
| `@efkit/config/ts-config.app.json`     | Node applications and CLIs.      |
| `@efkit/config/ts-config.tooling.json` | Node-based tooling.              |

Install `@types/node` when using a Node profile. The profiles default to
type-checking only. The [compiler guide](/tooling/compiler/) explains the
separate build plugin.

## Oxlint profiles

`@efkit/config/oxlint`, `@efkit/config/oxlint/module`, and
`@efkit/config/oxlint/package` apply package conventions.
`@efkit/config/oxlint/app` adds application boundaries.
`@efkit/config/oxlint/tooling` targets Node tooling, and
`@efkit/config/oxlint/base` provides common rules without a package-role policy.

`@efkit/config/architecture` exports the architecture presets.

For configuration examples and the architecture presets, see the
[`@efkit/config` README](https://github.com/efkit-ts/efkit/tree/main/packages/config).
