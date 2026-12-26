# Module authoring

> For agents and contributors who add or change a module, capability, decorator or adapter. Kind: guide.

This guide follows the order you apply it: the hook, init and start, a capability's handlers and
middleware, middleware classes, decorators and metadata, module shorthands, RPC servers and
adapters. [architecture.md](./architecture.md) explains the design and
[lifecycles.md](./lifecycles.md) lists each transport's stages. The constraints are in
[AGENTS.md](../AGENTS.md#module-authoring). Terms follow [GLOSSARY.md](../GLOSSARY.md).

## The hook

A module class carries `@Module()`. Its hooks are methods that Efkit calls with `(module, app)`.
Implement `ModuleLifecycle<Options>` to type both arguments. Write `onStartupInit` as a prototype
method; Efkit discovers it on the prototype chain.

| Hook                                | Stage                                          | Use it to                                                                    |
| ----------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `onStartupInit(module, app)`        | `moduleInit`                                   | Declare what the module adds and compute the plan.                           |
| `onStartupStart(module, app)`       | `moduleStart`                                  | Run what must keep running.                                                  |
| `onStartupReady(module, app)`       | `moduleReady`                                  | Act after every module has started.                                          |
| `onApplicationExecute(module, app)` | `execute` stage of the `application` lifecycle | Run the application's own work. Each module's hook runs as one DI operation. |
| `onShutdownStop(module, app)`       | `moduleStop`                                   | Stop taking new work.                                                        |
| `onShutdownDrain(module, app)`      | `moduleDrain`                                  | Let accepted work finish.                                                    |
| `onShutdownDispose()`               | `moduleDispose`                                | Release the module's own resources. It takes no arguments.                   |

`module` is the module's `ModuleContext<Options>`. `app` is the application's
`ApplicationHookContext`.

| Member                         | What it gives                                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `module.module`                | The class of the module running the hook.                                                                                                                        |
| `module.uses`                  | One entry per `@UseModule(...)` of this module, plus the root options from bootstrap. An entry carries `owner`, `options` and `source` (`"import"` or `"root"`). |
| `module.get(token)`            | The provider resolved as this module.                                                                                                                            |
| `module.useLayer(...)`         | A provider declaration. It is valid only during init.                                                                                                            |
| `module.hasModuleSetting(key)` | Whether the application supplied settings at this module's own key.                                                                                              |
| `module.getModuleSetting(key)` | Settings at this module's own key. Throws if they were not supplied.                                                                                             |
| `module.logger`                | Logging annotated with the module.                                                                                                                               |
| `app.metadata`                 | The application's read-only snapshot of decorator declarations.                                                                                                  |
| `app.config`                   | The host settings.                                                                                                                                               |
| `app.root`                     | The application's root module.                                                                                                                                   |

A provider declared in init can be read with `module.get` from start onward. Init queues
declarations, and core commits them after every init hook has run.

## Init computes a plan, start runs it

In init, declare what the module adds and compute the plan. `module.useLayer` accepts a provider,
a service class, a native Layer, or a token with a value. Pass a `use` from `module.uses` as the
second argument to build the provider in that registration owner's scope and hand it to this
module.

In start, read the declared providers with `module.get` and run what must keep running. Keep the
plan in a private field of the module instance between the two hooks. `HttpModule` in
`packages/http/http/src/http.module.ts` has the shape, abridged here:

```ts
@Module({ deps: [EventModule] })
export class HttpModule implements ModuleLifecycle<HttpModuleOptions> {
  #plan: HttpPlan | undefined;

  onStartupInit(module: ModuleContext<HttpModuleOptions>, app: ApplicationHookContext) {
    const routes = registeredRoutes(module.uses, app.metadata);
    const payloads = collectPayloads(module.uses, app.metadata, routes);
    const parsers = parserPlans(module.uses, routes, (handler) => payloads.get(handler));
    const plan = planHttp(module.uses, app, routes, payloads, parsers.bindings);
    for (const { owner, provider } of parsers.providers) {
      module.useLayer(
        provider,
        module.uses.find((use) => use.owner === owner)!,
      );
    }
    this.#plan = plan;
  }

  onStartupStart(module: ModuleContext<HttpModuleOptions>) {
    return serveHttp(this.#plan!, module);
  }
}
```

`@Module({ deps: [EventModule] })` orders `EventModule` ahead of this module in module order.

A module that is single by design declares `@Module({ unique: true })`: a second non-shared use
under the same importer fails composition, so the hook needs no registration-count check. A module
that admits several uses merges them in its hook and declares each service token once across all
uses, as `EventModule` does for its plan and `MessagingModule` does with one token per use.

### Running work in start

Give long-running work to `BackgroundWork`. `background.start(acquire)` forks `acquire` under the
application's scope. `acquire` obtains its resources and returns the Effect that runs until the
application stops. The hook returns once the work is acquired. The application supervises the work
and closes it at shutdown, after completion, failure or interruption. `RpcModule` in
`packages/rpc/rpc/src/rpc.module.ts` starts one listener per adapter this way:

```ts
return Effect.gen(function* () {
  const background = yield* BackgroundWork;
  const readiness = yield* ApplicationReadiness;
  for (const { adapter, registrations } of groups) {
    yield* background.start(
      adapter.serve({ bus, metadata: app.metadata, registrations, ready: readiness.ready }),
    );
  }
});
```

`ApplicationReadiness` exposes `ready`, an Effect that settles once every module is ready. Hand it
to work that waits for readiness.

### Running work after readiness

Define `onApplicationExecute(module, app)` for the work the application exists to do. The
application calls it once per module, in module order, after every module is ready, under the
`execute` stage of the `application` lifecycle. Each module's hook runs as one DI operation:
request providers resolve once and release when the hook ends. Return the work from the hook so
the application can supervise it. For example, run a job through its module's provider:

```ts
import type { ModuleContext, ModuleLifecycle } from "@efkit/core";
import { Module, UseLayer } from "@efkit/core";

@Module()
@UseLayer(ReportJob)
class ReportModule implements ModuleLifecycle {
  onApplicationExecute(module: ModuleContext) {
    return module.get(ReportJob).run();
  }
}
```

### Isolating each feature in a helper

Give one feature one small helper, and keep the hook to the order of steps. `HttpModule` computes
its plan with `planHttp` in `packages/http/http/src/features/plan-http.ts` and serves it with
`serveHttp` in `packages/http/http/src/features/serve-http.ts`. [AGENTS.md](../AGENTS.md#module-authoring)
says where a private helper lives.

Done when the hook reads as the order of steps, each feature lives in one small helper, and the
init-to-start plan stays in a private field.

## A capability declares handlers and middleware

A capability takes the same options shape on every side. `handlers` lists the classes that receive
inbound work. `middleware` lists the middleware for those handlers and serves any side: `UseHttp`
and `UseMessaging` take both, and `UseClient` takes `middleware` only, with entries that hook
`ClientLifecycle` stages. `errorHandlers` lists the handlers for a registration's failures.

### Declare a lifecycle

Each capability declares its lifecycle: a frozen object with a `before` and an `after` array of
stage names, typed with `EventLifecycle`. The handler runs between the two.

```ts
export const MessageLifecycle = Object.freeze({
  before: Object.freeze(["validate"] as const),
  after: Object.freeze(["result"] as const),
}) satisfies EventLifecycle;
```

### Declare the handler's event

A handler class implements `handle(context)` and declares its event with `On` from
`@efkit/event-bus` (re-exported by `@efkit/events`). The name is exact or a pattern: HTTP's
`Get(path)` is `On("GET:<path>")`; gRPC's `Unary(method)` is
`On("<package>:<service>.<rpc>")`, so this handler serves `greeter.v1:Greeter.SayHello`:

```ts
@Unary({ service: "greeter.v1.Greeter", rpc: "SayHello" })
export class SayHelloHandler {
  handle(context: GrpcEventContext) {}
}
```

Compose the event with more metadata using `applyDecorators`. `Stream` in
`packages/rpc/rpc-grpc/src/decorators/stream.ts` declares the event and streaming together:

```ts
return applyDecorators(declareGrpcMethod(method), SetMetadata(grpcDeclarations.stream, true));
```

Write a declaration the event name already carries once: `Procedure` in
`packages/rpc/rpc-trpc/src/decorators/procedure.ts` declares `trpc:<type>.<name>`, and tRPC
methods read the procedure and its type back from that name; `JsonRpcMethod` in
`packages/rpc/rpc-jsonrpc/src/decorators/json-rpc-method.ts` declares `jsonrpc:<name>` the same
way.

### Register the handlers through EventModule

Return `UseModule(EventModule.configure({ handlers, lifecycle }), { shared: true })` from the
capability's decorator. `EventModuleOptions` also takes `middleware` and `errorHandlers`;
`{ shared: true }` keeps `EventModule` visible to every module below the importer. `UseCli` in
`packages/cli/cli/src/decorators/use-cli.ts` registers its invocation handler this way:

```ts
const invocationEvents = { handlers: [Invocation], lifecycle: CliInvocationLifecycle };
// in decorate:
UseModule(EventModule.configure(invocationEvents), { shared: true }),
```

`EventModule` collects every registered handler, middleware and error handler with its registering
module. In init it builds each class in that module's scope with `module.useLayer(service, use)`, so
a handler reads the providers of the module that registered it.

Done when the capability takes `handlers` and `middleware`, declares its lifecycle, and registers
handlers through `EventModule`.

## Middleware

Mark the class with `@Middleware()` and mark each method that hooks a stage with
`@OnStage(lifecycle, stage, options?)`. Both come from `@efkit/event-bus` (re-exported by
`@efkit/events`).

```ts
@Middleware()
class Authorization {
  @OnStage(HttpRequestLifecycle, "request", { priority: 100 })
  authorize(context: RequestContext) {}

  @OnStage(HttpRequestLifecycle, "response")
  respond(context: RequestContext) {}
}
```

- `@Middleware()` records the class as middleware.
- `@OnStage` takes the lifecycle constant and one stage from its `before` or `after` array; another
  name throws `Unknown middleware stage`. The method is a public instance method, and a class
  registers a method once per lifecycle and stage.
- The lifecycle is part of the match: a `validate` method on `MessageLifecycle` runs for message
  events and not for a `validate` stage of another lifecycle.

Attach middleware at one of three scopes:

| Scope       | Declared with                                                       | Applies to                           |
| ----------- | ------------------------------------------------------------------- | ------------------------------------ |
| Handler     | `@UseMiddleware(Authorization, parameters?, options?)` on the class | That handler.                        |
| Module      | The `middleware` option of the capability's options                 | The handlers that module registered. |
| Application | The `events.middleware` setting                                     | Every handler.                       |

[lifecycles.md](./lifecycles.md) has the priority and `prepend` options and the order of each
scope.

Done when the class carries `@Middleware()`, each hook names one lifecycle and stage, and the
attachment scope matches its reach.

## Decorators and metadata

A decorator records a declaration on a class or method definition at import time; importing a class
registers nothing globally. Create capability metadata keys with `createToken<T>(description)`, keep
them in the capability's `metadata/` folder, and write each fact once: read a payload or response
from core's `documentation.payload` and `documentation.responses`, and a name the event already
carries from the event. `@efkit/rpc` declares one key for a declaration it appends to:

```ts
export const rpcDeclarations = createToken<readonly RpcDeclaration[]>("rpc/declarations");
```

Write and compose declarations with the helpers from `@efkit/core/extension`:

| Helper                             | Use                                                                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SetMetadata(key, value)`          | A decorator that writes one declaration on its target. A second write of the same key on the same target throws `Metadata already defined`.                     |
| `metadata.add(key, target, value)` | Append a value to a repeatable array declaration, in call order. A fourth argument of `true` prepends it.                                                       |
| `GetMetadata(key, receive)`        | A decorator that calls `receive` with the stored value, or `undefined` when none is stored.                                                                     |
| `applyDecorators(...decorators)`   | Compose decorators left to right. A decorator that replaces its class or method hands the replacement to the next one. A thrown error passes through unchanged. |

`UseRpc` in `packages/rpc/rpc/src/decorators/use-rpc.ts` adds one declaration per call:

```ts
(target) => {
  metadata.add(rpcDeclarations, target, { adapter, handlers, definition });
},
```

`OnStage` prepends each method it registers:

```ts
metadata.add(eventMetadata.methods, target, { lifecycle, name: stage, ...order }, true);
```

Method metadata is stored on the method function, so a standard decorator and a manual call such
as `SetMetadata(Role, "guard")(Service.prototype, "handle")` read the same definition. An inherited
method is resolved through the prototype chain. Fields, accessors and missing method names are
rejected. Put `GetMetadata` after a replacement decorator when the replacement itself should
receive that metadata.

A hook reads declarations through the application's snapshot with `app.metadata.get(key, target)`.
The snapshot is a `MetadataReader` and does not change after application creation.

Done when each fact is written once with the right helper and read through the application
snapshot.

## Module shorthands and LazyOptions

Build a module shorthand with `createDecorator` from `@efkit/core/extension`. It takes two parts:

- The static part is read at decoration time: `handlers`, `middleware`, `errorHandlers`, routes, an
  adapter definition or a name; `decorate` builds the module decorators on the spot.
- The options are `LazyOptions<T>`: the value, or a generator that reads what it needs with
  `yield* serviceKey(Token)` and returns the value. Supply DI-dependent transport configuration
  through the generator.

```ts
export type LazyOptions<T> = T | LazyGenerator<T> | Lazy<T>;
```

`UseEvents` shows a whole definition:

```ts
export const UseEvents = createDecorator<EventModuleOptions>({
  name: "UseEvents",
  input: "options-first",
  defaults: {},
  decorate: (options) => [UseModule(EventModule.configure(options))],
});
```

A `DecoratorDefinition` has these fields:

| Field      | Meaning                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------- |
| `name`     | The name in error messages, for example `UseRetry`.                                                             |
| `input`    | `"statics-first"` makes the decorator `(statics, options?)`. `"options-first"` makes it `(options?, statics?)`. |
| `defaults` | The options used when the call omits them. Without `defaults`, omitted options throw `<name> requires options`. |
| `check`    | Normalizes or rejects the options. A value is checked at decoration. A generator is checked when it resolves.   |
| `decorate` | Returns the decorators to apply. It receives the options as a `Lazy` and the static part.                       |

`decorate` receives the options as a `Lazy`: `known.value` holds a plain value, and `yield* options`
inside a provider factory gives the resolved value. `UseRetry` in
`packages/resilience/retry/src/decorators/use-retry.ts` yields its options where the policy is acquired:

```ts
export const UseRetry = createDecorator<RetryOptions, UseRetryOptions>({
  name: "UseRetry",
  input: "statics-first",
  check: validateOptions,
  decorate: (options, { name }) => [
    UseLayer({
      token: policyToken(name),
      *use() {
        return yield* options;
      },
    }),
  ],
});

@UseRetry({ name: "payments" }, { attempts: 3 })
@UseRetry({ name: "search" }, function* () {
  return { attempts: (yield* serviceKey(RetrySettings)).attempts };
})
```

A generator resolves where its value is needed, in the declaring module's scope:

- Options passed to `X.configure(options)` resolve at bootstrap, in the importing module's context.
  `UseHealth` reads its probes this way, so a generator sees the declaring module's providers.
- Options yielded inside a provider's `use` factory resolve when that provider acquires.

`lazy(input)` wraps any input in the `Lazy` handle. The generator it holds runs where the handle
is yielded.

Done when decoration-time parts are static, DI-dependent options stay lazy, and `decorate` returns
the module decorators.

## RPC servers

`UseGrpc`, `UseTrpc` and `UseJsonRpc` are `UseRpc` server shorthands. All are `statics-first`:
handlers first, server options second, with options as `LazyOptions`. The static part is
`RpcShorthandOptions`: `handlers` with optional `middleware` and `errorHandlers`.

```ts
@UseGrpc(
  { handlers: [SayHelloHandler] },
  { address: "127.0.0.1:50051", credentials: ServerCredentials.createInsecure() },
)
@UseTrpc({ handlers: [TrpcHelloHandler] })
@UseJsonRpc({ handlers: [JsonRpcHelloHandler] }, { path: "/jsonrpc" })
```

| Call                                  | Result                                                                                                                                                              | Options                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `UseGrpc(statics, options)`           | `UseRpc({ adapter: grpcServer(options), handlers, ... })`                                                                                                           | `GrpcServerOptions`: `address`, `credentials` and an optional `connection`, a server or a token for one. |
| `UseTrpc(statics, options)`           | `UseRpc({ adapter: trpcServer(options), handlers, ... })`                                                                                                           | `TrpcServerOptions`: an optional `basePath`. Omitted options default to `{}`.                            |
| `UseJsonRpc(statics, options)`        | `UseRpc({ adapter: jsonRpcServer(options), handlers, ... })`                                                                                                        | `JsonRpcServerOptions`: an optional `path`. Omitted options default to `{}`.                             |
| `grpcServer(options, token?)`         | An `RpcAdapterDefinition` with `protocol: "grpc"` and a provider that reads the options when it acquires.                                                           | The same options as `UseGrpc`.                                                                           |
| `trpcServer(options = {}, token?)`    | An `RpcAdapterDefinition` with `protocol: "trpc"`, `settings`, a provider and a `mount` that registers its HTTP handlers on the declaring module.                   | The same options as `UseTrpc`.                                                                           |
| `jsonRpcServer(options = {}, token?)` | An `RpcAdapterDefinition` with `protocol: "jsonrpc"`, `settings`, a `generator`, a provider and a `mount` that registers its HTTP handlers on the declaring module. | The same options as `UseJsonRpc`.                                                                        |

`token` names the adapter for injection. Each server generates one when it is omitted.

### Reading basePath at declaration

`trpcServer` reads `basePath` when called because the route and generated document are described at
declaration. Pass it as a value, or return it from a generator that reads nothing: the definition
mounts the exact route `<basePath>/:procedure` and records `settings.basePath` for the schema CLI's
OpenAPI document.

When the generator reads a provider, `basePath` is known only at bootstrap. The definition mounts
wildcard `*`; the adapter checks each request path against the resolved base path, answers 404
outside it, and leaves the prefix out of the OpenAPI document.

`jsonRpcServer` reads `path` the same way: a declaration-time path mounts the exact route and
records `settings.path` for the OpenRPC document; a bootstrap path mounts the wildcard route and is
left out of that document.

Done when each server shorthand resolves to `UseRpc` with its adapter definition and options.

## Adapters

A module driving an external client, such as a broker or server, takes its adapter as a token
option. Its options extend `Adapter<A>`, which holds one field, `adapter`: the token of an adapter
`A`. The module using it provides the adapter and passes the token.

```ts
import type { Adapter } from "@efkit/core/extension";

interface SomeModuleOptions extends Adapter<ClientDriver> {
  readonly label: string;
}
```

Resolve the token in init with `resolveAdapter(module, use)`. It builds the adapter in the using
module's scope, hands it to this module under a returned token, and throws a `TypeError` when the
use selects no adapter. Read that token with `module.get` in start. `MessagingModule` in
`packages/messaging/messaging/src/messaging.module.ts` keeps tokens in a private field:

```ts
onStartupInit(module: ModuleContext<MessagingModuleOptions>) {
  this.#bindings = module.uses
    .filter((use) => use.source === "import")
    .map((use) => ({ use, adapter: resolveAdapter(module, use) }));
}

onStartupStart(module: ModuleContext<MessagingModuleOptions>, app: ApplicationHookContext) {
  const bindings = this.#bindings.map(({ use, adapter }) => ({
    use,
    adapter: module.get(adapter),
  }));
}
```

### Transport definitions

A transport's shorthand returns an `AdapterDefinition`: a `token` plus the `provider` that builds
the adapter. `kafka()`, `ws()`, `socketio()`, `grpcServer()` and `trpcServer()` each return one.
Pass the definition to one decorator: it registers the provider on the declaring module and selects
the token as its `adapter` option. Pass `definition.token` to the other decorator so the provider
registers once. `examples/example-kafka/src/modules/orders/orders.module.ts` consumes and publishes
through one Kafka adapter:

```ts
const adapter = kafka({ connection, groupId, topics });

