---
title: Development configuration
description: Choose TypeScript and Oxlint profiles.
---

`@efkit/config` provides development configuration. It is not a runtime
dependency.

## TypeScript profiles

Choose the profile for your project:

| Export                                 | Intended use                     |
| -------------------------------------- | -------------------------------- |
| `@efkit/config/ts-config.json`         | Strict environment-neutral base. |
| `@efkit/config/ts-config.module.json`  | Portable libraries and modules.  |
| `@efkit/config/ts-config.app.json`     | Node applications and CLIs.      |
| `@efkit/config/ts-config.ripple.json`  | Ripple UI applications.          |
| `@efkit/config/ts-config.react.json`   | React UI applications.           |
| `@efkit/config/ts-config.tooling.json` | Node-based tooling.              |

Install `@types/node` when using a Node profile. The profiles default to
type-checking only. The [compiler guide](/tooling/compiler/) explains the
separate build plugin.

## Oxlint profiles

`@efkit/config/oxlint`, `@efkit/config/oxlint/module`, and
`@efkit/config/oxlint/package` apply package conventions.
`@efkit/config/oxlint/app` adds application boundaries.
`@efkit/config/oxlint/tooling` targets Node tooling,
`@efkit/config/oxlint/ripple` and `@efkit/config/oxlint/react` a UI application's
module kinds on their renderer, and
`@efkit/config/oxlint/base` provides common rules without a package-role policy.

`@efkit/config/architecture` exports the architecture presets.

For configuration examples and the architecture presets, see the
[`@efkit/config` README](https://github.com/efkit-ts/efkit/tree/main/packages/core/config).
