# Shared configuration guidelines

Inherit [package guidelines](../AGENTS.md) and
[repository guidelines](../../AGENTS.md).

## Profiles and packaging

- Keep config development-only and static; assets require no build.
- ESM config requires Node.js 24+. Node profiles require consumer-installed `@types/node`.
- The strict base is environment-neutral. Module/library profiles have no ambient
  Node globals; app/CLI and tooling profiles provide their separate Node environments.
- Default to type-checking only. Declaration builds may override `noEmit: false`,
  `declaration: true` and `emitDeclarationOnly: true`.
- Do not hard-code workspace paths, rootDir or outDir. Package builds extend a
  shared profile directly, not the workspace root config.
- Own plugin resolution through the declared `@effex/oxlint-plugin` dependency,
  not guessed consumer node_modules paths.
- Keep ignore patterns in consumer configurations because their paths are relative.

## Policy ownership

- The plugin owns generic checks; config owns Effex conventions and presets.
- Return declarative JSON-compatible architecture options. Factories are config
  construction, not predicates executed by lint workers.
- Keep `packageArchitecture()`, `appBoundaries()`, `cleanModules()` and `appArchitecture()`
  responsibilities distinct; legacy rules remain compatibility-only.
- Default source roots to `src` but preserve configurable roots.
- Overrides replace sections, not hidden allowlist merges. Preserve explicit
  false disabling and caller-supplied arrays/import settings.
- Package filename suffix enforcement is off by default. Application/example
  conventions remain stricter; do not rename public exports to satisfy labels.
- Follow [package layout](../AGENTS.md) and
  [application boundaries](../../examples/AGENTS.md) when updating presets.
