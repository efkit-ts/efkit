# Compiler integration guidelines

Inherit [package guidelines](../AGENTS.md) and
[repository guidelines](../../AGENTS.md). Use the Node tooling profile.

- Use tsrs for `serviceKey` analysis and standard decorator/TypeScript
  lowering; do not introduce legacy decorators or reflection-based DI.
- Analyze before transforms erase types. Generate lazy token references;
  runtime graph validation remains authoritative.
- Recognise only the canonical `serviceKey` export of `@efkit/core` by symbol identity:
  resolve it through the `@efkit/core` module symbol (`getMemberInModuleExports`) and
  compare dereferenced symbols. Import aliases, local re-exports and namespace imports
  count; identifier text never does.
- Rewrite only calls lexically inside instance-method bodies of class declarations. Pass
  `this` in the body and arrow functions; hoist a receiver to the method body's first
  statement for nested functions. Skip parameter initialisers, static methods,
  constructors, accessors, field initialisers, class expressions, object-literal methods
  and module-level functions, and leave the calls inside a nested class to that class.
- A `serviceKey` token must be a class or abstract class declared at module level of the
  same file or an import binding visible from the class declaration. Anything else becomes
  a deferred diagnostic in the class fact, reported when the class is planned.
- Class providers construct with zero arguments. Factory/value bindings retain
  ordinary JavaScript constructor behavior.
- Dynamic selection works for classes whose defining source has been compiled.
- Preserve source positions, original code and source maps when applying edits.
- `tsrsTransform()` supports tests without service-key analysis. Published packages ship
  generated wiring; do not analyze node_modules or declaration files.
- Retain compiler fixtures for distinct entry paths, aliases and diagnostics;
  manually bound runtime tests do not replace compiler tests.
