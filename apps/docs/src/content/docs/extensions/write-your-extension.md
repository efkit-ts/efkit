---
title: Write your extension
description: Compose a module from layers, events, and adapters over Effect.
---

An extension is a module that composes Efkit's three building blocks over
Effect. It declares providers with **layers**, receives work with **events**,
and integrates transports through an **adapter**. Most extensions use all
three; a small one may use only one. The
[Effect in Efkit](/fundamentals/effect/) page draws the architecture.

The [modules and providers](/fundamentals/modules/) and
[events and middleware](/fundamentals/events/) pages explain each mechanism;
this page shows how they fit together when you write your own module.

## The module

```ts
import type { ModuleContext } from "@efkit/core";
import { Module } from "@efkit/core";

@Module()
class NotifierModule {
  onStartupInit(module: ModuleContext) {
    module.logger.info("notifier initialized");
  }
}
```

`@Module()` marks the class. Its hooks run at the stages of the
[application lifecycle](/fundamentals/lifecycle/): `onStartupInit` declares
what the module adds, `onStartupStart` runs what must keep running,
`onApplicationExecute` runs the application's own work, and the shutdown
hooks stop and release it. Implement `ModuleLifecycle<Options>` to type the
`(module, app)` arguments.

- `module` is the module's own context: `module.uses` lists its `@UseModule`
  imports and root options, `module.useLayer(...)` declares providers during
  init, `module.get(token)` reads a provider, and `module.logger` logs with
  the module's identity.
- `app` is the application's context: `app.metadata` is the read-only
  snapshot of decorator declarations, `app.config` the host settings, and
  `app.root` the root module.
- A hook computes a plan in init and runs it in start; keep the plan in a
  private field between the two hooks.
- `@Module({ unique: true })` rejects a second non-shared use of a module
  that is single by design. `@Module({ deps: [OtherModule] })` orders
  dependencies ahead of the module.

## Layers

A layer registers one provider under one token. `@UseLayer` accepts a class,
a value, or a generator factory:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";

class SmtpSettings {
  readonly host = "smtp.example.com";
}

class Mailer {
  constructor(private readonly settings: SmtpSettings) {}
}

@Module()
@UseLayer(SmtpSettings)
@UseLayer({
  token: Mailer,
  *use() {
    const settings = yield* serviceKey(SmtpSettings);
    return new Mailer(settings);
  },
})
class NotifierModule {}
```

- A class registered directly is constructed without arguments. When a class
  needs constructor arguments, register a factory that constructs it, as
  above.
- A factory reads owner-visible providers with `yield* serviceKey(Token)`.
  Efkit binds class-method service reads when it constructs the class; the
  [compiler guide](/tooling/compiler/) lists the supported positions.
- `lifetime` is `singleton` (the default), `request` (one value per
  operation, released when it ends), or `transient` (one value per read).
- `dispose` releases a scoped provider's value when its scope ends.
- Use `@UseModule(OtherModule)` to import another module's providers.
  [Dependency injection and layers](/guides/dependency-injection/) shows the
  registration forms, visibility, and scopes.

## Events

A capability's inbound side is a set of handlers plus their middleware.
Declare the event on the handler class, and register the handlers with
`UseEvents` — a shorthand for the shared `EventModule`:

```ts
import { Module } from "@efkit/core";
import { Middleware, On, OnStage, UseEvents, type EventLifecycle } from "@efkit/events";

const NotificationLifecycle = Object.freeze({
  before: Object.freeze(["validate"] as const),
  after: Object.freeze(["result"] as const),
}) satisfies EventLifecycle;

@On("notify:user")
class NotifyUser {
  handle(context: { readonly user: string }) {}
}

@Middleware()
class RateLimit {
  @OnStage(NotificationLifecycle, "validate")
  limit() {}
}

@Module()
@UseEvents({
  handlers: [NotifyUser],
  lifecycle: NotificationLifecycle,
  middleware: [RateLimit],
  errorHandlers: [],
})
class NotifierModule {}
```

- `@On(name)` selects the event; the name is exact or a pattern. Handlers
  run between the lifecycle's `before` and `after` stages.
- `@Middleware()` records the class; `@OnStage(lifecycle, stage)` hooks one
  stage of that lifecycle. Middleware attaches per handler
  (`@UseMiddleware` on the class), per module (the `middleware` option), or
  application-wide (`events.middleware`).
- `errorHandlers` lists the classes that receive the registration's
  failures. There is no default error handler.
- Dispatch the event with `bus.dispatchEffect("notify:user", ...)` or
  `yield* bus.dispatch(...)` to run it. A top-level dispatch is one DI
  operation, so request providers resolve once inside it.

A capability that only forwards registrations can use
`UseModule(EventModule.configure({ handlers, lifecycle, ... }), { shared: true })`
instead of defining its own module. See
[lifecycles](/fundamentals/lifecycle/) and the
[`@efkit/events` reference](/api/events/) for the stage order.

## Decorators and metadata

A decorator records a declaration on a class or method at import time. Keep
the keys in the extension's `metadata/` folder and write them with the
helpers from `@efkit/core/extension`:

```ts
import { createToken, Module } from "@efkit/core";
import { applyDecorators, SetMetadata } from "@efkit/core/extension";
import { On } from "@efkit/events";

