# Efkit

[![npm](https://img.shields.io/npm/v/@efkit/core/alpha)](https://www.npmjs.com/package/@efkit/core)
[![Documentation](https://img.shields.io/badge/documentation-efkit--ts.github.io%2Fefkit-3451b2?logo=astro&logoColor=white)](https://efkit-ts.github.io/efkit/)
[![CI](https://github.com/efkit-ts/efkit/actions/workflows/ci.yml/badge.svg)](https://github.com/efkit-ts/efkit/actions/workflows/ci.yml)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

A toolkit for constructing Effect applications, not a separate application
runtime or HTTP platform.

Modules and ordinary classes are composed through decorators and DI, and the
application is a runnable Effect. CLI applications, workers and platform
adapters share Effect's dependency, resource and execution model. Core never
owns process exit or starts a default server.

## Documentation

The [documentation site](https://efkit-ts.github.io/efkit/) holds the getting
started tutorials, guides,
[capabilities](https://efkit-ts.github.io/efkit/capabilities/), examples and
the generated [API reference](https://efkit-ts.github.io/efkit/reference/packages/).

## Packages and boundaries

| Package                                                                               | Responsibility                                                                          |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [`@efkit/utils`](./packages/core/utils/README.md)                                     | Framework-free typed tokens, decorator composition/reflection and shared types          |
| [`@efkit/core`](https://efkit-ts.github.io/efkit/api/core/)                           | Module composition, fixed DI infrastructure, resource/lifecycle mechanisms and metadata |
| [`@efkit/app`](./packages/core/app/README.md)                                         | Scoped Effect application creation, startup and shutdown                                |
| [`@efkit/events`](https://efkit-ts.github.io/efkit/api/events/)                       | Event handlers, method-stage middleware and event lifecycle definitions                 |
| [`@efkit/retry`](./packages/resilience/retry/README.md)                               | Named retry policies for Promise and Effect methods and standalone functions            |
| [`@efkit/rate-limit`](./packages/resilience/rate-limit/README.md)                     | Handler-level rate limits backed by Effect's rate limiter                               |
| [`@efkit/cache`](./packages/resilience/cache/README.md)                               | Scoped cache-aside policies for Promise and Effect methods                              |
| [`@efkit/cache-redis`](./packages/resilience/cache-redis/README.md)                   | Redis-backed persistence adapter for cache policies                                     |
| [`@efkit/feature`](./packages/extensions/feature/README.md)                           | Typed feature flags an event reads once per operation, with the database adapter        |
| [`@efkit/feature-launchdarkly`](./packages/extensions/feature-launchdarkly/README.md) | LaunchDarkly adapter for feature flags                                                  |
| [`@efkit/feature-unleash`](./packages/extensions/feature-unleash/README.md)           | Unleash adapter for feature flags                                                       |
| [`@efkit/mikro-orm`](./packages/databases/mikro-orm/README.md)                        | Named MikroORM connections, isolated units of work and repository shorthands            |
| [`@efkit/typeorm`](./packages/databases/typeorm/README.md)                            | Named TypeORM data sources with owned shutdown and a repository shorthand               |
| [`@efkit/drizzle`](./packages/databases/drizzle/README.md)                            | Named Drizzle connections: the host builds each database and Efkit injects it as-is     |
| [`@efkit/schema`](./packages/schemas/schema/README.md)                                | Native Effect models, JSON Schema extraction and OpenAPI operation/response metadata    |
| [`@efkit/http`](./packages/http/http/README.md)                                       | Transport-independent HTTP module and class route decorators using event dispatch       |
| [`@efkit/storage`](./packages/file-storage/storage/README.md)                         | Scoped streaming file storage with a local filesystem implementation                    |
| [`@efkit/health`](./packages/observability/health/README.md)                          | Named service health, liveness, and readiness with one registry per application         |
| [`@efkit/rpc-grpc`](./packages/rpc/rpc-grpc/README.md)                                | Code-first unary and client-streaming gRPC handlers and protobuf export                 |
| [`@efkit/cli`](./packages/cli/cli/README.md)                                          | Decorated commands with schema-backed flags and scoped event dispatch                   |
| [`@efkit/messaging-ws`](./packages/websockets/messaging-ws/README.md)                 | Native WebSocket connection handlers over Effect HTTP and sockets                       |
| [`@efkit/client`](./packages/extensions/client/README.md)                             | Explicit injectable outbound facades                                                    |
| [`@efkit/client-fetch`](./packages/extensions/client-fetch/README.md)                 | Outbound HTTP client: Effect `HttpClient` over fetch, typed by an OpenAPI spec          |
| [`@efkit/client-grpc`](./packages/extensions/client-grpc/README.md)                   | Outbound unary gRPC client over grpc-js, with abort control                             |
| [`@efkit/client-kafka`](./packages/extensions/client-kafka/README.md)                 | Kafka publishing, with no consumer                                                      |
| [`@efkit/client-mailer`](./packages/extensions/client-mailer/README.md)               | Scoped mail delivery through a configured Nodemailer transport                          |
| [`@efkit/rpc`](./packages/rpc/rpc/README.md)                                          | Role-specific RPC registration and schema inspection                                    |
| [`@efkit/rpc-trpc`](./packages/rpc/rpc-trpc/README.md)                                | Official tRPC query/mutation server                                                     |
| [`@efkit/graphql`](./packages/graphql/graphql/README.md)                              | GraphQL operations over the RPC lifecycle                                               |
| [`@efkit/graphql-yoga`](./packages/graphql/graphql-yoga/README.md)                    | GraphQL Yoga server adapter                                                             |
| [`@efkit/graphql-apollo`](./packages/graphql/graphql-apollo/README.md)                | Apollo Server adapter                                                                   |
| [`@efkit/messaging-socketio`](./packages/messaging/messaging-socketio/README.md)      | Socket.IO consumers                                                                     |
| [`@efkit/messaging`](./packages/messaging/messaging/README.md)                        | Transport-neutral messaging clients and EventModule dispatch                            |
| [`@efkit/messaging-kafka`](./packages/messaging/messaging-kafka/README.md)            | KafkaJS producer and consumer adapter for messaging                                     |
| [`@efkit/tasks`](./packages/tasks/tasks/README.md)                                    | Typed background tasks and cron schedules on the event lifecycle                        |
| [`@efkit/tasks-bullmq`](./packages/tasks/tasks-bullmq/README.md)                      | BullMQ adapter that persists tasks and schedules in Redis                               |
| [`@efkit/tasks-agenda`](./packages/tasks/tasks-agenda/README.md)                      | Agenda adapter that persists tasks and schedules in an application-supplied backend     |
| [`@efkit/logger`](./packages/observability/logger/README.md)                          | Backend-independent Effect logger Layers and module/decorator composition               |
| [`@efkit/logger-pino`](./packages/observability/logger-pino/README.md)                | Pino adapter for Effect logging                                                         |
| [`@efkit/logger-consola`](./packages/observability/logger-consola/README.md)          | Consola adapter for Effect logging                                                      |
| [`@efkit/schema-cli`](./packages/extensions/schema-cli/README.md)                     | Headless schema generation command                                                      |
| [`@efkit/create`](./apps/efkit/README.md)                                             | Scaffolding and client type generation application                                      |
| [`@efkit/http-uws`](./packages/http/http-uws/README.md)                               | Experimental scoped uWebSockets.js transport for Effect HTTP                            |
| [`@efkit/compiler`](https://efkit-ts.github.io/efkit/api/compiler/)                   | tsrs `serviceKey` analysis, generated facts and TypeScript emission                     |
| [`@efkit/oxlint-plugin`](./packages/core/oxlint-plugin/README.md)                     | Export structure and clean-architecture boundary enforcement                            |
| [`@efkit/config`](./packages/core/config/README.md)                                   | Dev-only shared TypeScript and Oxlint app/module/tooling profiles                       |
| [`@efkit/benchmark`](./apps/benchmark/README.md)                                      | Private development benchmarks for framework and transport critical paths               |

The repository [AGENTS.md](./AGENTS.md) holds the rules:
[architecture and ownership](./AGENTS.md#architecture-and-ownership) for the
dependency restrictions and
[development and validation](./AGENTS.md#development-and-validation) for
contributions, with scoped [package guidelines](./packages/AGENTS.md) and
[application example guidelines](./apps/AGENTS.md).

For source orientation, start with the [architecture](./docs/architecture.md),
the [package reference](./docs/packages.md) and the
[documentation index](./docs/README.md). Planned feature work is in the
[roadmap](./docs/roadmap.md).

For the stages, middleware and error handlers behind each transport, see
[Lifecycles](./docs/lifecycles.md).

See [the plugin policy](./packages/core/oxlint-plugin/README.md) and
[shared configuration](./packages/core/config/README.md).

## Development

[Development](./docs/development.md) covers the prerequisites, the install, the
workspace commands, the example applications, the tooling and the release procedure.

## Contributing

Issues and pull requests are welcome. The [contributing guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/contributing)
explains how to [report a bug or propose a feature](https://github.com/efkit-ts/efkit/blob/next/apps/docs/src/content/docs/contributing/reporting-issues.md),
[open a pull request](https://github.com/efkit-ts/efkit/blob/next/apps/docs/src/content/docs/contributing/pull-requests.md),
and [set up the workspace and run its checks](https://github.com/efkit-ts/efkit/blob/next/apps/docs/src/content/docs/contributing/workflow.md).
Pull requests target `next`, the default branch. [Development](./docs/development.md)
lists every workspace command.

## Contributors

Efkit is built by its contributors.

<!-- contributors:start -->

<a href="https://github.com/joeynq" rel="noopener" title="Joey (@joeynq)"><img src="https://avatars.githubusercontent.com/u/2326129?v=4&s=64" alt="" width="48" height="48" /></a>
<!-- contributors:end -->

## License

Efkit is released under the [MIT License](./LICENSE). By contributing, you agree
that your contributions are licensed under the same license.

## Decorated Effect applications

Modules, decorators, service keys and ordinary TypeScript services are
the primary API. Efkit translates declarations into Effect-backed DI and scoped
execution; modules do not have to write Effect code.

```ts
import { createApplication } from "@efkit/app";
import { Effect } from "effect";
import { AppModule } from "./app.js";
import { settings } from "./config/application.js";

const program = createApplication(AppModule, settings);
await Effect.runPromise(program);
```

Every module requires `@Module()`. Use `@UseModule` for imports, providers for
services, and handlers/commands for business work. Module lifecycle hooks manage
definitions, resource acquisition, readiness and cleanup—not application tasks.

Efkit libraries use standard decorators and do not require `reflect-metadata`. A host that
uses a third-party library needing it initializes that dependency at its own boundary.

A module may define `onApplicationExecute(module, app)`. The app calls it
once per module after every module is ready, in module order, under the
`application` lifecycle's `execute` stage. Capabilities can start supervised,
scoped background work without blocking later hooks. Their work determines
lifetime; the app owns cleanup after completion, failure or interruption. The
CLI has a small CLI capability and a greeting
command.

### Module boundaries

Imports flow downward. A module sees itself, its direct imports, global modules
and valid shared imports. It never sees its importers, including its direct
parent:

```ts
import type { ModuleContext } from "@efkit/core";
import { Module, UseLayer, UseModule } from "@efkit/core";

class OrderRepo {}

@Module()
class Child {
  onStartupStart(module: ModuleContext) {
    module.get(OrderRepo); // throws: Child cannot access provider
  }
}

@Module()
@UseLayer(OrderRepo) // private to Orders
@UseModule(Child)
class Orders {}
```

Mark `Orders` itself with `@Module({ visibility: "global" })` to share it
application-wide when imported. A capability that needs a class from the importing module receives
it through that module's registration. `EventModule.configure({ handlers:
[CreateOrder] })` makes `CreateOrder` build in `Orders`' scope, so it can inject
`OrderRepo`, while `EventModule` receives that instance and nothing else from
`Orders`. In a capability's init hook:

```ts
onStartupInit(module: ModuleContext<EventModuleOptions>) {
  for (const use of module.uses) {
    for (const handler of use.options?.handlers ?? []) {
      module.useLayer(handler, use); // owned by use.owner
    }
  }
}
```

The second argument to `module.useLayer` must be an entry from that module's own
`module.uses`.
Module-level middleware is declared in the same options, for example
`EventModule.configure({ handlers, middleware: [Auth] })`, or with the
`UseEvents({ handlers, lifecycle, middleware })` shorthand. Middleware for the
whole application is declared in the `events.middleware` setting; see
[Event middleware](#event-middleware). `@UseMiddleware` applies to handler
classes only.

### Class methods and Effect interop

Class/decorator-first ergonomics and native Effect composition are both supported.
Framework-invoked hooks, capability handlers, event handlers/middleware and disposal
methods may return values, Promises, Effects, sync generators or async generators.
The framework adapts their results within the current Effect fiber and scope:

```ts
class SomeService {
  async *doStuff() {
    const users = yield* serviceKey(UsersService);
    const user = await users.getUser();
    yield* Effect.logInfo(user.name);
    return user;
  }
}
```

`Effect` above comes from `effect`. Both `*doStuff()` and `async *doStuff()` work;
normal sync/async methods remain supported. Return a plain value for the handler
result. Prefer `yield*` for native Effects and service keys to retain type inference.
Generators can delegate to other generator methods with `yield*`.

No outer generator or per-method `Effect.gen` wrapper is required at framework
invocation boundaries. Bootstrap remains
`const program = createApplication(AppModule, config)`. Module-owned service keys
remain available in module hooks and capability execution contexts. See
[Class services with `serviceKey`](#class-services-with-servicekey) for class
dependencies and use explicit factories for constructor arguments.

The optional `invoke(() => service.doStuff())` utility from `@efkit/core` or
`@efkit/core/runtime` returns a composable Effect for manual invocation. Native
`Effect.gen`, `Effect.provide`, Layers and other Effect APIs remain directly usable.
Neither route starts an internal Promise runner.
`invoke(thunk, onSuccess)` optionally maps the fully normalized success value
without an extra wrapper for synchronous results. The mapper runs once per
successful execution; its return value is data, like `Effect.map`, and thrown
mapper errors remain defects. Service requirements are retained.

Generator `finally` blocks are closed on failure/interruption, and scoped
resources retain their surrounding lifecycle lifetime. An `await` inside an async
generator is ordinary non-cancellable Promise work: closing the iterator may wait
for it to settle. Use yielded Effects and `Effect.acquireRelease` for cancellable
operations and scoped resource cleanup.

Only invocation results are adapted. Module configuration factories stay
synchronous and definition-only. A `use` value that is an Effect or a generator function binds
that object as a value; acquisition that needs the provider's scope is a `use` generator.

Bootstrap alone supplies the settings. Plain objects/arrays are snapshotted
and frozen. Module options remain separate. A module documents the key it owns
and reads it with `getModuleSetting`. SettingsService exposes read-only `app`,
`module` and module-setting views.

Repeated module registrations remain allowed. Each import factory runs once
in its importer's DI scope; each module instance receives its ordered
registrations once per lifecycle stage. A singleton provider is acquired once.
ModuleInfo exposes registrations across
the application and grouped by importer so each module can optionally reject
duplicates in its own scope or across all scopes.

`LoggingService` exposes `swapProvider` for controlled sink changes behind
Effect logging.

Startup is configure/moduleInit/moduleStart/moduleReady; shutdown is
moduleStop/moduleDrain/moduleDispose/closed. Modules implement the matching
`ModuleLifecycle` hooks; each receives `(module, app)`, and disposal takes no
arguments. Dependencies initialize first; stop/drain reverse module order.
Cleanup attempts all hooks/finalizers and preserves startup/cleanup failures.

Capability startup logs report useful configuration summaries without raw
settings: HTTP route counts and enabled features, event handler and CLI command
counts at debug level, and the number of messaging consumers at info level.

[Application lifetime](./docs/architecture.md#application-lifetime) has the
work each startup and shutdown stage performs.

See [application contracts](./packages/core/app/README.md) and
[custom logger composition](./packages/observability/logger/README.md). The optional
[uWebSockets.js adapter](./packages/http/http-uws/README.md) implements Effect HTTP
without changing core or the application host.

### Class services with `serviceKey`

A class built by Efkit can read its direct dependencies with
`yield* serviceKey(Token)`, without an extra decorator or list of indirect dependencies.
Class providers are constructed with zero arguments; use a factory when a
constructor needs arguments. The runtime rejects classes with required
parameters visible in JavaScript's `length`, but default, rest and inherited
parameters may not be detected; the zero-argument contract still applies.

```ts
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { On, UseEvents } from "@efkit/events";

class GatewayService {
  send(id: string) {
    return `sent ${id}`;
  }
}

class PaymentService {
  *charge(id: string) {
    const gateway = yield* serviceKey(GatewayService);
    return gateway.send(id);
  }
}

class OrderService {
  *place(id: string) {
    const payment = yield* serviceKey(PaymentService);
    return yield* payment.charge(id);
  }
}

@On("order.place")
class PlaceOrderHandler {
  *handle() {
    const orders = yield* serviceKey(OrderService);
    return yield* orders.place("42");
  }
}

@Module()
@UseLayer(GatewayService)
class GatewayModule {}

@Module()
@UseModule(GatewayModule)
@UseLayer(PaymentService)
class PaymentModule {}

@Module()
@UseModule(PaymentModule)
@UseLayer(OrderService)
@UseEvents({ handlers: [PlaceOrderHandler] })
class OrderModule {}
```

Each class names only what it uses directly. The handler never learns that
`GatewayService` exists. [Dependency injection](./docs/architecture.md#dependency-injection)
describes how the compiler and bootstrap bind each dependency.

Shared modules are visited once, so every consumer of `PaymentService` receives the
same singleton. Imports stay one-way and are not transitive: a class reads only
services its own module can see.

Rules:

- `serviceKey(Token)` takes a class or abstract class, including the registered token of
  a class `use` provider (`use: Token`), or a symbol token from `createToken`. `yield*`
  gives the instance type and adds no Effect requirement.
- The compiler covers instance-method bodies at any depth, including arrow functions,
  nested functions and `Effect.gen(function* () {...})` callbacks. Static methods,
  constructors, accessors, field and parameter initializers, class expressions and
  module-level functions are not rewritten; their calls read the Effect context. A provider
  literal's `use` factory and a generator argument typed `LazyGenerator` or `LazyOptions`
  are left alone; their reads are resolved when the generator runs.
- A token must be a module-level class or symbol token of the same file, or an import of
  it. Anything else, such as a method-local class or a shadowed name, is reported when the
  class is planned as a provider.
- Instances from a value or a `use` generator, and plain `new`, are not bound. Give such
  classes their dependencies where you construct them. An
  unbound call reads the Effect context, so a test can supply a fake with
  `Effect.provideService(serviceKey(Token), fake)`.
- Dependencies are bound after construction, and a cycle fails bootstrap.
  Method decorators and `serviceKey` can share a dependency.

## Schema and middleware parameters

[`@efkit/schema`](./packages/schemas/schema/README.md) uses native Effect schema-backed
models as the single source for types, decoding and JSON Schema extraction.
Handler operation/response declarations feed the OpenAPI generator in
[`@efkit/schema-cli`](./packages/extensions/schema-cli/README.md).
[`@Payload`](./packages/http/http/README.md#payload-schemas) from `@efkit/schema/http` maps
models to query, path, header and body inputs using ordinary event middleware.

Middleware class dependencies follow the same class-provider rules. Each attachment can supply a typed
options object to its stage methods as the second argument:

```ts
import { HttpRequestLifecycle } from "@efkit/http";

@Middleware()
class TenantMiddleware {
  @OnStage(HttpRequestLifecycle, "guard")
  check(context: EventContext, options: { readonly tenant: string }) {
    // Use this attachment's options; keep execution data in context.store.
  }
}

@UseMiddleware(TenantMiddleware, { tenant: "example" })
class Handler {
  // Declare @On and implement handle(context) normally.
}
```

The same middleware instance can serve handlers with different options.
Parameters belong to the attachment, never shared instance state. Stage methods
should use one common options type, and options should be treated as immutable.
Function/class-valued configuration should be wrapped in an options object.
Parameterized middleware requires its options; existing parameterless and
batched registrations remain supported.

Options remain separate:
`UseMiddleware(TenantMiddleware, { tenant: "example" }, { id: "tenant" })`.
The existing two-argument form remains reserved for middleware options (`id`
and `replace`); if a middleware's own options have that same shape (or are
empty), pass an explicit third argument, such as `{}`, to disambiguate.
`EventModule.getMiddleware(target, reader)` exposes attachment definitions for
capability interpreters and documentation tools.

### Replacing middleware

Give an attachment a stable ID, then replace that slot using the same ID:

```ts
@UseMiddleware(CustomAudit, undefined, { id: "myapp.audit", replace: true })
class Handler {
  // Declare @On and implement handle(context) normally.
}

// Application settings: the app-wide slot every handler receives.
createApplication(AppModule, {
  events: { middleware: [{ middleware: DefaultAudit, id: "myapp.audit" }] },
});
```

A handler attachment takes the third `UseMiddleware` argument for its options;
pass `undefined` for middleware without parameters. Module-level entries use the
object form `{ middleware, parameters, id, replace }` in the `middleware`
option; app-wide entries in `events.middleware` take `{ middleware, parameters,
id }`. The original parameters are not inherited. Existing two-argument
parameter objects, including objects with an `id` property, remain parameters.

Replacement direction is app-wide, then module, then handler: a module or
handler replacement can target an app-wide slot or its own scope, never a more
specific one. Reverse-direction matches fail during bootstrap; move a module
replacement of a handler slot onto each target handler. To change app-wide
middleware for the whole application, change the `events.middleware` list.
A module-local replacement applies only to handlers owned by that module; a
handler-local replacement applies only to that handler. The replacement keeps
the target's scope and position, but its own `@OnStage` priorities still apply.
The original is not constructed solely for handlers where it is replaced. IDs must be non-empty
and unique within each effective handler chain. Missing targets, duplicate IDs
and overlapping replacements fail during bootstrap. A replacement must declare
hooks for the target lifecycle and provide any behavior the application needs.

Built-in attachment IDs are exported as constants:

| Package           | Constant                    | ID                    | Attached when                                   |
| ----------------- | --------------------------- | --------------------- | ----------------------------------------------- |
| `@efkit/http`     | `HttpMiddlewareId.payload`  | `efkit.http.payload`  | HTTP `@Payload`                                 |
| `@efkit/http`     | `HttpMiddlewareId.response` | `efkit.http.response` | `UseHttp`, unless `responseValidation` is false |
| `@efkit/cli`      | `CliMiddlewareId.payload`   | `efkit.cli.payload`   | CLI `@Payload`                                  |
| `@efkit/rpc-grpc` | `GrpcMiddlewareId.payload`  | `efkit.grpc.payload`  | gRPC `@Payload`                                 |

These IDs identify decorator-created attachments. For opt-in CSRF, pass
`HttpMiddlewareId.csrf` when [attaching the guard](./packages/http/http/README.md#csrf-protection).
The longhand HTTP fallback without `UseHttp` creates its
response check directly and is not an attachment. Replacing the response hook
does not disable HTTP boundary or transport response validation.

## Definition metadata

Decorators attach typed declarations to their class or method targets through
core's metadata helpers. Importing a class does not enroll it in a global
registry or make it a service. Capabilities define and interpret their own
metadata categories in their init hook.

```ts
import type { MetadataKey } from "@efkit/core/extension";
import { metadata } from "@efkit/core/extension";

const Description: MetadataKey<string> = Symbol("capability:description");
metadata.set(Description, MyModule, "example");
```

For custom decorators, use the helpers from `@efkit/core` or
`@efkit/core/extension`:

```ts
import type { MetadataKey } from "@efkit/core";
import { SetMetadata, GetMetadata, applyDecorators } from "@efkit/core";

const Role: MetadataKey<string> = Symbol("role");

function NewDecorator(value: string) {
  return SetMetadata(Role, value);
}

function ObservedRole(value: string) {
  return applyDecorators(
    SetMetadata(Role, value),
    GetMetadata(Role, (current) => console.log(current)),
  );
}
```

The helpers support standard class/method decorators and manual calls such as
`SetMetadata(Role, "guard")(Service.prototype, "handle")` and
`GetMetadata(Role, receive)(Service.prototype, "handle")`. Method metadata is
stored on the method function, so both forms read the same definition; inherited
methods are resolved through the prototype chain. Fields, accessors and missing
method names are rejected rather than being treated as class metadata.

`GetMetadata` invokes its synchronous callback with the stored value or
`undefined` when absent. `applyDecorators` applies decorators left-to-right,
forwards class/method replacements to subsequent decorators and preserves thrown
errors. Put a setter after a replacement decorator when the replacement itself
should receive that metadata.

`metadata.set` rejects duplicate declarations; `metadata.add` appends repeatable
declarations. At application creation Efkit takes a read-only snapshot. Hooks
read declarations from that snapshot, for example
`app.metadata.get(Description, MyModule)`. Later decorator calls do not change
the snapshot, and composition follows only the modules reachable from the root.
See [Declarations and metadata](./docs/architecture.md#declarations-and-metadata).

### Adapters

A module that drives an external client (a broker, a server) takes its adapter as an option. Its
options extend `Adapter<A>`, which holds one field, `adapter`: the token of an adapter `A`. The
user module provides the adapter and passes the token:

```ts
import type { Adapter } from "@efkit/core/extension";

interface SomeModuleOptions extends Adapter<ClientDriver> {
  readonly label: string;
}

@UseLayer({
  token: DriverToken,
  *use() {
    return new ClientDriver(client);
  },
})
@UseModule(SomeModule.configure({ adapter: DriverToken, label: "main" }))
class MyModule {}
```

An adapter offers capabilities as interfaces on one class: `MessagingAdapter` (consume,
from `@efkit/messaging`) and `ClientAdapter` (publish, from `@efkit/client`). One class, one
connection, and each decorator takes the capability it needs: `UseMessaging({ adapter })` and
`UseClient({ token, adapter })`. A transport's shorthand returns an `AdapterDefinition`
(token plus provider). Pass the definition to one decorator and its `token` to the other, so
the provider registers once.

A module cannot read the providers of the modules that use it, so inside `onStartupInit` it
resolves each use's adapter with `resolveAdapter`. The adapter is built in the using module's scope
and handed to the module under the returned token:

```ts
import { resolveAdapter } from "@efkit/core/extension";

onStartupInit(module: ModuleContext<SomeModuleOptions>) {
  this.tokens = module.uses.map((use) => resolveAdapter(module, use));
}
onStartupStart(module: ModuleContext<SomeModuleOptions>) {
  for (const token of this.tokens) {
    const adapter = module.get(token);
  }
}
```

`resolveAdapter` throws if a use selects no adapter. An adapter token the importer does not provide
fails like any missing provider.

Symbol-backed injection and metadata keys share `createToken<T>` from utils,
also re-exported by core:

```ts
import { createToken } from "@efkit/utils";

const GreetingName = createToken<string>("GreetingName");
```

Module authors can instead import `createToken` from core/contracts without
adding an app or direct utils dependency.

### Capability decorators

`createDecorator` from `@efkit/core/extension` builds a module decorator from a static part and
options. The static part (`handlers`, routes, a name) is read at decoration. The options are a
value or a generator and resolve when the provider acquires; `decorate` receives them as a `Lazy`,
and `yield* options` inside a provider factory gives the checked value. For example, `UseRetry`
takes the policy name first, then the policy options:

```ts
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { UseRetry } from "@efkit/retry";

const SearchAttempts = createToken<number>("search-attempts");

@Module()
@UseLayer(SearchAttempts, 2)
@UseRetry({ name: "payments" }, { attempts: 3 })
@UseRetry({ name: "search" }, function* () {
  return { attempts: yield* serviceKey(SearchAttempts) };
})
class RetryPolicies {}
```

`attempts` includes the initial call. See [retry policies](./packages/resilience/retry/README.md).

`input` selects the argument order: `"statics-first"` is called `(statics, options?)` and
`"options-first"` `(options?, statics?)`. `check` runs at decoration for a value and at bootstrap
for a generator, so a bad value fails where the decorator is applied and a bad generator result
fails the startup. `defaults` supply omitted options; without them, omitted options throw
`<name> requires options`. `lazy(input)` from the same entry wraps any input in the `Lazy` handle:
`known` holds a plain value, and the generator it holds runs where the handle is yielded.

## Layer declarations

```ts
@UseLayer({ token: Repository, use: SqlRepository })
@UseLayer(ReportService)
@UseLayer(Settings, settings)
@UseLayer({
  token: Connection,
  *use() {
    const settings = yield* serviceKey(Settings);
    return yield* Effect.acquireRelease(Connection.open(settings.url), (connection) =>
      connection.close(),
    );
  },
  dispose: async (connection: Connection) => connection.close(),
})
@Module()
class PersistenceModule {}
```

A provider is `{ token, use }`. `use` is one of three things, decided once:

- a **value**: an object, a primitive, a function or an Effect, bound as it is;
- a **class**, constructed without arguments;
- a **generator** (`*use() { ... }` or `async *use() { ... }`), run by core when the
  provider is acquired.

A generator reads what it needs with `yield* serviceKey(Token)`, or `yield* Key` for
a native Effect key, and returns the value to bind. It may `yield` a Promise to await
it and `yield*` an Effect to run it in the provider's scope. Dependencies are read
inside the generator and discovered at bootstrap: core acquires each provider the
generator reads before the generator continues, with the same access and cycle checks
as class dependencies, so a missing, hidden or cyclic dependency fails the startup.
A factory's result is never classified again: to bind a class or a generator function
as a value, return it from a generator.

Tokens are classes, abstract classes, typed symbols (`InjectionToken<T>`) or
Effect `Context.Service` keys.
Invalid provider token and class binding types are reported as `TypeError`.
`@UseLayer(ReportService)` binds the class to itself; `use` another class for a
different token.
`@UseLayer(token, value)` binds the value as-is, including functions, classes and
`undefined`; it does not call or dispose it. Use a provider descriptor for class,
generator or disposable bindings. Multiple decorators preserve source order.
Providers are eager application singletons. Bootstrap first acquires only inputs
needed for configuration factories and named init dependencies. Class dependencies
are validated before ordinary acquisition and a generator's reads while it runs;
failures release bootstrap resources.
Provider tokens are unique within an application, including across module scopes.

### Native Effect Layers

`UseLayer` also accepts an actual `Layer.Layer`, without acquiring it during
decoration or static configuration:

```ts
import { Module, UseLayer } from "@efkit/core";
import { Context, Effect, Layer } from "effect";

class Database extends Context.Service<Database, { readonly url: string }>()("Database") {}
const DatabaseLive = Layer.succeed(Database)({ url: "memory:" });

@Module()
@UseLayer(DatabaseLive)
class PersistenceModule {
  onStartupReady() {
    return Effect.flatMap(Database, (database) => Effect.logInfo(database.url));
  }
}
```

Native outputs are available to visible module Effects, to `use` generators that
read them, to handlers during dispatch, and to privileged host lookups. Module
visibility applies to native services as well as class bindings. Native Layers
acquire before ordinary providers and own resources through Effect scopes.
Reusing the same Layer shares its acquisition; competing Layer definitions for
the same service fail explicitly. Built-in app services are read-only: a native
Layer cannot replace one.

A handler or middleware method reads an Effect-key provider or a native Layer
service with `yield* Key`. Each dispatch runs in the Effect context of the
module that owns the handler, so one module's private service never reaches
another module's handler through a nested dispatch. A value the caller provided
for a key the owner can read wins over the owner's. Modules that see no such
service dispatch without projection.
[Dependency injection](./docs/architecture.md#dependency-injection) describes
how each dispatch's Effect context is built.

Compose a native Layer's own dependencies using Effect's `Layer.provide` or
provide them at the host boundary. Output service keys are checked after native
acquisition, before ordinary provider acquisition. Arbitrary Layer outputs
cannot be discovered by running static configuration.

Native programs can use `Context.Service`, `Effect.provide`, `Effect.log*`,
configuration APIs and scoped resources directly. The ordinary class services
are optional boundary adapters, not mandatory replacements for Effect APIs.

### Compatibility and vocabulary

Some names are available under an alias as well as their source name: an alias
resolves to the same binding as its source name. [Alias names](./docs/architecture.md#alias-names)
lists each alias with its source binding and entrypoints.

### Module visibility and requirements

`@UseModule(A)` makes A and its own providers visible to the importing module
only. It does not expose A's imports transitively or make A visible to siblings.
Modules may declare requirements without importing or registering them:

```ts
@Module({ deps: [DatabaseModule] })
class OrdersModule {}

@UseModule(OrdersModule)
@UseModule(DatabaseModule, { shared: true })
@Module()
class AppModule {}
```

`shared` makes the imported module visible to the importer's descendants.
Application-wide visibility is the module's own declaration,
`@Module({ visibility: "global" })`: once any module imports it, every module
sees it and its providers, and an importer cannot widen another module's reach.
For a configured module, sharing is the second argument:
`@UseModule(DatabaseModule.configure(settings), { shared: true })`. When a module is
imported along multiple paths, an inherited shared module must be visible along
every path. Direct imports and class-global modules remain visible independently.
Visibility never changes registration: one module instance receives every
import's options, whatever the visibility.

`@Module({ rootOnly: true })` admits only the application root as an importer.
Any other module that imports it, directly or below the root, fails bootstrap
with an error that names both modules:

```ts
@Module({ rootOnly: true })
class LoggerModule {}

@UseModule(LoggerModule.configure({ logger }))
class AppModule {} // the application root: allowed
```

`@UseModule(LoggerModule.configure({ logger }))` on any other module fails
with `LoggerModule is root-only: import it from the application root, not from
ObservabilityModule`. `@efkit/logger`'s `LoggerModule` is root-only, so
configure logging on the application root.

`@Module({ unique: true })` makes a module single in its importing module:
two non-shared uses under one importer fail bootstrap, whatever their options.
The error names the module and the importer. Shared uses are exempt, and uses
under different importers are not siblings:

```ts
@Module({ unique: true })
class CliModule {}

@UseModule(CliModule.configure(optionsA))
@UseModule(CliModule.configure(optionsB)) // fails: AppModule uses CliModule twice
@Module()
class AppModule {}
```

`unique` defaults to `false`. `CliModule`, `LoggerModule` and `DispatcherModule`
are unique; `EventModule` and `HttpModule` merge any number of uses into one
plan, so they stay open.

Requirements must refer to accessible registered module classes; they do not
register or import modules. Use `deps: () => [ModuleB]` when references need
to be lazy. Bootstrap validates requirements and module cycles before acquisition,
validates provider cycles and visibility as providers are acquired, and initializes
requirements first.
Each module class is instantiated once per application, even when several modules
import it or it is also global. Its hooks receive every registration and can
reject conflicting options; imports do not create isolated instances.
Injected providers, lifecycle-hook lookups through `app.get`, and `DIContainer`
resolution are scoped to their owning modules.

For Effect acquisition, the generator yields the Effect that owns the resource:

```ts
import { serviceKey } from "@efkit/core";
import { Effect } from "effect";

{
  token: Connection,
  *use() {
    const settings: SettingsValue = yield* serviceKey(Settings);
    return yield* Effect.acquireRelease(
      openConnection(settings),
      (connection) => closeConnection(connection),
    );
  },
}
```

The generator runs in the provider's application resource scope, so
`Effect.acquireRelease` releases at shutdown and the generator can use `Scope`.
An optional provider `dispose` can return an Effect. A Promise the generator
`yield`s cannot be forcibly cancelled; scope cleanup waits for it to settle.

### Module configuration

A module owns its static `configure` method and returns an import descriptor.
`configure` takes `LazyOptions<Options>`: the options as a value, or a generator that
reads what it needs and returns them.

```ts
import type { LazyOptions } from "@efkit/core/contracts";
import { createToken, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";

const Namespace = createToken<string>("namespace");

@Module()
class CacheModule {
  static configure(options: LazyOptions<{ namespace: string }>) {
    return { module: CacheModule, options };
  }
}

@UseLayer(Namespace, "orders")
@UseModule(
  CacheModule.configure(function* () {
    return { namespace: yield* serviceKey(Namespace) };
  }),
)
@Module()
class AppModule {}
```

A generator resolves before init hooks, once per import, in the importer's context:
core acquires each provider it reads on demand. Generators resolve in graph
order, so one can read a module's configuration with
`ConfigService.getModuleConfig()` only once every registration of that module
is already resolved; otherwise the read fails with `Module configuration is
not resolved during bootstrap`. It must return synchronously; Promise,
thenable and Effect results are rejected. Declare its dependencies early with
`@UseLayer`; a provider first declared in init cannot satisfy a configuration
generator or an init module's dependencies. Configuration cannot depend on module
instances. Generators run in the startup scope, which closes after startup: they may
read services but must not own long-lived resources. Headless schema inspection uses
values and generators that yield nothing as they are, and defers the rest.

### Application settings

The second argument of `createApplication` is one closed settings object: host
settings under `app`, and each module's own settings under the key its
identity gives. [The app README](./packages/core/app/README.md#application-settings)
describes inheritance, the typed readers and what a module may see.

```ts
import type { ModuleContext } from "@efkit/core";
import { Module } from "@efkit/core";

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly "@app/greeting": { readonly prefix?: string; readonly recipient?: string };
  }
}

@Module({ namespace: "app", name: "greeting" })
class GreetingModule {
  onStartupInit(module: ModuleContext) {
    // The identity "@app/greeting" is the key; another module's key is rejected.
    const prefix = module.hasModuleSetting("@app/greeting")
      ? module.getModuleSetting("@app/greeting").prefix
      : undefined;
  }
}

// The host: settings from `src/config`, composed into one object.
createApplication(AppModule, {
  app: { name: "greetings", logger: { level: "Info" } },
  "@app/greeting": { prefix: "Hello", recipient: "Ada" },
});
```

Only Efkit uses unqualified settings keys: `namespace: "efkit"` keys a module by
its `name` alone, and every other package or application writes `@<namespace>/<name>`.
In a lifecycle hook, `app.config` and `SettingsService.app` hold host settings
only; native code at the host boundary reads the complete settings through
`ApplicationConfig`.

### Bootstrap configuration

Environment settings are read where the process starts (`src/main.ts`, `src/cli.ts`),
not inside modules or through DI. `src/config` holds side-effect-free `Config`
descriptions from `effect`. The host reads one with a `ConfigProvider`, then composes
the root from the decoded plain values:

```ts
import { Config, ConfigProvider, Effect, Schema } from "effect";

// src/config/grpc.ts
export const grpc = Config.all({
  port: Config.schema(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65535 })),
    "GRPC_PORT",
  ).pipe(Config.withDefault(50051)),
});

// src/main.ts
NodeRuntime.runMain(
  Effect.flatMap(grpc.parse(ConfigProvider.fromEnv({ preserveEmptyStrings: true })), (settings) =>
    createApplication(createAppModule(settings)),
  ),
);
```

Apply a default per entry; it is used only when the variable is absent. Validate
ranges with `Schema` so a malformed value fails before any module, driver or listener
is created. `0` stays valid where it selects an ephemeral port. A present but empty
variable keeps its empty value because the provider preserves empty strings; drop the
option to treat it as absent instead. A module that reads its settings declares
them on `ApplicationModuleSettings` and receives the decoded values under its
key in the settings object, or takes them as the argument of a feature-local
factory that declares the same decorators; `src/app.ts` composes the root from
the decoded values, and a schema `cli` builds its root from the same
description.
[The gRPC example](./examples/example-grpc/README.md) does this for `GRPC_PORT`.

An application-supplied secret is `Config.Redacted`. Pass it redacted to the module
that owns the client, and unwrap it there with `Redacted.value` only where the adapter
connects. It prints as `<redacted>` in strings, JSON and Effect logs, so it is never
unwrapped into an app settings snapshot or a log. An in-memory provider supplies
the value in tests:

```ts
import { Module, UseLayer } from "@efkit/core";
import { Config, ConfigProvider, Effect, Redacted } from "effect";

// src/config/application.ts
export const application = Config.all({
  name: Config.String("APP_NAME").pipe(Config.withDefault("application")),
  token: Config.Redacted("API_TOKEN"),
});

// src/modules/mailer/mailer.module.ts
export function createMailerModule(settings: { readonly token: Redacted.Redacted }) {
  @Module()
  @UseLayer({
    token: MailClient,
    *use() {
      return yield* MailClient.connect(Redacted.value(settings.token));
    },
  })
  class MailerModule {}
  return MailerModule;
}

// The host, or a test: the in-memory provider stands in for the environment.
const settings = await Effect.runPromise(
  application.parse(
    ConfigProvider.fromUnknown({ APP_NAME: "billing", API_TOKEN: "synthetic-secret" }),
  ),
);
```

### Dynamic dependency injection

`DIContainer` is a fixed app service available by default. `@UseLayer` records
providers directly.
Dynamic providers are singletons. A hook can resolve the container from its
module context:

```ts
import type { ModuleContext } from "@efkit/core";
import { createToken, DIContainer, Module } from "@efkit/core";
import { Effect } from "effect";

const Region = createToken<string>("region");

@Module()
class AppModule {
  onStartupStart(module: ModuleContext) {
    const container = module.get(DIContainer);
    return Effect.gen(function* () {
      yield* container.register({ token: Region, use: "local" });
      const region = yield* container.resolve(Region);
      yield* Effect.logInfo(`Region: ${region}`);
    });
  }
}
```

`register` and `resolve` return Effects. Dynamic providers use the same binding,
dependency validation, singleton and disposal rules as bootstrap providers, and
are owned by the registering module. Each module receives its own scoped
container view; its lifecycle hooks can also read accessible services through `app.get`.
Built-in app-service tokens cannot be re-registered. User-service replacement
requires explicit `replace: true`; existing consumers keep acquired instances.
Ordinary registration fails for duplicate tokens,
missing dependencies, failed acquisition or a closed runtime; failed acquisition
is cleaned up and may be retried. Await a registration before registering a
provider that depends on it. Shutdown waits for in-flight acquisitions and
releases dynamically acquired resources.

The container is injectable during provider construction, but is ready to
resolve or register only after the combined plan has committed. Use it from
module start or a later hook, not during acquisition or init.
Dynamic registration adds services only; it does not rerun bootstrap or
automatically wire modules and events.

### Provider lifetimes

A class or factory provider declares how long its value lives with `lifetime`:

```ts
import { DIContainer, Module, UseLayer, invoke, serviceKey } from "@efkit/core";

class Draft {}
class Orders {
  *twice() {
    const first = yield* serviceKey(Draft, this);
    const second = yield* serviceKey(Draft, this);
    return [first, second] as const; // two instances
  }
}

@Module()
@UseLayer({ token: Draft, use: Draft, lifetime: "transient" })
@UseLayer(Orders)
class OrdersModule {}
```

`"singleton"` is the default: one value, acquired eagerly with the
application. `"transient"` builds a new value on every read. Read a transient
the same way as any provider, with `yield* serviceKey(Token)` in a class
method (a class or symbol token), in the `use` factory of another transient
provider, or through
`DIContainer.resolve(Token)`, which returns an Effect. A lifecycle hook's `app.get(Token)` and
`module.get(Token)` reject it. A singleton cannot capture a transient at
construction: a class method reads it lazily, a singleton factory that yields
it fails bootstrap with `cannot inject transient provider`, and dynamic
providers are singletons.

A transient with `dispose` must be read inside an Effect scope; the value is
disposed when that scope closes, in reverse acquisition order. Every event
dispatch has one. A transient factory's `Effect.acquireRelease` resources live
as long as the scope that read it. Outside a scope, a disposable transient
fails with `is a disposable transient provider`.

`"request"` resolves once per operation. An operation is the scope
`OperationScope.run(effect)` opens, a fixed app service; request values are
shared inside it and released when it ends. Outside one, a read fails with
`needs an active operation`. Concurrent first reads share one acquisition, a
failed acquisition is not cached, and the next read retries. A request factory
may read a transient, which it then gets anew in each operation:

```ts
import { OperationScope, Module, UseLayer, serviceKey } from "@efkit/core";

class OrderWork {}
@Module()
@UseLayer({ token: OrderWork, use: OrderWork, lifetime: "request" })
class OrdersModule {}

// in a service method, after `const operations = yield* serviceKey(OperationScope)`
const work = yield * operations.run(serviceKey(OrderWork));
```

Every EventBus dispatch is one operation: an HTTP request, gRPC call, CLI
command, message or task run shares one request value across its handlers and
middleware, and a handler's nested dispatch shares it too. Independent
dispatches get their own. Without request providers, `run` returns the effect
it was given. A singleton method reads a request provider the same lazy way it
reads a transient.

These declarations are rejected: a scoped value, Layer or Effect service key
provider (`value and Layer providers are singletons`,
`Effect service key providers are singletons`), a scoped module or dynamic
provider (`must be a singleton`), an unknown lifetime, and a transient class
with a method-decorator dependency on another transient
(`must be a singleton`).

## Isolated lifecycle execution

`LifecycleRunner`, `LifecycleContext` and `LifecycleStore` are core contracts.
Every execution gets a fresh Effect scope and typed store. All stages in that
execution share the context. Concurrent, nested, repeated and failed executions
do not reuse stores. `run` returns a Promise; `runEffect` executes in the caller's
Effect fiber and context. Custom runners implementing only `run` retain a
Promise-backed `runEffect` adapter.

`runner.compile({ name, stages })` prepares a reusable execution that accepts a
context factory. Span bindings overlay only the supplied keys onto the inherited
context rather than bulk-merging its entire service map for each span. Caller
services and acquisition-time finalizer contexts remain intact. Executing the
prepared program still creates a fresh context, store and scope in the caller's
fiber. Returned handler Effects and generators are evaluated anew, never cached.
[Scoped execution](./docs/architecture.md#scoped-execution) describes what a
compiled execution prepares for each stage.

Startup and shutdown have distinct stores, while sharing application services.
Events receive the same core isolation mechanism. `EventContext<T>` adds the
original `input`, the dispatch's CloudEvent as `event`, the optional validated `payload` and the
optional `actor` the authenticating stage stores to the core context.

```ts
import type { InjectionToken } from "@efkit/core";
import type { EventContext } from "@efkit/events";

const RequestId: InjectionToken<string> = Symbol("requestId");

function before(context: EventContext) {
  context.store.set(RequestId, "request-42");
}

function handle(context: EventContext) {
  return context.store.get(RequestId);
}
```

`get` throws for an absent key; `has` checks presence. Explicitly stored `undefined`
is valid. Stored objects are not deep-cloned. Application singleton fields are
not event-local state.

## Event chains

`createChainHandler` from `@efkit/events/chain` creates an ordinary handler
class from one or more step classes passed as separate arguments. The first step receives the
event context; each subsequent step receives the previous step's resolved
output. TypeScript checks that the first step accepts an event context and that
every possible output fits the next step's input. You can also spread a typed
tuple of steps. Register the steps as providers
with `@UseLayer` and register only the resulting class as the event handler.

```ts
import { applyDecorators, Module, UseLayer } from "@efkit/core";
import { UseMiddleware } from "@efkit/events";
import { createChainHandler } from "@efkit/events/chain";
import { Post, UseHttp } from "@efkit/http";
import { Payload } from "@efkit/schema/http";

const Register = createChainHandler(CreateAccount, CreateOrganization, PrepareReply);
const RegisterHandler =
  applyDecorators(
    Post("/register"),
    Payload({ body: RegisterDto }),
    UseMiddleware(RegistrationAudit),
  )(Register) ?? Register;

@Module()
@UseLayer(CreateAccount)
@UseLayer(CreateOrganization)
@UseLayer(PrepareReply)
@UseHttp({ handlers: [RegisterHandler] })
class AccountsModule {}
```

In this example the first step reads the validated `context.payload.body`.
The final step (or a route `result` hook) produces the HTTP response. The
chain itself has no HTTP dependency. All steps run in the same event scope;
a failure stops the chain without rolling back completed work. Decorators
such as `Post`, `Payload`, and `UseMiddleware` annotate the class in place, so
use `?? Register` when calling `applyDecorators` as a function.

## Event middleware

```ts
import type { EventContext, EventHandler, EventLifecycle } from "@efkit/events";
import { Middleware, OnStage } from "@efkit/events";

const UserLifecycle = {
  before: ["request", "guard"],
  after: ["filter", "response"],
} as const satisfies EventLifecycle;

@Middleware()
class Authorization {
  @OnStage(UserLifecycle, "guard")
  authorize(context: EventContext<string>) {
    context.store.set(CurrentUser, authorize(context.input));
  }

  @OnStage(UserLifecycle, "filter")
  filter(context: EventContext<string>) {
    context.result = filterPersonalInfo(context.result);
  }
}
```

Handlers declare an event name or pattern with `@On(name)` and implement
`handle(context)`. `@UseMiddleware` applies to
handler classes only. A module declares its own middleware in the `middleware`
option of `EventModule.configure` (or `UseEvents`). Module middleware applies to
the handlers that module registered, not to imported modules. App-wide
middleware is declared in the application settings, once for every handler:

```ts
import { createApplication } from "@efkit/app";

// An entry is a class, or a class with parameters and a replaceable id.
createApplication(AppModule, {
  events: {
    middleware: [{ middleware: RequestLogger, parameters: { prefix: "orders" } }, Audit],
  },
});
```

`EventModule` owns the app-wide instances, so a dependency they read must be
visible to `EventModule`: a module imported with
`@UseModule(AuditServices, { shared: true })` on the root is, while a private
`@UseLayer` on the root is not. The root need not register events. A module
class that carries `@UseMiddleware` fails at bootstrap.

### Typed local dispatch

`UseDispatcher` registers schema-validated handlers and makes `Dispatcher`
available to the declaring module. Dispatch selects a handler class, validates
its input and returns the handler's typed result:

```ts
import type { ModuleContext } from "@efkit/core";
import type { DispatcherContext } from "@efkit/events";
import { Module } from "@efkit/core";
import { Dispatcher, UseDispatcher } from "@efkit/events";
import { Schema } from "effect";

const FindOrderInput = Schema.Struct({ id: Schema.String });

class FindOrder {
  handle({ payload }: DispatcherContext<typeof FindOrderInput>) {
    return { id: payload.id };
  }
}

@Module()
@UseDispatcher({ handlers: [{ handler: FindOrder, schema: FindOrderInput }] })
class OrdersModule {
  async onApplicationExecute(module: ModuleContext) {
    const dispatcher = module.get(Dispatcher);
    const order = await dispatcher.dispatch(FindOrder, { id: "42" });
    module.logger.info("Found order", order.id);
  }
}
```

`context.input` is the encoded input; `context.payload` is the decoded value.
`dispatch` starts immediately and returns a Promise. Await it or handle its
rejection, including when starting work without waiting. Failures also reach
the registering module's `errorHandlers` and then the root's, following the
event error-handler rules.

`dispatchEffect` returns a lazy Effect that runs in the caller's context and
supports interruption. Both methods use the registered handler's event scope
and participate in shutdown draining. Use `Dispatcher` to obtain schema
validation; direct `EventBus` calls do not supply its validation context.

`DispatcherLifecycle` has a `validate` before stage and no after stages.
`UseDispatcher` accepts `lifecycle`, `middleware`, and `errorHandlers`; a custom
lifecycle must have a before stage named `validate`. Handler schemas and
lifecycle are registered once, not selected per dispatch. A module that only
dispatches handlers registered elsewhere can use `@UseDispatcher({ handlers: [] })`.

### EventBus dispatch

Pass the event name as a string to `EventBus.dispatch` or `dispatchEffect`.
They fail if there is no match or the match is ambiguous. A pattern captures
named segments in `context.params`; `context.input` is still the dispatched
string. Transport adapters can decode a payload and select a handler separately.

```ts
import { Module } from "@efkit/core";
import { On, UseEvents, UseMiddleware } from "@efkit/events";

@On("users:get.{id}")
@UseMiddleware(HandlerMiddleware)
class GetUserHandler implements EventHandler<string, User> {
  handle(context: EventContext<string>) {
    const id = context.params?.id;
    if (id === undefined) {
      throw new Error("Missing user id");
    }
    return findUser(id);
  }
}

@Module()
@UseEvents({
  lifecycle: UserLifecycle,
  handlers: [GetUserHandler],
  middleware: [Authorization],
})
class UsersModule {}
```

`bus.dispatch("users:get.42")` calls `GetUserHandler` with `context.params?.id`
set to `"42"`.

`EventHandler<Event, Result>` checks the handler's result type. Handlers may
return values, Promises, Effects or supported generators; the result type
defaults to `unknown` when omitted. Extended contexts can be supplied directly
as the first type argument.

An event lifecycle contains only `before` and `after`. A module that registers
handlers and a lifecycle selects the stage names and order for those handlers.
To declare an application-wide fallback, register a lifecycle **without** a
`handlers` list; multiple fallback declarations must agree. Global
and module middleware participate only in stages present in each handler's
lifecycle; handler-local middleware stages must exist in its lifecycle.
`@efkit/http` uses this mechanism for its `HttpRequestLifecycle` and `UseHttp`
shorthand.

The runner executes `before → handle → after`. A failure stops that sequence
and propagates to the caller's error path; a stage named `result` processes
successful output and is not an error handler.

A dispatch Effect run inside a handler or middleware stage, such as a CLI
command inside its invocation, runs as a child event. Its context inherits
parent data but has its own input, result, metadata and store. WebSocket frames
and message deliveries each run one flat event with no parent context. HTTP
instead matches a route and runs one lifecycle from `request` through `response`.
Native writes and acknowledgement remain protected operations after successful
processing cleanup.

`@On(name, { priority })` selects the highest matching priority. At equal
priority, exact names take precedence over patterns, and more specific patterns
win. `prepend` does not resolve ambiguous routes.
`@OnStage(Lifecycle, stage, { priority, prepend })` orders middleware hooks
within that stage, across attachment scopes: larger priorities run first, and
`prepend: true` inserts at the front of its priority group. Use literal arrays
(`as const satisfies EventLifecycle`) so stage names
are checked strictly. Bootstrap matches the lifecycle object by identity, not its
shape or a stage-name string; reuse the same constant in `EventModule` registration.
With default options the existing scope/declaration order is preserved. Use
`EventPriority.LAST` (the lowest finite priority) for a final check and
`EventPriority.FIRST` to run before everything else. Commit, native writes and the final
wire-type guard remain protected boundaries, not bypassable by reordering hooks.

A module registers error events separately from normal events. An error handler is an
ordinary DI service with `handle(context)`; `context.input` is the original error,
`context.cause` is the complete Effect cause and `context.step` identifies the failed
operation. For example:

```ts
import type { EventErrorContext } from "@efkit/events";
import { Module, UseModule } from "@efkit/core";
import { EventModule, OnError } from "@efkit/events";

@OnError(OrderRejected)
class ReportOrderFailure {
  handle(context: EventErrorContext<OrderRejected>) {
    return reportRejection(context.input, context.metadata);
  }
}

@UseModule(EventModule.configure({ handlers: [PlaceOrder], errorHandlers: [ReportOrderFailure] }))
@Module()
class Orders {}
```

A returned HTTP response, including a 404, is a normal result and does not
dispatch an error event. For an escaped failure, the boundary tries the owning
module's `errorHandlers` first, then the root module's if nothing matched.
The first match in each list wins:

- `@OnError(Class)` matches an instance of the class or a failure with that class
  name in `_tag`. `@OnHttpError(404)` matches an HTTP protocol failure with that
  status; `@OnHttpError()` matches any Effect HTTP protocol failure.
- A handler without a matcher matches everything, including thrown strings. List it last.

The root list is the place for app-wide reporting; read the namespace of `context.event.type`
(`com.<app>.<namespace>.<event>`, such as `http` or `messaging`) to tell protocols apart.

Error handlers register only in `errorHandlers`; a class that declares `@OnError` is
rejected in `handlers`. Reporting does not recurse if the error handler fails. Generic dispatch,
WebSocket and messaging propagate the original failure; a failed report retains both
causes. HTTP can instead use a returned `HttpServerResponse` before writing starts.
An unexpected HTTP error before the response starts returns 500 if no error
handler supplies a response. Pure interruptions do not run error handlers.

Every dispatch adds the CloudEvent it executes to its shared `EventContext` as `event`, whatever
brought it in (an HTTP request, a task run, a command, a message). `event.id` is a unique UUID,
`event.time` is the Effect clock's time as RFC 3339, `event.source` is the name of the module
the event belongs to (a received envelope keeps its producer's source),
`event.subject` identifies the registered event, `event.type` is
`<prefix>.<namespace>.<event>` (the prefix is `com.` plus `app.name`), and `event.data` is the
context's `input`. A received envelope keeps its own `id`, `type` and `time`. Set `correlationId`
to link a top-level dispatch to an existing workflow; it becomes `event.correlationid`. A child
dispatch in the same Effect context inherits the parent's correlation (or its `id` if unset) and
defaults `event.causationid` to the parent's `id`:

```ts
import type { EventBus } from "@efkit/events";

function sendWelcomeEmail(bus: EventBus, correlationId: string) {
  return bus.dispatchEffect("email:welcome", { correlationId });
}
```

Pass options as the second argument to `dispatch` or `dispatchEffect`, or the
third argument to `dispatchContextEffect`. IDs are not inferred from HTTP
headers. `context.module` identifies the module that
initializes the context: ordinary dispatch defaults to `EventModule`, HTTP
dispatch uses `HttpModule`, and custom dispatches can provide their module in
the options. A custom dispatch without one has an undefined module; it is not
inferred from the handler owner. HTTP dispatches set `source` to `"http"`.
A new invocation ID and timestamp are created each time an Effect is run,
including repeated or concurrent dispatches.

Capabilities can extend the context and dispatch with a context factory.
Register the handler without `@On` and pass its class as the direct route key:

```ts
import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, EventContext, EventHandler } from "@efkit/events";

interface GetUserInput {
  readonly id: string;
}

interface TenantContext extends EventContext<GetUserInput> {
  readonly tenantId: string;
}

class TenantHandler implements EventHandler<TenantContext, User> {
  handle(context: TenantContext) {
    return findTenantUser(context.tenantId, context.input);
  }
}

function dispatchForTenant(
  bus: EventBus,
  input: GetUserInput,
  tenantId: string,
  module: ModuleClass,
) {
  return bus.dispatchContextEffect<TenantContext>(
    TenantHandler,
    (store) => ({
      input,
      store,
      result: undefined,
      tenantId,
    }),
    { module },
  );
}
```

Register the handler with `EventModule` as usual. The capability must use its
context factory when dispatching: registering a module alone does not extend
contexts created by ordinary `dispatch`. Factories must return an extensible
object; the dispatcher reserves and defines `event` and `module` on that same object.
Before middleware, the handler and after middleware share it. The optional
`payload` may be populated by validation middleware; `input` stays unchanged.
For typed payloads, use `EventContext<Input, Payload>`.

Import the users module from the application composition root.
Handler registrations belong to the module that directly uses `EventModule`;
registering the same handler from different modules is rejected at bootstrap.
Register handlers explicitly in `EventModule` options:

```ts
{
  lifecycle: { before: ["request", "guard"], after: ["filter", "response"] },
  handlers: [GetUserHandler],
}
```

Middleware requires `@Middleware()`. Attach it to a handler with `@UseMiddleware`,
or declare it for a module in the `middleware` option of `EventModule`.
Only marked classes contribute `@OnStage` methods, including inherited bases.
Use method-level `@OnStage` to select phases. Only public instance methods are
accepted. One middleware class can participate
in multiple stages. Stage names follow configured order. Within each before
stage, middleware runs app-wide, module, then handler; within each after stage
the order is handler, module, then app-wide. Within a scope, decorators follow
source order and methods follow declaration order. Entries in the
`events.middleware` list and in a `middleware` option keep array order. Existing
grouped `@UseMiddleware(First, Second)` declarations remain supported on
handlers.

Middleware and routes are validated and constructed during bootstrap, not per
event, and attachment scope does not create a new middleware instance per
dispatch. Replacing a handler or middleware method after bootstrap does not
rewire the running application.
Non-callable middleware stage implementations fail bootstrap with `TypeError`.
A middleware class cannot be declared both in `events.middleware` and on a
module, or in multiple scopes for a handler. Repeated handler-level
registrations retain their existing behavior.
[Middleware scopes and order](./docs/lifecycles.md#middleware-scopes-and-order)
describes how middleware and routes are built and bound.

Handlers may return a direct value, a Promise or an Effect, including a Promise
that resolves to an Effect. Core evaluates returned Effects in the current
lifecycle fiber and scope, not a separate runtime. The resolved success value
becomes `context.result` before after hooks run; after hooks may transform it.
Effect failures reject dispatch and Effect finalizers run on both success and
failure. Resources acquired in the lifecycle scope stay alive through the after stages.

Effect remains optional for application authors:

```ts
handle(context: TenantContext) {
  return this.users.find(context.input.id);
}

// Or, in an Effect-using interface adapter:
handle(context: TenantContext) {
  return Effect.tryPromise(() => this.users.find(context.input.id));
}
```

Provide any Effect-specific services explicitly, or use those already available
in the lifecycle context; Efkit class bindings are not automatically
converted into Effect service tags. Missing services fail normally. The CLI
handler demonstrates the optional Effect form.

`bus.dispatch(event)` returns a Promise. `bus.dispatchEffect(event)` is lazy and
runs in the caller's Effect context, so callers can provide services and interrupt
it. Handler requirements are registered dynamically and are not reflected in
the `dispatchEffect` or `runEffect` TypeScript environment type; callers must
provide them. Both forms participate in shutdown draining. Interruption releases
the event scope and is reported as a failure if shutdown is already draining it.
Promise-based work is only cancellable if that work supports cancellation.
Drain completion promises are allocated only when a drain needs to wait for an
in-flight dispatch; concurrent drains share that dispatch's completion.
Efkit emits lifecycle, stage and event-dispatch spans without recording results
or original errors; a failed span reports a generic failure. Custom
instrumentation and application logs may still contain sensitive details.

Failure rejects dispatch and skips later stages. After hooks are not finalizers.
Each event has exactly one handler. Applications have separate registrations.
Conflicting lifecycle declarations, duplicate stage names, missing method
declarations and unknown stages fail at startup.

EventModule's conventional stop/drain hooks reject new dispatches and wait for
active ones before dependencies are released.

### Execution budgets

Dispatch runs without a budget unless the application sets one. `timeout` opts
one dispatch into an execution budget: any `Duration` input Effect accepts, such as `"20 millis"` or a number
of milliseconds. When the budget runs out, Efkit interrupts the work, waits for
the dispatch's scoped cleanup, and then fails the caller with
`EventTimeoutError` (`event` and the `timeout` in milliseconds). The error
reaches the module's error handlers through the ordinary error path, so
`@OnError(EventTimeoutError)` can match it.

```ts
import type { EventBus } from "@efkit/events";
import { Effect } from "effect";

function* rebuildWithin(bus: EventBus) {
  return yield* bus
    .dispatchEffect("orders:rebuild", { timeout: "1 second" })
    .pipe(
      Effect.catchTag("EventTimeoutError", (error) => Effect.logWarning(`Gave up: ${error.event}`)),
    );
}
```

`@On(event, { timeout })` gives a handler a budget of its own, in the same
input and validated once at decoration. It covers the handler's middleware
stages and its work, and it applies to every dispatch of that handler, including
nested and owned child dispatch. A caller's `timeout` may shorten it, never
extend it: of all the budgets in a nested chain, the shortest wins.

`events.timeout` sets one ceiling for every execution on the application's
EventBus (HTTP requests, CLI commands, outbound client calls, WebSocket frames
and messages, not only `@On` handlers); `@On` and dispatch budgets may only
shorten it; error handlers are not bounded; an invalid value fails bootstrap.

```ts
import { createApplication } from "@efkit/app";

createApplication(AppModule, { events: { timeout: "30 seconds" } });
```

Nested dispatch never extends a budget. A child may pass a shorter `timeout`;
the shorter deadline wins and the caller receives the `EventTimeoutError` of the
dispatch that expired. A longer child `timeout` leaves the parent's deadline in
force, and `Infinity` installs none. A budget that is not a non-negative
duration fails the dispatch before its handler runs.

Cleanup precedes the report: a handler's `onInterrupt`, the scoped finalizers of
middleware stages and request providers acquired by the dispatch have all run
when the caller and its error handlers observe the error. Raw Promise work stops
only if it honors the abort signal of `Effect.tryPromise`. Transports keep their
own connection, idle and stream timeouts; a dispatch budget bounds handler
execution only.

### Lifecycle debug logs

At Debug level, lifecycle stages log their start and outcome with lifecycle and
stage labels. These messages do not record durations, payloads, or results.

## Compiler integration

```ts
import { efkitCompiler } from "@efkit/compiler";
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: "src/main.ts",
  plugins: efkitCompiler({ tsconfig: "tsconfig.json" }),
  deps: { neverBundle: [/^@efkit\/(core|events)(\/|$)/, "effect"] },
  outDir: "dist",
  format: "esm",
  fixedExtension: false,
  sourcemap: true,
});
```

The compiler also works with Rolldown directly. The workspace uses tsdown for
JavaScript builds and retains tsrs for declaration generation.

The compiler recognizes the canonical `serviceKey` export of `@efkit/core`
through import aliases, local re-exports and namespace imports. The plugin must
run before transforms erase types. See
[Class services with `serviceKey`](#class-services-with-servicekey) for the covered
positions and token rules. [Compile-time wiring](./docs/architecture.md#compile-time-wiring)
describes what the analysis covers and emits.

`tsrsTransform()` is available for library tests without service-key analysis.
The packages under `packages/` ship no generated wiring; `@efkit/create` builds
with `efkitCompiler()` and ships it. Consumers do not analyze `node_modules`.

You can select an implementation class from module options at startup and
register it with `module.useLayer({ token, use: implementation })`. Compile
that class with `efkitCompiler()` so its eligible `serviceKey` calls are wired.
The analysis does not depend on which module decorator or registration helper
introduces the class.

### Validate before deployment

Bootstrap validation covers a dependency when its class is planned as a provider,
and the compiler rewrites only the positions listed above. Before deploying,
run **the compiled** application with isolated external resources and CLI mode
enabled. Supply each supported production configuration as needed:

```ts
import { createApplication } from "@efkit/app";
import { Effect } from "effect";
import { AppModule } from "./app.js";

await Effect.runPromise(createApplication(AppModule, { app: { cli: { enable: true } } }));
```

CLI mode skips every `BackgroundWork.start`, so no server, consumer or job
started through it runs. Modules that define `onApplicationExecute` still run
their execute hooks. A missing, inaccessible or cyclic `serviceKey` dependency,
or an unsupported token, fails this check before any start, ready or execute
hook. Calls in positions the compiler does not cover can still fail on first use.

[`@efkit/http`](./packages/http/http/README.md) supplies HTTP contexts and route
decorators over the same event lifecycle. The host chooses a transport such as
[`@efkit/http-uws`](./packages/http/http-uws/README.md).
