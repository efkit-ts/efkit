# @effex/utils

Portable typed token and decorator utilities.

Dependency restrictions and maintenance rules are in [AGENTS.md](./AGENTS.md).

```ts
import { createToken, applyDecorators } from "@effex/utils";

const Name = createToken<string>("Name");
```

- `createToken<T>` creates a typed symbol usable with core injection, metadata
  and lifecycle stores without casts.
- `applyDecorators` composes standard class/method decorators in the listed order
  and forwards function replacements.
- `resolveDecoratorTarget` normalizes standard and manual class/method decorator
  targets, without invoking property getters.
- Shared types include `Awaitable`, `Class`, `ServiceClass`, `TypedToken` and
  decorator contracts.

Core re-exports module-facing conveniences such as `createToken` and
`applyDecorators`. `SetMetadata` and `GetMetadata` remain in core because they
operate on its definition registry.
