# Compiler integration guidelines

Inherit [package guidelines](../AGENTS.md) and
[repository guidelines](../../AGENTS.md). Use the Node tooling profile.

- Use tsrs for constructor analysis and standard decorator/TypeScript lowering;
  do not introduce legacy decorators or reflection-based DI.
- Run inference before transforms erase types. Generate lazy token references
  and constructor factories; runtime graph validation remains authoritative.
- Analyze class constructors independently of decorator, API and package names.
  Emit immutable class-local constructor facts without importing runtime helpers.
  Runtime module contributions alone decide which classes become services.
- Resolve constructor token symbols and aliases, not matching identifier text.
  Do not rediscover module graphs, provider declarations or capability semantics.
- Constructor tokens must be class/abstract-class values imported as values.
  Erased interfaces, type-only imports, unions, generics and rest parameters
  require explicit factories rather than inferred constructor injection.
- Inherited constructors require an explicit supported constructor or a factory.
- Defer unsupported-constructor diagnostics until provider planning. Unregistered
  DTOs and event payloads must remain usable; factory/value bindings bypass
  inferred construction. Explicit injection declarations override inferred facts.
- Dynamic selection works for classes whose defining source has been compiled.
- Preserve source positions, original code and source maps when applying edits.
- `tsrsTransform()` supports tests without inference. Published packages ship
  generated wiring; do not analyze node_modules or declaration files.
- Retain compiler fixtures for distinct entry paths, aliases and diagnostics;
  manually injected runtime tests do not replace inference tests.
