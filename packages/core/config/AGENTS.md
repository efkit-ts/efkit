# Shared configuration guidelines

Inherit [package guidelines](../../AGENTS.md) and
[repository guidelines](../../../AGENTS.md).

## Profiles and packaging

- Keep config static; assets require no build.
- ESM config requires Node.js 24+. Node profiles require consumer-installed `@types/node`.
- The strict base is environment-neutral. Module/library profiles have no ambient
  Node globals; app/CLI and tooling profiles provide their separate Node environments.
- Default to type-checking only. Declaration builds may override `noEmit: false`,
  `declaration: true` and `emitDeclarationOnly: true`.
- Own plugin resolution through the declared `@efkit/oxlint-plugin` dependency,
  not guessed consumer node_modules paths.
- Keep ignore patterns in consumer configurations because their paths are relative.

## Policy ownership

- The plugin owns generic checks; config owns Efkit conventions and presets.
- Return declarative JSON-compatible architecture options. Factories are config
  construction, not predicates executed by lint workers.
- Keep `packageArchitecture()`, `appBoundaries()`, `cleanModules()`, `appArchitecture()`,
  `uiArchitecture()` and `basicModular()` responsibilities distinct; legacy rules remain
  compatibility-only.
- Default source roots to `src` but preserve configurable roots.
- Overrides replace sections, not hidden allowlist merges. Preserve explicit
  false disabling and caller-supplied arrays/import settings.
- Package filename suffix enforcement is off by default. Application/example
  conventions remain stricter.
- Follow [package layout](../../AGENTS.md) and
  [application boundaries](../../../apps/AGENTS.md) when updating presets.