export const notifierDeclarations = createToken<{
  readonly channel: string;
}>("notifier/declarations");

export function Channel(channel: string) {
  return applyDecorators(
    On(`notify:${channel}`),
    SetMetadata(notifierDeclarations, Object.freeze({ channel })),
  );
}
```

- `SetMetadata(key, value)` writes one declaration; a second write of the
  same key on the same target fails.
- `metadata.add(key, target, value)` appends to a repeatable array
  declaration, in call order.
- `applyDecorators(...decorators)` composes decorators left to right.
- `GetMetadata(key, receive)` reads a stored declaration at decoration time.

A module's hook reads declarations through the application snapshot with
`app.metadata.get(key, target)`. The snapshot never changes after
application creation.

### A module shorthand

`createDecorator` from `@efkit/core/extension` turns a decorator and its
options into a whole module declaration. The options are `LazyOptions`: a
value, or a generator that reads what it needs and resolves where it is
used:

```ts
import type { ModuleContext } from "@efkit/core";
import { Module } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";

interface NotifierOptions {
  readonly channel: string;
}

export const UseNotifier = createDecorator<NotifierOptions>({
  name: "UseNotifier",
  input: "options-first",
  defaults: { channel: "default" },
  decorate: (options) => [
    /* the module decorators that register the notifier's providers and handlers */
  ],
});

@Module()
@UseNotifier({ channel: "orders" })
class NotifierModule {}
```

`decorate` receives the options as a `Lazy`: `known.value` holds a plain
value, and `yield* options` inside a provider factory gives the resolved
value. Values resolve at bootstrap in the importing module's scope, so a
generator sees the declaring module's providers.

## Adapters

A module that drives an external client or server takes its adapter as a
token option. Its options extend `Adapter<A>`, and the module that uses it
provides the adapter and passes the token:

```ts
import type { Adapter } from "@efkit/core/extension";

interface SomeModuleOptions extends Adapter<ClientDriver> {
  readonly label: string;
}
```

Resolve the token in init with `resolveAdapter(module, use)` from
`@efkit/core/extension`. It builds the adapter in the using module's scope,
hands it to this module, and throws a `TypeError` when the use selects no
adapter. Read the returned token with `module.get` in start.

A transport's shorthand returns an `AdapterDefinition`: a `token` plus the
`provider` that builds the adapter. Pass the definition to one decorator —
it registers the provider and selects the token as its `adapter` option. A
second decorator can take `definition.token`, so the provider registers
once and both sides share the adapter.

### Adapter interfaces

These are the contracts each adapter implements; the API reference carries
the full signatures.

| Package               | Interface           | One method to implement                                                            |
| --------------------- | ------------------- | ---------------------------------------------------------------------------------- |
| `@efkit/core`         | `ConfigAdapter`     | `load()` returns the configuration values as an Effect.                            |
| `@efkit/client`       | `ClientAdapter<T>`  | `client` exposes the outbound facade; `intercept` routes its calls through `call`. |
| `@efkit/messaging`    | `MessagingAdapter`  | `consume(dispatch)` starts the inbound side and runs until its scope closes.       |
| `@efkit/rpc`          | `RpcAdapter`        | `serve(context)` returns the effect that runs the listener.                        |
| `@efkit/tasks`        | `TaskAdapter<S>`    | `trigger(name, input)` submits a task and resolves when the adapter accepted it.   |
| `@efkit/cache`        | `CacheAdapter`      | `persistence` exposes Effect's `Persistence` service.                              |
| `@efkit/file-storage` | `UploadStorage<R>`  | `save(stream)` consumes a byte stream in a scope and returns the storage key.      |
| `@efkit/apidocs`      | `ApiAdapter`        | `generate(docs, baseSpecs?)` returns the parsed JSON document.                     |
| `@efkit/renderer`     | `Renderer<I, Args>` | `render(input, ...args)` returns the rendered string.                              |

For example, a custom storage adapter is a class with one method:

```ts
import { UploadStorage } from "@efkit/file-storage";
import { Effect, Stream } from "effect";

class S3Storage extends UploadStorage {
  save(stream: Stream.Stream<Uint8Array>) {
    return Effect.gen(function* () {
      // ... stream the bytes into the bucket and return its key ...
      return "objects/example";
    });
  }
}
```

## Read the implementation

The capability modules follow this shape end to end. `HttpModule`
([`@efkit/http`](/api/http/)) computes its plan in init and serves it in
start; the [`@efkit/messaging`](/api/messaging/) module resolves one
adapter per use. For a smaller example, read
[`@efkit/retry`](/api/retry/) and its `UseRetry` shorthand.
