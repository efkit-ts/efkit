---
title: Compiler and builds
description: Configure service-key analysis and standard decorator lowering.
---

Use `efkitCompiler()` from `@efkit/compiler` in your tsdown or Rolldown build.
The scaffolder configures it for you. See
[manual setup](/get-started/installation/#manual-setup) for a minimal tsdown
and TypeScript configuration.

The compiler analyzes class declarations and records their direct
`serviceKey` dependencies. It rewrites covered calls so an Efkit-constructed
class provider can read the bound service from its instance. Efkit validates
dependency visibility and cycles before the application is ready.

## Example

In `tsdown.config.ts`, install the compiler plugin for the application entry:

```ts
import { efkitCompiler } from "@efkit/compiler";
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/main.ts" },
  plugins: efkitCompiler(),
  deps: { neverBundle: [/^@efkit\//, /^@effect\//, /^effect(?:\/|$)/] },
  format: "esm",
  fixedExtension: false,
});
```

For example, the compiler records the handler's read of `GreetingService`:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { On, UseEvents } from "@efkit/events";

class GreetingService {
  greet() {
    return "Hello!";
  }
}

@On("greet")
class Greet {
  *handle() {
    const greetings = yield* serviceKey(GreetingService);
    return greetings.greet();
  }
}

@Module()
@UseLayer(GreetingService)
@UseEvents({ handlers: [Greet] })
class GreetingModule {}
```

Build the application's host with `pnpm exec tsdown`. See the
[dependency injection guide](/guides/dependency-injection/) for provider
factories and native Effect layers.

## Supported reads

In an instance method, `serviceKey(Token)` can name a class, an abstract class,
or a symbol created with `createToken`. The token must be a module-level
declaration or an import. A shadowed or method-local token cannot be bound.

The compiler covers instance-method bodies, including nested callbacks and
methods of object literals created inside them. Calls in static methods,
constructors, accessors, field or parameter initializers, class expressions and
module-level functions are not rewritten; those calls read the Effect context
instead. A provider literal's `use` factory and a generator argument typed
`LazyGenerator` or `LazyOptions` are also left alone: their reads are resolved
when the generator runs. Read native Effect keys in a provider or options
generator.

Instances supplied as values or created by a factory get no bindings. Pass
their constructor dependencies when creating them. Bindings are available only
after construction.

Efkit uses standard decorators. Its own execution does not require
`reflect-metadata`.

See the [`efkitCompiler` reference](/api/compiler/functions/efkitcompiler/)
and the [compiler tests](https://github.com/efkit-ts/efkit/blob/main/packages/core/compiler/test/compiler.test.ts).
