# @effex/config

Shared development configuration, not an application runtime dependency.
Install it as a dev dependency with Oxlint and the compiler tools you use.
Node.js 24+ is required for the ESM configuration files.

Maintainer rules and profile restrictions are in [AGENTS.md](./AGENTS.md).

## TypeScript

```json
{
  "extends": "@effex/config/ts-config.module.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src/**/*.ts"]
}
```

- `@effex/config/ts-config.json`: strict, environment-neutral base.
- `@effex/config/ts-config.module.json`: portable library/module profile, no ambient Node globals.
- `@effex/config/ts-config.app.json`: application/CLI profile with Node types.
- `@effex/config/ts-config.tooling.json`: separate Node tooling profile for compilers and linters.

Consumers of Node profiles must install `@types/node`. All profiles default to
type-checking only. Library declaration builds can override `noEmit: false`,
`declaration: true` and `emitDeclarationOnly: true`.

## Oxlint

```ts
// oxlint.config.ts
import { defineConfig } from "oxlint";
import modules from "@effex/config/oxlint";

export default defineConfig({
  extends: [modules],
  ignorePatterns: ["**/dist/**"],
});
```

- `@effex/config/oxlint`, `/oxlint/package` or the compatibility `/oxlint/module`: single-export and package
  code-type folder conventions, without clean-architecture layer rules.
- `/oxlint/app`: feature-module isolation and strict Clean Architecture inside
  `src/modules/<name>/`; `src/infrastructure/<name>/` uses code-type folders
  without inner-layer direction. Shared `src/contracts/` uses contract subfolders.
- `/oxlint/tooling`: code-type folders for Node tooling.
- `/oxlint/base`: common strict rules without a package-role policy.

All profiles require braces around control-flow bodies, including single statements.

The package owns and resolves `@effex/oxlint-plugin`, so consumers do not need to
guess a plugin path under their own `node_modules`. Ignore patterns remain in
the consumer configuration because they are relative to that configuration.
Use normal Oxlint overrides for package-specific restrictions.

These are static config assets and need no build. In this monorepo the lint
command builds the workspace plugin before loading a profile.

## Architecture presets

The plugin owns generic checks; this package owns Effex's opinions. All presets
return declarative `effex/architecture` options:

- `packageArchitecture()`: code-type folders, types/contracts, library
  independence and public declared package imports. Filename suffix enforcement
  is disabled by default; consumers may provide their own naming policies.
- `appBoundaries()`: feature isolation, infrastructure access, shared-code
  boundaries and import hygiene, without an inner-layer policy.
- `cleanModules()`: inward dependencies and framework restrictions for
  `src/modules/*` only, independent of naming and app-wide isolation.
- `appArchitecture()`: app locations and naming plus both application policies.

```ts
import { defineConfig } from "oxlint";
import base from "@effex/config/oxlint/base";
import { appArchitecture, packageArchitecture } from "@effex/config/architecture";

export default defineConfig({
  extends: [base],
  overrides: [
    {
      files: ["examples/*/source/**/*.ts"],
      rules: { "effex/architecture": ["error", appArchitecture({ root: "source" })] },
    },
    {
      files: ["packages/*/src/**/*.ts"],
      rules: { "effex/architecture": ["error", packageArchitecture()] },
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
[shared package guidelines](../AGENTS.md) and
[application example guidelines](../../examples/AGENTS.md).
