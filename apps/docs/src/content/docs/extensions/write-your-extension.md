---
title: Write your extension
description: Compose a module from layers, events, and adapters over Effect.
---

An extension is a module that composes Efkit's three building blocks over
Effect. It declares providers with **layers**, receives work with **events**,
and integrates transports through an **adapter**. Most extensions use all
three; a small one may use only one. See
[Architecture](/fundamentals/effect/) for how the building blocks fit together.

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

- `module` is the module's own context: `module.uses` lists registrations of
  this module and any root options, `module.useLayer(...)` declares providers during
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
import {
  Middleware,
  On,
  OnStage,
  UseEvents,
  type EventContext,
  type EventLifecycle,
} from "@efkit/events";
import { Effect, Schema } from "effect";

const Notification = Schema.Struct({ user: Schema.NonEmptyString });
const NotificationLifecycle = Object.freeze({
  before: Object.freeze(["validate"] as const),
  after: Object.freeze(["result"] as const),
}) satisfies EventLifecycle;

@On("notify:user")
class NotifyUser {
  handle({ input }: EventContext<typeof Notification.Type>) {
    return `Hello ${input.user}`;
  }
}

@Middleware()
class ValidateNotification {
  @OnStage(NotificationLifecycle, "validate")
  validate({ input }: EventContext<unknown>) {
    return Schema.decodeUnknownEffect(Notification)(input).pipe(Effect.asVoid);
  }
}

@Module()
@UseEvents({
  handlers: [NotifyUser],
  lifecycle: NotificationLifecycle,
  middleware: [ValidateNotification],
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
- A top-level dispatch is one DI operation, so request providers resolve
  once across validation, handler, and result middleware.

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
import { createToken } from "@efkit/core";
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
import { createToken, Module, UseLayer } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";

interface NotifierOptions {
  readonly channel: string;
}

const NotifierSettings = createToken<NotifierOptions>("notifier-settings");

export const UseNotifier = createDecorator<NotifierOptions>({
  name: "UseNotifier",
  input: "options-first",
  defaults: { channel: "default" },
  decorate: (options) => [
    UseLayer({
      token: NotifierSettings,
      *use() {
        return yield* options;
      },
    }),
  ],
});

@Module()
@UseNotifier({ channel: "orders" })
class NotifierModule {}
```

`decorate` receives the options as a `Lazy`: `known.value` holds a plain
value, and `yield* options` resolves a generator where the options are used.
Here the generator runs when the settings provider is acquired, in the
declaring module's scope. A service can read the settings with
`yield* serviceKey(NotifierSettings)`.

## Adapters

A module that drives an external client or server takes its adapter as a
token option. Its options extend `Adapter<A>`, and the module that uses it
provides the adapter and passes the token:

```ts
import type { Adapter } from "@efkit/core/extension";

interface NotificationTransport {
  send(user: string): Promise<void>;
}

interface NotificationOptions extends Adapter<NotificationTransport> {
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

| Package            | Interface           | One method to implement                                                            |
| ------------------ | ------------------- | ---------------------------------------------------------------------------------- |
| `@efkit/core`      | `ConfigAdapter`     | `load()` returns the configuration values as an Effect.                            |
| `@efkit/client`    | `ClientAdapter<T>`  | `client` exposes the outbound facade; `intercept` routes its calls through `call`. |
| `@efkit/messaging` | `MessagingAdapter`  | `consume(dispatch)` starts the inbound side and runs until its scope closes.       |
| `@efkit/rpc`       | `RpcAdapter`        | `serve(context)` returns the effect that runs the listener.                        |
| `@efkit/tasks`     | `TaskAdapter<S>`    | `trigger(name, input)` submits a task and resolves when the adapter accepted it.   |
| `@efkit/cache`     | `CacheAdapter`      | `persistence` exposes Effect's `Persistence` service.                              |
| `@efkit/storage`   | `FileStorage<R>`    | `save(stream)` consumes a byte stream in a scope and returns the storage key.      |
| `@efkit/upload`    | `UploadStorage<R>`  | `saveNamed(stream, name)` stores a byte stream under the selected name.            |
| `@efkit/apidocs`   | `ApiAdapter`        | `generate(docs, baseSpecs?)` returns the parsed JSON document.                     |
| `@efkit/renderer`  | `Renderer<I, Args>` | `render(input, ...args)` returns the rendered string.                              |

For registration examples, see the custom adapters in
[Outbound clients](/extensions/client/#a-custom-adapter),
[Renderer](/extensions/renderer/#a-custom-adapter), and
[API documents](/extensions/api-documents/#a-custom-adapter).

## Read the implementation

The capability modules follow this shape end to end. `HttpModule`
([`@efkit/http`](/api/http/)) computes its plan in init and serves it in
start; the [`@efkit/messaging`](/api/messaging/) module resolves one
adapter per use. For a smaller example, read
[`@efkit/retry`](/api/retry/) and its `UseRetry` shorthand.