@Module()
@UseMessaging({ adapter, handlers: [OrderCreatedHandler] })
@UseClient({ token: messages, adapter: adapter.token })
class OrdersModule {}
```

`RpcAdapterDefinition` and `MessagingAdapterDefinition` extend `AdapterDefinition`. The first adds
`protocol`, `settings` and `mount`. The second adds `channels`, `codec` and `mount`.

### One adapter, two sides

An adapter offers each capability it supports as an interface on one class. `MessagingAdapter` is
the inbound side, with `consume`, and comes from `@efkit/messaging`. `ClientAdapter` is the
outbound side, with `client` and an optional `intercept`, and comes from `@efkit/client`.
`KafkaAdapter` in `packages/messaging/messaging-kafka/src/services/kafka-adapter.ts` implements both over
one connection:

```ts
export class KafkaAdapter implements MessagingAdapter, ClientAdapter<MessagingClient> {
```

Take the outbound abstractions from `@efkit/client`. `MessagingClient` is what an application holds
to publish. `MessagingCodec` encodes and decodes records, `JsonMessageCodec` is the JSON codec, and
`messagingClient(publish, codec)` builds the standard facade over a transport's raw `publish`.

Done when the module takes an adapter token, resolves it in init, reads it in start, and one
adapter implements both sides it supports.
