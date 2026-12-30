# @efkit/config

[![npm](https://img.shields.io/npm/v/@efkit/config/alpha)](https://www.npmjs.com/package/@efkit/config)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/core/config)

Shared development configuration, not an application runtime dependency.
Install it as a dev dependency with Oxlint and the compiler tools you use.
Node.js 24+ is required for the ESM configuration files.

Maintainer rules and profile restrictions are in [AGENTS.md](./AGENTS.md).

## TypeScript

```json
{
  "extends": "@efkit/config/ts-config.module.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src/**/*.ts"]
}
```

- `@efkit/config/ts-config.json`: strict, environment-neutral base. It reports unreachable
  code as errors (`allowUnreachableCode: false`).
- `@efkit/config/ts-config.module.json`: portable library/module profile, no ambient Node globals.
- `@efkit/config/ts-config.app.json`: application/CLI profile with Node types.
- `@efkit/config/ts-config.ripple.json`: Ripple UI application profile with Node and DOM types,
  and Ripple JSX settings.
- `@efkit/config/ts-config.react.json`: React UI application profile with Node and DOM types,
  and the automatic React JSX runtime.
- `@efkit/config/ts-config.tooling.json`: separate Node tooling profile for compilers and linters.

Consumers of Node profiles must install `@types/node`. All profiles default to
type-checking only. Library declaration builds can override `noEmit: false`,
`declaration: true` and `emitDeclarationOnly: true`.

For Ripple editor support, install `ripple` and select its TSRX compiler in the
application's own configuration:

```json
{
  "extends": "@efkit/config/ts-config.ripple.json",
  "tsrx": { "compiler": "ripple/compiler" },
  "include": ["src/**/*.ts", "src/**/*.tsrx"]
}
```

## Oxlint

```ts
import modules from "@efkit/config/oxlint";
// oxlint.config.ts
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [modules],
  ignorePatterns: ["**/dist/**"],
});
```

- `@efkit/config/oxlint`, `/oxlint/package` or the compatibility `/oxlint/module`: single-export and package
  code-type folder conventions, without clean-architecture layer rules.
- `/oxlint/app`: feature-module isolation and strict Clean Architecture inside
  `src/modules/<name>/`; `src/infrastructure/<name>/` uses code-type folders
  without inner-layer direction. Shared `src/contracts/` uses contract subfolders.
- `/oxlint/tooling`: code-type folders for Node tooling.
- `/oxlint/ripple` and `/oxlint/react`: a UI application's profile for the renderer, whose own
  module kinds (`components`, `pages`, `layouts`, `slots`, `hooks`) may import its packages.
  They warn when a relative import climbs more than two directories, while
  `efkit/architecture` still rejects cross-module imports.
- `/oxlint/base`: common strict rules without a package-role policy.

All profiles require braces around control-flow bodies, including single statements.
`require-yield` is off: a provider's `use` generator is how a value is built at
acquisition, even when it reads no dependency.

The package owns and resolves `@efkit/oxlint-plugin`, so consumers do not need to
guess a plugin path under their own `node_modules`. Ignore patterns remain in
the consumer configuration because they are relative to that configuration.
Use normal Oxlint overrides for package-specific restrictions.

These are static config assets and need no build. In this monorepo the lint
command builds the workspace plugin before loading a profile.

## Architecture presets

The plugin owns generic checks; this package owns Efkit's opinions. All presets
return declarative `efkit/architecture` options:

- `packageArchitecture()`: code-type folders, types/contracts, library
  independence and public declared package imports. Filename suffix enforcement
  is disabled by default; consumers may provide their own naming policies.
- `appBoundaries()`: feature isolation, infrastructure access, shared-code
  boundaries and import hygiene, without an inner-layer policy.
- `cleanModules()`: inward dependencies and framework restrictions for
  `src/modules/*` only, independent of naming and app-wide isolation.
- `appArchitecture()`: app locations and naming plus both application policies.
- `basicModular()`: isolated feature modules with the existing app folders and a flat `domain/`
  folder per module. Domain files (`*.entity.ts`, `*.repository.ts`, `*.service.ts`,
  `*.type.ts`) may use libraries such as MikroORM but must not depend on the module's app side.
- `uiArchitecture(framework)`: a UI application, `src/modules/<name>/<kind>/` with one
  folder per kind and no layers. The framework's own kinds (`"ripple"`: `components`,
  `pages`, `layouts`, `slots`, `hooks`, `tracks`, `atoms`) may use the module's other
  kinds; the rest may use Efkit and Effect but not the framework's packages or kinds.
  `@efkit/config/oxlint/ripple` is the profile.

```ts
import { appArchitecture, packageArchitecture } from "@efkit/config/architecture";
import base from "@efkit/config/oxlint/base";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [base],
  overrides: [
    {
      files: ["apps/*/source/**/*.ts"],
      rules: { "efkit/architecture": ["error", appArchitecture({ root: "source" })] },
    },
    {
      files: ["packages/*/src/**/*.ts"],
      rules: { "efkit/architecture": ["error", packageArchitecture()] },
    },
  ],
});
```

The root defaults to `src` within each package. Overrides replace the specified
section, rather than secretly merging allowlists. Use `false` to disable a
section, or supply your own arrays and import settings. `defineArchitecture`
from the plugin also accepts a factory returning these same JSON-compatible
options. See [the full policy API](../oxlint-plugin/README.md#architecture).

Repository layout and boundary requirements are documented in the
[shared package guidelines](../../AGENTS.md) and
[application example guidelines](../../../apps/AGENTS.md).
