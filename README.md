# Efkit

A toolkit for constructing Effect applications, not a separate application
runtime or HTTP platform.

Modules and ordinary classes are composed through decorators and DI. Internally,
services are acquired through Effect Layers and the application is a runnable
Effect. Core supplies module mechanisms and definition metadata. CLI applications, workers and platform
adapters share Effect's dependency, resource and execution model. Core never
owns process exit or starts a default server.

## Documentation

The [documentation site](https://efkit-ts.github.io/efkit/) holds the getting
started tutorials, guides,
[capabilities](https://efkit-ts.github.io/efkit/capabilities/), examples and
the generated [API reference](https://efkit-ts.github.io/efkit/reference/packages/).

## Packages and boundaries

| Package                                                                | Responsibility                                                                          |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [`@efkit/utils`](./packages/utils/README.md)                           | Framework-free typed tokens, decorator composition/reflection and shared types          |
| [`@efkit/core`](https://efkit-ts.github.io/efkit/api/core/)            | Module composition, fixed DI infrastructure, resource/lifecycle mechanisms and metadata |
| [`@efkit/app`](./packages/app/README.md)                               | Scoped Effect application creation, startup/shutdown and the Promise host boundary      |
| [`@efkit/events`](https://efkit-ts.github.io/efkit/api/events/)        | Event handlers, method-stage middleware and event lifecycle definitions                 |
| [`@efkit/retry`](./packages/retry/README.md)                           | Named retry policies for Promise and Effect methods and standalone functions            |
| [`@efkit/rate-limit`](./packages/rate-limit/README.md)                 | Handler-level rate limits backed by Effect's rate limiter                               |
| [`@efkit/cache`](./packages/cache/README.md)                           | Scoped cache-aside policies for Promise and Effect methods                              |
| [`@efkit/cache-redis`](./packages/cache-redis/README.md)               | Redis-backed persistence adapter for cache policies                                     |
| [`@efkit/mikro-orm`](./packages/mikro-orm/README.md)                   | Named MikroORM connections, isolated units of work and repository shorthands            |
| [`@efkit/typeorm`](./packages/typeorm/README.md)                       | Named TypeORM data sources with owned shutdown and a repository shorthand               |
| [`@efkit/drizzle`](./packages/drizzle/README.md)                       | Named Drizzle connections: the host builds each database and Efkit injects it as-is     |
| [`@efkit/schema`](./packages/schema/README.md)                         | Native Effect models, JSON Schema extraction and OpenAPI operation/response metadata    |
| [`@efkit/http`](./packages/http/README.md)                             | Transport-independent HTTP module and class route decorators using event dispatch       |
| [`@efkit/file-storage`](./packages/file-storage/README.md)             | Scoped streaming file storage with a local filesystem implementation                    |
| [`@efkit/health`](./packages/health/README.md)                         | Named service health, liveness, and readiness with one registry per application         |
| [`@efkit/rpc-grpc`](./packages/rpc-grpc/README.md)                     | Code-first unary and client-streaming gRPC handlers and protobuf export                 |
| [`@efkit/cli`](./packages/cli/README.md)                               | Decorated commands with schema-backed flags and scoped event dispatch                   |
| [`@efkit/messaging-ws`](./packages/messaging-ws/README.md)             | Native WebSocket connection handlers over Effect HTTP and sockets                       |
| [`@efkit/client`](./packages/client/README.md)                         | Explicit injectable outbound facades                                                    |
| [`@efkit/client-fetch`](./packages/client-fetch/README.md)             | Outbound HTTP client: Effect `HttpClient` over fetch, typed by an OpenAPI spec          |
| [`@efkit/client-grpc`](./packages/client-grpc/README.md)               | Outbound unary gRPC client over grpc-js, with abort control                             |
| [`@efkit/client-kafka`](./packages/client-kafka/README.md)             | Kafka publishing, with no consumer                                                      |
| [`@efkit/rpc`](./packages/rpc/README.md)                               | Role-specific RPC registration and schema inspection                                    |
| [`@efkit/rpc-trpc`](./packages/rpc-trpc/README.md)                     | Official tRPC query/mutation server                                                     |
| [`@efkit/graphql`](./packages/graphql/README.md)                       | GraphQL operations over the RPC lifecycle                                               |
| [`@efkit/graphql-yoga`](./packages/graphql-yoga/README.md)             | GraphQL Yoga server adapter                                                             |
| [`@efkit/graphql-apollo`](./packages/graphql-apollo/README.md)         | Apollo Server adapter                                                                   |
| [`@efkit/messaging-socketio`](./packages/messaging-socketio/README.md) | Socket.IO consumers                                                                     |
| [`@efkit/messaging`](./packages/messaging/README.md)                   | Transport-neutral messaging clients and EventModule dispatch                            |
| [`@efkit/messaging-kafka`](./packages/messaging-kafka/README.md)       | KafkaJS producer and consumer adapter for messaging                                     |
| [`@efkit/tasks`](./packages/tasks/README.md)                           | Typed background tasks and cron schedules on the event lifecycle                        |
| [`@efkit/tasks-bullmq`](./packages/tasks-bullmq/README.md)             | BullMQ adapter that persists tasks and schedules in Redis                               |
| [`@efkit/tasks-agenda`](./packages/tasks-agenda/README.md)             | Agenda adapter that persists tasks and schedules in an application-supplied backend     |
| [`@efkit/logger`](./packages/logger/README.md)                         | Backend-independent Effect logger Layers and module/decorator composition               |
| [`@efkit/logger-pino`](./packages/logger-pino/README.md)               | Pino adapter for Effect logging                                                         |
| [`@efkit/logger-consola`](./packages/logger-consola/README.md)         | Consola adapter for Effect logging                                                      |
| [`@efkit/schema-cli`](./packages/schema-cli/README.md)                 | Headless schema generation command                                                      |
| [`@efkit/create`](./apps/efkit/README.md)                              | Scaffolding and client type generation application                                      |
| [`@efkit/http-uws`](./packages/http-uws/README.md)                     | Experimental scoped uWebSockets.js transport for Effect HTTP                            |
| [`@efkit/compiler`](https://efkit-ts.github.io/efkit/api/compiler/)    | tsrs `serviceKey` analysis, generated facts and TypeScript emission                     |
| [`@efkit/oxlint-plugin`](./packages/oxlint-plugin/README.md)           | Export structure and clean-architecture boundary enforcement                            |
| [`@efkit/config`](./packages/config/README.md)                         | Dev-only shared TypeScript and Oxlint app/module/tooling profiles                       |
| [`@efkit/benchmark`](./apps/benchmark/README.md)                       | Private development benchmarks for framework and transport critical paths               |

Repository architecture, dependency restrictions and contribution rules live in
[AGENTS.md](./AGENTS.md), with scoped [package guidelines](./packages/AGENTS.md)
and [application example guidelines](./apps/AGENTS.md).

For source orientation, start with the [architecture](./docs/ARCHITECTURE.md),
the [package reference](./docs/PACKAGES.md) and the
[agent guide](./docs/AGENT-GUIDE.md). Planned feature work is in the
[roadmap](./docs/ROADMAP.md).

For the function calls and middleware stages behind each transport, see the
[HTTP, WebSocket, and messaging lifecycle diagrams](./docs/request-lifecycles.md).

See [the plugin policy](./packages/oxlint-plugin/README.md) and
[shared configuration](./packages/config/README.md).

## Development

Workspace builds require Node.js 24.11+ (24.x) or 26+ and pnpm 12.23.0.

```sh
pnpm install
pnpm check
pnpm benchmark
pnpm example:cli Ada
```

See the [benchmark guide](./apps/benchmark/README.md) for the dispatch workloads
and the [benchmark report](./apps/benchmark/REPORT.md) for measured results.

For an HTTP application with service keys and signal-aware shutdown, run
`pnpm example:uws` and see the [uWebSockets.js example](./apps/example-uws/README.md).

The CLI logs `Hello, Ada!` through Pino with pretty output, then shuts down. Its
[greeting module](./apps/example-cli/src/modules/greeting/greeting.module.ts)
constructs a real Effect service Layer from the settings the module owns. The
[app module](./apps/example-cli/src/app.ts) imports the greeting module, and the
[entrypoint](./apps/example-cli/src/main.ts) composes and runs the scoped application.

Tools: Effect tsgo, tsrs, Rolldown, type-aware Oxlint, Oxfmt and Vitest.
`pnpm knip` reports unused files, exports and dependencies, and `pnpm deps`
checks that imports keep the package layering. Both run in `pnpm check`.
Effect is pinned to 4.2.0.
Efkit libraries use standard decorators lowered by tsrs and do not require
`reflect-metadata`. A host using an important third-party library may need to
initialize that library's own reflection dependency separately.

TypeScript consumers can extend `@efkit/config/ts-config.json`,
`@efkit/config/ts-config.module.json` or `@efkit/config/ts-config.app.json`.
Compiler/linter packages use `@efkit/config/ts-config.tooling.json`.
Oxlint exports include `@efkit/config/oxlint` and `/oxlint/app`, `/oxlint/module`,
`/oxlint/tooling`. JSON/config assets require no build.

### Effect tooling and local skill

- `pnpm typecheck` runs the Effect-aware native TypeScript 7.1 compiler through
  `effect-tsgo tsc --noEmit`. TypeScript and Effect errors block the check;
  Effect warnings remain visible but advisory. Suggestion-level diagnostics
  remain available in the editor rather than flooding CLI output.
  The workspace allowlists specific unstable Effect modules and exports it
  relies on; other unstable APIs continue to produce warnings. Local diagnostic
  directives retain existing untagged errors and arbitrary thrown values at
  interop boundaries rather than changing failure types or identity.
- `pnpm lint` retains the Efkit architecture plugin and enables Oxlint's
  type-aware engine through `oxlint-tsgolint`.
- tsrs still owns service-key analysis, standard decorator lowering and
  declaration emission. Rolldown/Vitest continue using the existing compiler
  plugins.
- `@effect/vitest` provides scoped Effect tests and a virtual clock for native
  Effect behavior. Use `it.live` or ordinary Vitest tests when real time, host
  boundaries or Promise behavior are part of the test.

`@effect/tsgo`, TypeScript, Oxlint and `oxlint-tsgolint` are pinned to a supported
combination. The wrappers run packaged Effect binaries without rewriting
`node_modules` or the shared pnpm store. The plugin configuration key is
`@effect/language-service`.

Root `effect` is installed at the same 4.2.0 pin as the runtime packages so agents
can read `node_modules/effect/AGENTS.md` and the matching source. Follow the
[repository guidance](./AGENTS.md#learning-more-about-effect) before writing
Effect code. To use the official [Effect skill](https://github.com/Effect-TS/skills)
and the other agent skills locally, install them from
[skills-lock.json](./skills-lock.json):

```sh
DISABLE_TELEMETRY=1 DO_NOT_TRACK=1 pnpm dlx skills experimental_install \
  --agent github-copilot --frozen-lockfile
```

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

A module may define `onApplicationExecute(config, context)`. The app calls it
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
@Module()
@UseLayer(OrderRepo) // private to Orders
@UseModule(Child)
class Orders {}

@Module()
class Child {
  onStartupStart(_config: unknown, context: ApplicationContext) {
    context.get(OrderRepo); // throws: Child cannot access provider
  }
}
```

Mark `Orders` itself with `@Module({ visibility: "global" })` to share it
application-wide when imported. A capability that needs a class from the importing module receives
it through that module's registration. `EventModule.configure({ handlers:
[CreateOrder] })` makes `CreateOrder` build in `Orders`' scope, so it can inject
`OrderRepo`, while `EventModule` receives that instance and nothing else from
`Orders`. In a capability's init hook:

```ts
for (const registration of config.registrations) {
  for (const handler of registration.options?.handlers ?? []) {
    context.useLayer(handler, registration); // owned by registration.owner
  }
}
```

`registration` must be one of the calling module's own `config.registrations`.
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

`@Module({ visibility: "global" })` grants app-wide visibility. A global module
keeps its own registration options and application settings like any other module.

All built-in app-service bindings are fixed, including SettingsService, logging,
DIContainer, ModuleInfo, lifecycle and metadata. LoggingService alone exposes
`swapProvider` for controlled sink changes behind Effect logging. The logger
module and shorthand decorator reuse this operation.

Startup is configure/moduleInit/moduleStart/moduleReady; shutdown is
moduleStop/moduleDrain/moduleDispose/closed. Modules can implement the matching
`ModuleLifecycle` hooks receive `(config, context)`; disposal takes no arguments.
Dependencies initialize first; stop/drain reverse module order. Cleanup attempts
all hooks/finalizers and preserves startup/cleanup failures. Resource lifetime
and interruption are owned by Effect.

Capability startup logs report useful configuration summaries without raw
settings: HTTP route counts and enabled features, event handler and CLI command
counts at debug level, and the number of messaging consumers at info level.

Advanced hosts can still use `createModuleApplication` for explicitly scoped
acquisition, `applicationLayer` for Layer composition, and `createProgram` for
direct Effect programs. Promise adapters remain at `@efkit/app/host`.
The runner stays at the platform/host boundary; core owns no server or exit policy.

See [application contracts](./packages/app/README.md) and
[custom logger composition](./packages/logger/README.md). The optional
[uWebSockets.js adapter](./packages/http-uws/README.md) implements Effect HTTP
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
`GatewayService` exists.

Resolution happens in three steps:

1. **Compile time.** `@efkit/compiler` records each class's direct `serviceKey` tokens as
   an immutable class fact and rewrites each call to `serviceKey(Token, this)`.
2. **Bootstrap.** When Efkit constructs the class, it adds those tokens to the provider's
   dependencies. The provider planner validates them in the owning module (missing,
   inaccessible, cyclic) before readiness, orders acquisition and binds each value to the
   new instance once.
3. **Runtime.** `yield*` returns the bound value synchronously. Nothing reaches the
   Effect driver and nothing is allocated per call. Handlers that do not use
   `serviceKey` cost what they cost today.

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

[`@efkit/schema`](./packages/schema/README.md) uses native Effect schema-backed
models as the single source for types, decoding and JSON Schema extraction.
Handler operation/response declarations feed the OpenAPI generator in
[`@efkit/schema-cli`](./packages/schema-cli/README.md).
[`@Payload`](./packages/http/README.md#payload-schemas) from `@efkit/schema/http` maps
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

| Package               | Constant                         | ID                         | Attached when                                   |
| --------------------- | -------------------------------- | -------------------------- | ----------------------------------------------- |
| `@efkit/http`         | `HttpMiddlewareId.payload`       | `efkit.http.payload`       | HTTP `@Payload`                                 |
| `@efkit/http`         | `HttpMiddlewareId.response`      | `efkit.http.response`      | `UseHttp`, unless `responseValidation` is false |
| `@efkit/cli`          | `CliMiddlewareId.payload`        | `efkit.cli.payload`        | CLI `@Payload`                                  |
| `@efkit/rpc-grpc`     | `GrpcMiddlewareId.payload`       | `efkit.grpc.payload`       | gRPC `@Payload`                                 |
| `@efkit/messaging-ws` | `WsMiddlewareId.envelope`        | `efkit.ws.envelope`        | `UseWS` with an envelope                        |
| `@efkit/messaging`    | `MessagingMiddlewareId.envelope` | `efkit.messaging.envelope` | `UseMessaging` with an envelope                 |

These IDs identify decorator-created attachments. For opt-in CSRF, pass
`HttpMiddlewareId.csrf` when [attaching the guard](./packages/http/README.md#csrf-protection).
The longhand HTTP fallback without `UseHttp` creates its
response check directly and is not an attachment. Replacing the response hook
does not disable HTTP boundary or transport response validation.

## Definition metadata

Decorators attach typed declarations to their class or method targets through
core's metadata helpers. Importing a class does not enroll it in a global
registry or make it a service. Capabilities define and interpret their own
metadata categories during the application's configure stage.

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

The implementation of generic decorator composition and target resolution lives
in `@efkit/utils`; core re-exports module-facing conveniences. Set/GetMetadata
stay in core because they operate on its declaration storage. Symbol-backed injection and
metadata keys share `createToken<T>` from utils, also re-exported by core:

```ts
import { createToken } from "@efkit/utils";

const GreetingName = createToken<string>("GreetingName");
```

Module authors can instead import `createToken` from core/contracts without
adding an app or direct utils dependency.

`set` rejects duplicate definitions. `add` records repeatable declarations in
order. `snapshot` gives an application a read-only view of the registrations present
at creation. Later registrations do not change that view. Payloads are treated as
immutable declarations, not deep-cloned; externally owned resource values retain
their identity.
Forks and snapshots share registration records. A write copies a shared record
before changing it; subsequent writes reuse the registry's private copy.
Repeatable additions are recorded incrementally. Their ordered, frozen arrays
are materialized on reading and reused until the next addition.
Module configuration receives that view as `graph.metadata`.

`@efkit/app` also provides an injectable `MetadataRegistry` per application.
It reads class-local declarations through a revision snapshot captured at
application creation, without enumerating imported classes. Writes to that
registry remain application-local. Class declarations retain their own revision
history, so later decorator calls do not change an earlier application's view.
Payloads themselves are not deep-copied. The composition graph uses its own
snapshot, so later registry changes do not reconfigure modules, providers,
middleware or events.

The compiler emits immutable service-dependency facts on classes, not service
registrations. Runtime module contributions decide which classes become services.

The registry stores declarations and factories, never resolved application service
instances. Scoped Effect acquisition resolves services once, and the runtime
retains committed bindings within one application.
Only modules reachable from the selected root's declarations participate.
The registry does not implicitly include every loaded class.

### Capability decorators

`createDecorator` from `@efkit/core/extension` builds a module decorator from a static part and
options. The static part (`handlers`, routes, a name) is read at decoration. The options are a
value or a generator and resolve when the provider acquires; `decorate` receives them as a `Lazy`,
and `yield* options` inside a provider factory gives the checked value.

```ts
import { UseLayer, serviceKey } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";

export const UseRetry = createDecorator<RetryOptions, { readonly name: string | symbol }>({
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

@UseRetry({ name: "payments" }, { times: 3 })
@UseRetry({ name: "search" }, function* () {
  return { times: (yield* serviceKey(Settings)).retry };
})
```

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
Grouped `@UseModule(ProviderModule.configure({ provide: [...] }))`
registrations remain supported and are validated together with shorthand
providers.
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
visibility applies to native services as well as class bindings. Native Layers acquire before
ordinary providers, share one application memo map, and own resources through
Effect scopes. Reusing the same Layer shares its acquisition; competing Layer
definitions for the same service fail explicitly. Fixed infrastructure cannot
be replaced through a native Layer.

A handler or middleware method reads an Effect-key provider or a native Layer
service with `yield* Key`. Each dispatch runs in the Effect context of the
module that owns the handler: the context gains the Effect-key providers and
native Layer services that module can see and loses the managed keys it cannot,
so one module's private service never reaches another module's handler through a
nested dispatch. A value the caller provided for a key the owner can read wins
over the owner's. Modules that see no such service dispatch without projection.

Compose a native Layer's own dependencies using Effect's `Layer.provide` or
provide them at the host boundary. Output service keys are checked after native
acquisition, before ordinary provider acquisition. Arbitrary Layer outputs
cannot be discovered by running static configuration.

Native programs can use `Context.Service`, `Effect.provide`, `Effect.log*`,
configuration APIs and scoped resources directly. The ordinary class services
are optional boundary adapters, not mandatory replacements for Effect APIs.

### Compatibility and vocabulary

The preferred and compatibility names are available together:

| Preferred API                                   | Compatibility name                      |
| ----------------------------------------------- | --------------------------------------- |
| `SettingsService`                               | `ConfigService`                         |
| `ModuleInfo`                                    | `ModuleContext`                         |
| `ApplicationHookContext`                        | `ApplicationContext`                    |
| `LifecycleState`                                | `LifecycleStore`                        |
| `EventDispatcher`                               | `EventBus`                              |
| `DispatchState`                                 | `EventStore`                            |
| `createModuleCoordinator` / `ModuleCoordinator` | `createModuleRuntime` / `ModuleRuntime` |

`SettingsService` reads caller-supplied settings. `EventDispatcher` dispatches
to one handler. Lifecycle stages are ordered application policies.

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

Requirements must refer to accessible registered module classes; they do not
register or import modules. Use `deps: () => [ModuleB]` when references need
to be lazy. Bootstrap validates requirements and module cycles before acquisition,
validates provider cycles and visibility as providers are acquired, and initializes
requirements first.
Each module class is instantiated once per application, even when several modules
import it or it is also global. Its hooks receive every registration and can
reject conflicting options; imports do not create isolated instances.
The host's `app.get` remains a privileged application-wide lookup; injected
providers, lifecycle-hook lookups and `DIContainer` resolution are scoped to
their owning modules.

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
identity gives. [The app README](./packages/app/README.md#application-settings)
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
[The gRPC example](./apps/example-grpc/README.md) does this for `GRPC_PORT`.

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

`DIContainer` is a fixed app service available by default. `ProviderModule`
collects grouped declarations; `@UseLayer` records providers directly.
Dynamic providers are singletons.
The container can be injected into modules and services:

```ts
import { DIContainer, MetadataRegistry, ProviderModule, UseModule, serviceKey } from "@efkit/core";
import { Effect } from "effect";

@UseModule(ProviderModule)
@Module()
class AppModule {
  onStartupStart() {
    return Effect.gen(function* () {
      const container = yield* serviceKey(DIContainer);
      const registry = yield* serviceKey(MetadataRegistry);
      yield* container.register({ token: Settings, use: settings });
      const value = yield* container.resolve(Settings);
      // Use value or the application-local registry.
    });
  }
}
```

`register` and `resolve` return Effects. Dynamic providers use the same binding,
dependency validation, singleton and disposal rules as bootstrap providers, and
are owned by the registering module. Each module receives its own scoped
container view; the host can also inspect registered services through `app.get`.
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
`DIContainer.resolve(Token)`, which returns an Effect. `app.get(Token)` and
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
context factory. The native runner wires hook order, result capture, lifecycle
services, logging and tracing definitions once. Bound functions pass the invocation
context directly, without resolving an invocation service for each hook. Each
nonempty or observed stage enters one combined lifecycle/logging/span/stack-frame
context and restores the caller afterward. Empty stages are elided only when
debug logs are filtered and no tracing backend observes them; enabling either
retains the declared diagnostics. These settings are checked for each execution.
Span bindings overlay only the supplied keys onto the inherited context rather
than bulk-merging its entire service map for each span. Caller services and
acquisition-time finalizer contexts remain intact.
Executing the prepared program still creates a fresh
context, store and scope in the caller's fiber. Returned handler Effects and
generators are evaluated anew, never cached.

Startup and shutdown have distinct stores, while sharing application services.
Events receive the same core isolation mechanism. `EventContext<T>` adds the
original `input`, dispatch `metadata`, and optional validated `payload` to the
core context.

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

Effect Context is fiber-local, not automatically ambient in arbitrary JavaScript
Promise continuations. Async application helpers receive the context or store
explicitly.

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
  authorize(context: EventContext<GetUser>) {
    context.store.set(CurrentUser, authorize(context.input));
  }

  @OnStage(UserLifecycle, "filter")
  filter(context: EventContext<GetUser>) {
    context.result = filterPersonalInfo(context.result);
  }
}
```

Handlers use `@On(Event)` and `handle(context)`. `@UseMiddleware` applies to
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
class that carries `@UseMiddleware` fails at bootstrap:

In addition to event classes and symbols, `@On("text")` matches a string,
`@On({ eventName: "name" })` matches an object property, and
`@On((value) => ...)` accepts a synchronous boolean predicate over `unknown`.
Use `@On({ filter: predicate })` for regular functions. `EventBus.dispatch`
and `dispatchEffect` fail if no handler or multiple handlers match. They do not
decode input; capabilities such as [`@efkit/messaging-ws`](./packages/messaging-ws/README.md)
decode messages before matching.

```ts
@Module()
@UseEvents({
  lifecycle: UserLifecycle,
  handlers: [GetUserHandler],
  middleware: [Authorization],
})
class UsersModule {}

@On(GetUser)
@UseMiddleware(HandlerMiddleware)
class GetUserHandler implements EventHandler<GetUser, User> {
  handle(context: EventContext<GetUser>) {
    return findUser(context.input);
  }
}
```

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

Events can nest. WebSocket frames and message deliveries dispatch child events
using the same scoped runner. Child contexts inherit parent data but have fresh
input, result, metadata, and stores. HTTP instead matches a route and runs one
lifecycle from `request` through `response`. Native writes and acknowledgement
remain protected operations after successful processing cleanup.

`@On(eventOrFilter, { priority, prepend })` controls filter order; larger priority
values run first. `prepend: true` inserts at the beginning of that priority's
registrations. One handler wins at the highest matching priority; ties that both
match remain errors. Class-key direct dispatch remains an exact event binding.
`@OnStage(Lifecycle, stage, { priority, prepend })` provides the same ordering for
middleware hooks within that lifecycle and stage, across attachment scopes, without
changing stage order. Use literal arrays (`as const satisfies EventLifecycle`) so stage names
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
@On((error) => error instanceof OrderRejected)
class ReportOrderFailure {
  handle(context: EventErrorContext<OrderRejected>) {
    return reportRejection(context.input, context.metadata);
  }
}

@UseModule(EventModule.configure({ handlers: [PlaceOrder], errorHandlers: [ReportOrderFailure] }))
@Module()
class Orders {}
```

A returned error response is a controlled outcome: it does not dispatch an error event.
For an escaped failure, the boundary runs the first handler in the owning module's
`errorHandlers` whose matcher accepts it, then in the root module's. Order is priority,
left to right:

- `@On(predicate)`, `@OnHttpError(404)`, `@OnHttpError()` (any Effect HTTP error) and
  `@OnError(Class)` (an `instanceof` or `_tag` match) are matchers. A string or an object with
  just a `message` property does **not** match `@OnError`.
- A handler without a matcher matches everything, including thrown strings. List it last.

The root list is the place for app-wide reporting; read `context.metadata.source` to tell
protocols apart.

Error handlers register only in `errorHandlers`; a class that declares `@OnError` is
rejected in `handlers`. Reporting does not recurse if the error handler fails. Generic dispatch,
WebSocket and messaging propagate the original failure; a failed report retains both
causes. HTTP can instead use a returned `HttpServerResponse` before writing starts.
**An uncaught unexpected HTTP error returns 500** without exposing the exception to the
client. Pure interruptions do not run error handlers.

Every dispatch adds immutable `metadata` to its shared `EventContext`:
`invocationId` is a unique UUID, `timestamp` is the Effect clock's Unix time in
milliseconds, and `eventName` identifies the registered event (symbols use their
string representation). Optional `correlationId` links a workflow and optional
`causationId` identifies the invocation that directly triggered this one. Like
`source`, they are `undefined` unless supplied as dispatch options:

```ts
import type { EventBus, EventContext } from "@efkit/events";

function sendEmail(bus: EventBus, context: EventContext) {
  return bus.dispatchEffect(new SendEmail(), {
    correlationId: context.metadata.correlationId,
    causationId: context.metadata.invocationId,
  });
}
```

Pass options as the second argument to `dispatch` or `dispatchEffect`, or the
third argument to `dispatchContextEffect`. IDs are not automatically propagated
or inferred from HTTP headers. `metadata.module` identifies the module that
initializes the context: ordinary dispatch defaults to `EventModule`, HTTP
dispatch uses `HttpModule`, and custom dispatches can provide their module in
the options. A custom dispatch without one has an undefined module; it is not
inferred from the handler owner. HTTP dispatches set `source` to `"http"`.
A new invocation ID and timestamp are created each time an Effect is run,
including repeated or concurrent dispatches.

Capabilities can extend the context and dispatch with a context factory:

```ts
import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, EventContext, EventHandler } from "@efkit/events";
import { On } from "@efkit/events";

interface TenantContext extends EventContext<GetUser> {
  readonly tenantId: string;
}

@On(GetUser)
class TenantHandler implements EventHandler<TenantContext, User> {
  handle(context: TenantContext) {
    return findTenantUser(context.tenantId, context.input);
  }
}

function dispatchForTenant(bus: EventBus, event: GetUser, tenantId: string, module: ModuleClass) {
  return bus.dispatchContextEffect<TenantContext>(
    GetUser,
    (store) => ({
      input: event,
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
object; the dispatcher reserves and defines `metadata` on that same object.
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
event. App-wide and module stage selections are reused across handlers. Bound hook
wrappers are shared only for the same instance and function; attachment scope
does not create a new middleware instance per dispatch.
Handler methods are also bound to their service instances at bootstrap. Each
route holds a compiled lifecycle execution, so dispatch does not resolve handler
methods or rebuild stage/hook orchestration. Replacing a handler or middleware
method after bootstrap does not rewire the running application.
Message matcher functions are prepared once; predicate results are still
evaluated for every event, so changing application state is not cached.
Non-callable middleware stage implementations fail bootstrap with `TypeError`.
A middleware class cannot be declared both in `events.middleware` and on a
module, or in multiple scopes for a handler. Repeated handler-level
registrations retain their existing behavior.

Handlers may return a direct value, a Promise or an Effect, including a Promise
that resolves to an Effect. Core evaluates returned Effects in the current
lifecycle fiber and scope, not a separate runtime. The resolved success value
becomes `context.result` before after hooks run; after hooks may transform it.
Effect failures reject dispatch and Effect finalizers run on both success and
failure. Resources acquired in the lifecycle scope stay alive through the after stages.

Effect remains optional for application authors:

```ts
handle(context: EventContext<GetUser>) {
  return this.users.find(context.input.id);
}

// Or, in an Effect-using interface adapter:
handle(context: EventContext<GetUser>) {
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

The compiler analyzes project class declarations independently of decorators,
module imports and provider configuration. It recognizes the canonical `serviceKey` export of `@efkit/core` by
symbol, through import aliases, local re-exports and namespace imports, and records
the direct tokens of each class's instance methods as an immutable class fact while
rewriting covered calls to pass their receiver. See
[Class services with `serviceKey`](#class-services-with-servicekey) for the covered
positions and token rules. tsrs then lowers TypeScript/decorators; the plugin
must run before transforms erase types.

`tsrsTransform()` is available for library tests without service-key analysis.
Published packages ship generated wiring; consumers do not analyze `node_modules`.
Runtime-selected classes work when their defining source has been compiled.
New capability modules, decorator wrappers and registration helpers require no
compiler changes.

### Validate before deployment

Bootstrap validation covers a dependency when its class is planned as a provider,
and the compiler rewrites only the positions listed above. Before deploying,
bootstrap and shut down **the compiled** application once for every supported
production configuration, with isolated external resources:

```ts
import { bootstrap } from "@efkit/app/host";
import { AppModule } from "./app.js";
import { config } from "./config/production.js";

const app = await bootstrap(AppModule, { config });
await app.shutdown();
```

`bootstrap` runs startup and stops before `onApplicationExecute`, so no business
dispatch or server work runs. A missing, inaccessible or cyclic `serviceKey`
dependency, or an unsupported token, fails this check before any start, ready or
execute hook. Calls in positions the compiler does not cover can still fail on
first use.

## Effect hosts

`@efkit/app/effect` provides `application(root, options)` as an alias of the
complete `createApplication` Effect program.
Host completion, failure or interruption triggers application shutdown.
`createApplication` is the complete Effect program; `createModuleApplication`
is the advanced scoped acquisition API. Ordinary module/service code may stay
synchronous or Promise-based.

[`@efkit/http`](./packages/http/README.md) supplies HTTP contexts and route
decorators over the same event lifecycle. The host chooses a transport such as
[`@efkit/http-uws`](./packages/http-uws/README.md).
