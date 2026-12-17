---
title: Events and middleware
description: Register handlers and attach middleware to lifecycle stages.
---

An event handler processes an event registered with a capability module.
Registration is explicit. A route decorator alone does not make an HTTP
handler available. The [HTTP tutorial](/get-started/first-http/) registers a
route with `@UseHttp({ handlers: [GreetingHandler] })`.

An event reaches a handler in one of two ways. A transport (HTTP, messaging, the
CLI) dispatches it: the transport receives something and decides when to run the
handler that declared it. Your code dispatches it manually: it calls a handler
through the `Dispatcher` and decides when. Both run the handler in the same event
lifecycle, with the same middleware, schema validation and error handlers; see
[Manual dispatch](#manual-dispatch).

## Handler methods

`handle` can return a plain value, a Promise, an Effect, or a generator.
Efkit runs each form in the same event lifecycle. The value it completes
with becomes the handler's result.

### When the handler needs a provider

Prefer `*handle()` and read the provider with `yield* serviceKey(Token)`.
The service itself can be an ordinary TypeScript class:

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { On, UseEvents } from "@efkit/events";

class GreetingService {
  greet(name: string) {
    return `Hello, ${name}!`;
  }
}

@On("greet")
class Greet {
  *handle() {
    const greetings = yield* serviceKey(GreetingService);
    return greetings.greet("Ada");
  }
}

@Module()
@UseLayer(GreetingService)
@UseEvents({ handlers: [Greet] })
class GreetingModule {}
```

You can also `yield*` Effects in a generator. Use `async *handle()` when
you need both `yield*` and `await`. For example, import `readFile` from
`node:fs/promises`, put a name in `name.txt`, and replace the method:

```ts
async *handle() {
  const greetings = yield* serviceKey(GreetingService);
  const name = await readFile("name.txt", "utf8");
  return greetings.greet(name.trim());
}
```

### When the handler does not need a provider

Use `handle()` for synchronous work, `async handle()` for Promise-based
work, or return an Effect directly and let Efkit run it in the current
scope. These are three alternatives to `Greet`; register just one in the
module's `handlers` list:

```ts
import { On } from "@efkit/events";
import { Effect } from "effect";
import { readFile } from "node:fs/promises";

@On("greet")
class SyncGreet {
  handle() {
    return "Hello, Ada!";
  }
}

@On("greet")
class PromiseGreet {
  async handle() {
    const name = await readFile("name.txt", "utf8");
    return `Hello, ${name.trim()}!`;
  }
}

@On("greet")
class EffectGreet {
  handle() {
    return Effect.succeed("Hello, Ada!");
  }
}
```

## Manual dispatch

`Dispatcher` is how code dispatches an event manually: it calls a handler
registered with `UseDispatcher` in the same process, without a transport. A
handler marked `@Action` runs through its lifecycle, middleware, validation and
error handlers exactly like a transport-dispatched one. `@Action` takes a
message class made with `Schema.TaggedClass`: the event is named by the class's
tag, the `validate` stage decodes the input into an instance of the class as
`context.payload` before `handle()` runs, and a failure reaches the configured
error handlers. `ActionContext<typeof Message>` types the context: `input` is
the encoded form and `payload` the instance.

### By class

`Dispatcher` selects the handler by class and returns its typed result:

```ts
import type { ModuleContext } from "@efkit/core";
import type { ActionContext } from "@efkit/events";
import { Module } from "@efkit/core";
import { Action, Dispatcher, UseDispatcher } from "@efkit/events";
import { Schema } from "effect";

class FindOrder extends Schema.TaggedClass<FindOrder>()("orders.find", {
  id: Schema.String,
}) {}

@Action(FindOrder)
class FindOrderHandler {
  handle({ payload }: ActionContext<typeof FindOrder>) {
    return { id: payload.id };
  }
}

@Module()
@UseDispatcher({ handlers: [FindOrderHandler] })
class OrdersModule {
  *onApplicationExecute(module: ModuleContext) {
    const dispatcher = module.get(Dispatcher);
    const order = yield* dispatcher.dispatchEffect(FindOrderHandler, {
      _tag: "orders.find",
      id: "42",
    });
    module.logger.info("Found order", order.id);
  }
}
```

`dispatchEffect` is lazy and runs in the caller's Effect context. For a Promise,
use `await dispatcher.dispatch(FindOrderHandler, { _tag: "orders.find", id: "42" })`.
Handle its rejection even when starting work without waiting; configured error
handlers also receive failures.

### By name

A handler marked `@Action` can also be given by its message's tag, as in
`dispatcher.dispatchEffect("orders.find", { _tag: "orders.find", id: "42" })`.
The name form validates and runs the handler as the class form does and returns
`unknown`. A name no registered handler declares fails with
`No dispatcher handler registered for orders.find`, and two registered handlers
that declare one name fail at startup.

### Handlers without a message class

`UseDispatcher` also takes `{ handler, schema }` registrations, which pair a
handler class with any Effect schema; its context is
`DispatcherContext<typeof schema>`. A class that is neither marked `@Action`
nor registered with a schema fails when `UseDispatcher` decorates the module.

### Lifecycle

The default `DispatcherLifecycle` has a `validate` before stage. Supply
`lifecycle` to `UseDispatcher` to choose another lifecycle with a `validate`
before stage. Use `middleware` for its stage hooks.

### Where it is used

- `@UseUi`'s `actions` register `@Action` handlers with `UseDispatcher`, and a
  component's `useDispatcher` dispatches them manually on the server: an action
  is an event named by its message class's tag. See [server actions](/ui/server-and-browser/#server-actions).

## Lifecycle and middleware

Each capability supplies an event lifecycle. HTTP runs `request`, `guard`,
`validate`, the handler, `result`, and `response` in that order. Validation
from `@Payload` runs before the handler.

Middleware is a class marked with `@Middleware()`. Its methods use
`@OnStage(Lifecycle, stage)` to participate in a specific lifecycle. Register
app-wide middleware in `events.middleware` in the application settings. A
capability's `middleware` option applies to its module's registrations;
`@UseMiddleware` attaches middleware to a single handler.

Within a stage, higher `priority` values run first. `prepend: true` places a
hook before other registrations at the same priority. Priority does not change
the order of stages. Use the same lifecycle object in registration and in
`@OnStage`; matching uses object identity.

See the [HTTP lifecycle implementation](https://github.com/efkit-ts/efkit/blob/main/packages/http/http/src/events/request-lifecycle.ts)
and [middleware ordering tests](https://github.com/efkit-ts/efkit/tree/main/packages/core/events/test).
The [`OnStage` reference](/api/events/functions/onstage/) lists its options.
Run the [middleware example](/guides/middleware-errors/) to observe stage
order and error reporting.

## Replacing middleware

Give an attachment a stable ID to replace its slot with another middleware:
`@UseMiddleware(CustomAudit, undefined, { id: "myapp.audit", replace: true })`.
The third argument holds attachment options; the second holds middleware
parameters. For module registrations, use
`{ middleware: CustomAudit, id: "myapp.audit", replace: true }`.

A module or handler can replace an app-wide slot or one in its own scope,
but not a more specific slot. The replacement keeps the original slot's
scope and position; its own `@OnStage` priorities apply. Its parameters are
not inherited. Duplicate IDs, missing targets and invalid replacements fail
during initialization.

Built-in attachments expose IDs including `HttpMiddlewareId.payload`,
`HttpMiddlewareId.response`, `CliMiddlewareId.payload` and
`GrpcMiddlewareId.payload`. Replacing a response hook does not disable HTTP
boundary or transport response validation.

## Execution budgets

Dispatch runs without a budget unless one is configured. A dispatch's
`timeout`, a handler's `@On(event, { timeout })`, or the application setting
`events.timeout` accepts an Effect duration input, such as `"1 second"`.
Handler timeouts cover middleware and handler work and are validated when the
handler is declared.

When a budget expires, Efkit interrupts the work, waits for scoped cleanup and
fails with `EventTimeoutError`. Nested dispatches use the earliest deadline:
a child can shorten a budget, never extend it.
