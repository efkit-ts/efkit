# Oxlint plugin guidelines

Inherit [package guidelines](../AGENTS.md) and
[repository guidelines](../../AGENTS.md). Use the Node tooling profile.

## Export checks

- Count top-level exported value names, including destructuring, aliases,
  namespace/default exports and ambient values. Overloads of one function count once.
- Exclude type/interface and explicit type-only imports/exports. Merged
  interface/class declarations still count as values.
- Runtime export * is unverifiable and rejected; named and type-only exports differ.
- Pure explicit barrels may expose multiple values when allowBarrelFiles is
  enabled. Runtime implementations/value imports remove the exemption.
- Preserve public entrypoints and configured compiler-fixture exemptions; do
  not weaken package-wide checks to make tests pass.

## Architecture checks

- Keep the engine generic. Efkit layout opinions belong in @efkit/config.
- Without options, enforce nothing. Omitted sections are inactive; false disables them.
- Every matching policy applies: allowlists intersect and deny wins.
  Omitted allow is unrestricted; an empty allowlist permits nothing.
  allowTypeOnly extends only an explicit allowlist for type-only imports.
- Source roots are package-relative and configurable. Captures are literal;
  unknown/invalid captures and executable config values must fail explicitly.
- Check all supported import/re-export forms, type-only forms, require, aliases,
  inherited tsconfig mappings, JS-to-TS resolution and symlinks.
- Public sibling-package exports remain external dependencies; aliases must not
  bypass local boundaries. Preserve builtin normalization and local shadowing.
- Non-executable checks are syntactic, not proof of transitive side-effect freedom.
- Preserve per-file scope, report order and JSON/config parity. Do not silently
  add project-wide import-cycle analysis or runtime graph responsibilities.
- Do not add automatic moves/refactors that can change initialization or public APIs.
- Use RuleTester/Vitest plus the real JSON CLI integration to verify relevant
  syntax/resolution paths; identical messages do not make those paths redundant.
