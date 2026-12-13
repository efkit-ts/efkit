---
title: Modules and providers
description: Register providers, control visibility, and choose a lifetime.
---

A module is a class marked with `@Module()`. Use `@UseLayer` to register a
service and `@UseModule` to import another module. The
[first application](/get-started/first-application/) registers a service and
reads it from a handler with `yield* serviceKey(GreetingService)`.

The compiler records direct service-key reads in class instance methods.
When Efkit constructs a class provider, it checks that the dependencies are
visible and binds them after construction. A class registered directly as a
provider is constructed without arguments. When a class needs constructor
arguments, register a generator factory with `@UseLayer({ token, use })` and
construct the class in that factory. The factory can read visible dependencies
with `yield* serviceKey(Token)`.

Efkit does not bind service keys on instances supplied as values or created by
a factory. Give those instances their dependencies when you construct them. See
the [compiler guide](/tooling/compiler/) for the supported token and method
positions.

## Visibility

### Direct imports

A module sees its own providers and providers in its direct imports.
Here `ConsumerModule` can read `Message`, but `AppModule` cannot: importing
`ConsumerModule` does not also expose `MessageModule`.

```ts
import { Module, UseLayer, UseModule, type ModuleContext } from "@efkit/core";

class Message {
  read() {
    return "Hello";
  }
}

@Module()
@UseLayer(Message)
class MessageModule {}

@Module()
@UseModule(MessageModule)
class ConsumerModule {
  onStartupStart(module: ModuleContext) {
    module.logger.info(module.get(Message).read());
  }
}

@Module()
@UseModule(ConsumerModule)
class AppModule {}
```

### Shared imports

Remove `@UseModule(MessageModule)` from `ConsumerModule` and share the import
from the root instead:

```ts
@Module()
@UseModule(MessageModule, { shared: true })
@UseModule(ConsumerModule)
class AppModule {}
```

Now both the root and `ConsumerModule` can read `Message`. A descendant
inherits a shared import only if every path to it shares that import and
the imported module is not itself an ancestor.

### Global modules

Alternatively, with no direct import on `ConsumerModule`, declare
`MessageModule` global and import it in one branch:

```ts
@Module({ visibility: "global" })
@UseLayer(Message)
class MessageModule {}

@Module()
@UseModule(MessageModule)
class InfrastructureModule {}

@Module()
@UseModule(InfrastructureModule)
@UseModule(ConsumerModule)
class AppModule {}
```

Now `ConsumerModule` can read `Message` even though the import is in a
different branch. All modules can see a global module once it is imported;
the global declaration alone does not register it.

Try the [module visibility example](/guides/module-visibility/) to see a
sibling lookup fail and a direct import succeed. To see how module settings
are scoped, see [Configure an application](/guides/configuration/).

## Lifetimes

Class and factory providers support these lifetimes:

| Lifetime    | Behavior                                                                        |
| ----------- | ------------------------------------------------------------------------------- |
| `singleton` | The default. One value is acquired for the application.                         |
| `request`   | One value is acquired per operation and released when the operation ends.       |
| `transient` | A new value is acquired on each read. A disposable value needs an Effect scope. |

When request providers are registered, a top-level event dispatch creates an
operation. Its middleware, handler, and nested dispatches share request-scoped
values, as does each module's `onApplicationExecute` hook. A singleton factory
cannot capture a request or transient provider during construction. A class
method can read one while an appropriate operation or scope is active.

See the [`UseLayer` reference](/api/core/functions/uselayer/) and the
[provider lifetime tests](https://github.com/efkit-ts/efkit/blob/main/packages/core/app/test/provider-lifetime.test.ts)
for executable cases. The [dependency injection and layers guide](/guides/dependency-injection/)
shows registration forms and scopes. Run the
[provider lifetime example](/guides/provider-lifetimes/) to observe acquisition
and cleanup. To author a module of your own — with handlers, middleware,
decorators, and adapters — see
[Write your extension](/extensions/write-your-extension/).
