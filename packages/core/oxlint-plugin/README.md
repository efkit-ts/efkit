# @efkit/oxlint-plugin

[![npm](https://img.shields.io/npm/v/@efkit/oxlint-plugin/alpha)](https://www.npmjs.com/package/@efkit/oxlint-plugin)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/core/oxlint-plugin)

Oxlint rules for Efkit TypeScript modules. Uses Oxlint's JS plugin API and is
compatible with ESLint v9+.

Repository maintainer rules are in [AGENTS.md](./AGENTS.md). The rule behavior
and consumer configuration API remain documented below.

## Usage

Install the package and Oxlint, then add this to `.oxlintrc.json`:

```json
{
  "jsPlugins": [
    {
      "name": "efkit",
      "specifier": "@efkit/oxlint-plugin"
    }
  ],
  "rules": {
    "efkit/one-export-per-file": ["error", { "allowBarrelFiles": true }]
  }
}
```

Run `pnpm exec oxlint`. To use another configuration filename, pass
`--config path/to/config.json` explicitly.

## relative-module-imports

Warns when a relative import in `<root>` climbs more than two directories, for
example `../../../shared/lib/money.lib`. Use an alias such as
`@modules/<name>/...` or `@shared/...` instead. Imports with up to two `../`
segments are allowed. The UI profiles configure this rule as a warning, so it
does not block builds or running the application; cross-module imports remain
errors through `efkit/architecture`.

Option: `root` (default `src`). The rule checks `import`, `export ... from`,
`export * from` and `import()` with a literal specifier.

```json
"efkit/relative-module-imports": ["warn", { "root": "src" }]
```

## one-export-per-file

Allows **at most one exported value name** per file. Zero exports are valid.
Interfaces, type aliases, `export type` declarations and inline type-only
specifiers do not count.

```ts
// Valid: one value, any number of types.
export interface Options {}
export type Result = string;
export class Service {}
```

```ts
// Invalid: two value exports.
export const first = 1;
export const second = 2;
```

Named re-exports and namespace re-exports count too by default. Each declarator, destructured binding and exported alias counts
separately. Overload declarations for one exported function count once.
Classes, enums, namespaces and ambient value declarations count as values.
Only the file's top-level exports are checked, not members inside a namespace.

Local exports of interfaces, type aliases and type-only imports are recognized
even without an explicit `type` specifier. A merged interface/class still counts
as a value. Imports and re-exports from other modules must use explicit type-only
syntax to be excluded; the rule does not resolve other files.

Runtime `export *` is rejected because it can expose multiple values without
listing their names. Use named exports, or `export type *` for types.
`export * as namespace` counts as one value export. TypeScript `export =` counts
as one value export. CommonJS assignments are outside this rule's scope.

No automatic fix is offered: moving declarations to another file can change
imports, initialization order and public APIs.

### Pure barrel files

`allowBarrelFiles` defaults to `false`. When `true`, files containing only named
re-exports, namespace re-exports and type-only declarations/imports/exports are
allowed to expose multiple values. No runtime declarations or value imports may
appear in these barrels. Adding an implementation makes the whole file subject
to the single-export limit again. Runtime `export *` remains disallowed.

The workspace enables this option through shared profiles in `oxlint.config.ts`.
See [AGENTS.md](./AGENTS.md) for repository export and fixture-exemption rules.
`pnpm lint` builds the plugin before invoking Oxlint, so it works without
pre-existing build output and supports editor linting after that initial build.

Reusable profiles are available from `@efkit/config/oxlint`, `/oxlint/package`,
`/oxlint/app` and `/oxlint/tooling`.

## architecture

`efkit/architecture` is a declarative policy engine, not a hard-coded Clean
Architecture layout. Without options it enforces nothing. Folder names, layers,
package restrictions and declaration placement come from configuration.
`@efkit/config` supplies the opinionated presets.

Dependency and package-import selectors are matched once per source file. Applicable
target patterns are compiled once and reused across that file's imports.

When `imports.declaredDependencies` is enabled, `imports.bundledDependencies`
may list exact names from the package's `devDependencies` that its build embeds
into the distributed output. Verify the bundle separately; unlisted development
dependencies and names absent from the manifest remain disallowed.
`imports.generatedModules` lists specifier prefixes of modules a build tool
generates, such as `virtual:efkit/`; those imports are not resolved or checked.

### JSON rules

```json
{
  "rules": {
    "efkit/architecture": [
      "error",
      {
        "root": "src",
        "locations": { "allow": ["domain/**", "adapters/**"] },
        "naming": [{ "files": "domain/services/*.ts", "match": "*.service.ts" }],
        "dependencies": [{ "from": "domain/**", "allow": ["domain/**"] }],
        "imports": {
          "dynamic": "deny",
          "rules": [{ "from": "domain/**", "deny": ["@efkit/**"] }]
        }
      }
    ]
  }
}
```

Paths are relative to `root`, which defaults to `src` relative to the nearest
package manifest, not the lint config. Files outside that root are not checked.
This works with per-package overrides in a monorepo. `root: "."` covers the
package itself. `ignore` skips matching source files.

Patterns support `*` (within a path segment), `**` (across segments), `?`,
and named captures such as `{module}`. They do not support brace alternatives
or character classes. Captures in a source selector can be reused in its target
patterns:

```json
{
  "dependencies": [
    {
      "from": "modules/{module}/**",
      "allow": ["modules/{module}/**", "contracts/**"]
    }
  ]
}
```

This permits each module to use itself and shared contracts, not other modules.
Captured values are treated literally; unknown target captures are errors.

### Checks

| Option                         | What is checked                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `locations`                    | Allowed source paths; explicit `allowBarrels` admits pure named re-export files                                                       |
| `naming`                       | `files` selector and basename `match`; optional `ignore`, `when` declaration kind and `allowBarrels`                                  |
| `declarations`                 | Allowed `type`, `const`, `enum`, `abstract`, `class` or `function` declarations; optional type-only imports and non-executable syntax |
| `dependencies`                 | Local resolved imports, with `from`, optional `ignore`, `allow`, `allowTypeOnly` and `deny` path patterns                             |
| `imports.rules`                | External package/builtin specifiers, using the same direction fields and optional `typeOnly`                                          |
| `imports.dynamic`              | Whether computed module specifiers are allowed                                                                                        |
| `imports.unresolved`           | Whether unresolved `#` and absolute specifiers are allowed                                                                            |
| `imports.outsideRoot`          | Whether local imports may escape the source root                                                                                      |
| `imports.declaredDependencies` | Require runtime manifest dependencies; devDependencies do not qualify                                                                 |
| `imports.noSelfImport`         | Reject the current package's own public specifier, including mapped aliases                                                           |

Omitted checks are inactive. Every matching policy applies; allowlists intersect,
and a deny always wins. An omitted `allow` is unrestricted; `allow: []` allows
nothing. `allowTypeOnly` extends an explicit allowlist only for type-only
imports. Each entire check section can be set to `false`; the whole lint rule
can also be turned off with normal Oxlint severity configuration.

The engine checks imports, inline type imports, `import()` types, re-exports,
static `import()`, `require` and TypeScript import-equals declarations. Applicable
tsconfig `paths` and `baseUrl` mappings, inherited configs, JS-to-TS extensions
and symlinks are resolved. Workspace aliases to public exports of a sibling
package remain package dependencies; other aliases cannot bypass local boundaries.
Builtins are normalized to `node:` specifiers unless a local tsconfig mapping
shadows the unprefixed name.

`nonExecutable` is a syntax check: it rejects calls, functions, mutations,
decorators, static blocks and concrete class methods. It is not a proof of
transitive side-effect freedom. Erased ambient declarations can be used in
type-only files.

### Factories

```ts
import { appArchitecture } from "@efkit/config/architecture";
import base from "@efkit/config/oxlint/base";
import { defineArchitecture } from "@efkit/oxlint-plugin";
import { defineConfig } from "oxlint";

const policy = defineArchitecture(() =>
  appArchitecture({
    root: "source",
    naming: false,
  }),
);

export default defineConfig({
  extends: [base],
  rules: { "efkit/architecture": ["error", policy] },
});
```

Factories run while loading configuration and return the same JSON-compatible
options as the JSON form. They are not executable predicates sent to lint
workers. Embedded functions and invalid captures are rejected.

The previous `clean-architecture` and `folder-convention` rules remain available
for compatibility, but no shared profile enables them. Use `architecture` for
new policies. Project-wide import-cycle analysis is not part of this per-file
rule; runtime module-cycle validation remains separate. There is no automatic fix.
