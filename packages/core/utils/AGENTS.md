# Utility guidelines

Inherit [package guidelines](../../AGENTS.md) and
[repository guidelines](../../../AGENTS.md).

- Keep utilities framework-free: no Efkit, Effect or Node runtime dependencies.
- Provide reusable typed tokens, decorator composition/target resolution and
  shared types, not DI, metadata storage or lifecycle implementations.
- Preserve typed symbol identity and inference for injection, metadata and stores.
- Resolve standard/manual class and method targets without invoking getters.
- Compose decorators in declared order, forward replacements and preserve errors.
- Reject unsupported targets explicitly rather than treating them as class metadata.
- Core may re-export conveniences. Set/GetMetadata belong in core because they
  operate on core's registry; do not move them into utils.
