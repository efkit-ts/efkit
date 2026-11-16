# Compiler integration guidelines

Inherit [package guidelines](../AGENTS.md) and
[repository guidelines](../../AGENTS.md). Use the Node tooling profile.

- Use tsrs for constructor analysis and standard decorator/TypeScript lowering;
  do not introduce legacy decorators or reflection-based DI.
- Run inference before transforms erase types. Generate lazy token references
  and constructor factories; runtime graph validation remains authoritative.
- Analyze module declarations, `@UseLayer` provider inputs, statically referenced roots/imports, `@On`
  handlers, `@UseMiddleware` classes and class providers from declarations/static
  configure contributions.
  Preserve `@UseProvider` discovery as a compatibility entrypoint. Native Layer
  values are composed at runtime, not mistaken for injectable classes.
- Resolve symbols and aliases, not just matching identifier text. Reuse module
  export discovery within a configured project.
- createApplication roots are marked module classes. Direct Effect programs use
  createProgram and must not be discovered as class-root modules.
- UseLogger is UseModule composition and must mark its owning class for
  constructor discovery, while logger factories remain explicit factories.
- Constructor tokens must be class/abstract-class values imported as values.
  Erased interfaces, type-only imports, unions, generics and rest parameters
  require explicit factories rather than inferred constructor injection.
- Name injectable classes. Inherited constructors require an explicit supported
  constructor or a factory.
- Factory/value bindings bypass inference; ordinary event payload constructors
  are not injectable services.
- Dynamic class selection requires explicit injection metadata or factories.
- Preserve source positions, original code and source maps when applying edits.
- `tsrsTransform()` supports tests without inference. Published packages ship
  generated wiring; do not analyze node_modules or declaration files.
- Retain compiler fixtures for distinct entry paths, aliases and diagnostics;
  manually injected runtime tests do not replace inference tests.
