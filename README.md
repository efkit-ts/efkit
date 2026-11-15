# Effex

A TypeScript application development toolkit, not an HTTP platform.

Core supplies module composition, DI, metadata and isolated lifecycle execution.
`@effex/app` hosts an application on those mechanisms; modules do not import the
app host. CLI applications, workers and future HTTP adapters use the same
foundation. Core never owns process exit or starts a default server.

## Packages and boundaries

| Package                | Responsibility                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| `@effex/utils`         | Framework-free typed tokens, decorator composition/reflection and shared types               |
| `@effex/core`          | Module definitions/defaults, metadata, DI, resource scopes and isolated lifecycle mechanisms |
| `@effex/app`           | Application creation/state, startup/shutdown orchestration and host integration              |
| `@effex/events`        | Event handlers, method-stage middleware and event lifecycle definitions                      |
| `@effex/compiler`      | tsrs constructor analysis, generated factories and TypeScript emission                       |
| `@effex/oxlint-plugin` | Export structure and clean-architecture boundary enforcement                                 |
| `@effex/config`        | Dev-only shared TypeScript and Oxlint app/module/tooling profiles                            |

Repository architecture, dependency restrictions and contribution rules live in
[AGENTS.md](./AGENTS.md), with scoped [package guidelines](./packages/AGENTS.md)
and [application example guidelines](./examples/AGENTS.md).

See [the plugin policy](./packages/oxlint-plugin/README.md) and
[shared configuration](./packages/config/README.md).

## Development

Requires Node.js 24+ and pnpm 10.30.3.

```sh
pnpm install
pnpm check
pnpm example:cli Ada
```

The CLI prints `Hello, Ada!`, then shuts down. Its
[greeting module](./examples/cli/src/modules/greeting/greeting.module.ts)
declares providers and events through `@UseModule`. The
[app module](./examples/cli/src/app.ts) imports the greeting module, and the
[entrypoint](./examples/cli/src/main.ts) creates, starts and uses the application.

Tools: tsrs, Rolldown, Oxlint, Oxfmt and Vitest. Effect is pinned to 4.1.4.
Standard decorators are lowered by tsrs; no legacy decorators or
`reflect-metadata` are required.

TypeScript consumers can extend `@effex/config/ts-config.json`,
`@effex/config/ts-config.module.json` or `@effex/config/ts-config.app.json`.
Compiler/linter packages use `@effex/config/ts-config.tooling.json`.
Oxlint exports include `@effex/config/oxlint` and `/oxlint/app`, `/oxlint/module`,
`/oxlint/tooling`. JSON/config assets require no build.

## Application lifecycle

```ts
import { createApplication } from "@effex/app";

const app = createApplication(ApplicationModule, {
  config: { environment: "development" },
  module: { url: "local" },
});

await app.start();
try {
  await app.get(GenerateReport).run();
} finally {
  await app.shutdown();
}
```

`createApplication` snapshots metadata but acquires no resources. Its options only
accept `config` for application-level values and `module` for the selected root's
`static configure` contract. The root module above must declare a configuration
shape accepting `url`; the `module` field is inferred from that contract and is
unavailable for roots without one.

Declare imports with `@UseModule`, never an application `modules` list. Root
configuration is passed only to that root's `configure` method, not to its imported
modules. Their options belong to their `@UseModule` declarations. App-level
`config` remains available to lifecycle hooks through `ApplicationContext.config`.
Unknown application options and legacy module lists are rejected explicitly.
`bootstrap` and the Effect integration accept the same typed option scopes.

Startup phases are `configure`, `init`, `start`, `ready`. Configuration collects
and validates the whole graph before provider acquisition. Dependencies initialize
before dependents. Initialization acquires providers and invokes module `init`
methods; activation and readiness follow.

Shutdown phases are `stop`, `drain`, `dispose`, `closed`. Module stop/drain hooks
run in reverse dependency order. Disposal uses the application Effect scope, with
dependents released before dependencies. Every shutdown hook and finalizer is
attempted; one failure is preserved and multiple failures are aggregated.
Partially completed startup also stops/drains initialized modules and closes the
resource scope before rejecting.

Concurrent starts share the same Promise. Shutdown is idempotent, including its
failure result. Applications cannot restart after shutdown. `get` requires a
running application; lifecycle hooks use their supplied context to access services.

For compatibility, `await bootstrap(Module, options)` still creates and starts
the application. Both host functions now live in `@effex/app`; native scoped
hosting moved from `@effex/core/effect` to `@effex/app/effect`. Core deliberately
does not re-export app APIs, because that would invert the package dependency.
New applications can use explicit `createApplication` / `start`.

### Conventional module hooks

```ts
import type { ApplicationContext } from "@effex/core";

class PersistenceModule {
  static configure(options: readonly PersistenceOptions[], graph: ModuleGraph) {
    return { provide: buildProviders(options) };
  }

  async init(context: ApplicationContext) {}
  async start(context: ApplicationContext) {}
  async ready(context: ApplicationContext) {}
  async stop(context: ApplicationContext) {}
  async drain(context: ApplicationContext) {}
  async dispose() {}
}
```

Modules are ordinary classes: passing a root to the application or importing a
class with `@UseModule` makes it a module. Use `@Module({ deps: [...] })` only
when declaring module requirements; the decorator is not required otherwise.
All methods are optional. `configure` is static definition-time contribution,
not an instance hook; it must not acquire resources. Module instances are
DI-managed singletons. `init` participates in initialization after dependencies
exist; it is pre-start, not before DI exists.
Hooks and `dispose` may return a value, a Promise, an Effect, or a Promise
resolving to an Effect. Returned Effects run in the current lifecycle scope.
Resources acquired by startup hooks are released when startup's lifecycle ends;
use a scoped provider for resources needed throughout the application.
The `application` Effect adapter hosts the Promise-based app lifecycle; caller
Effect services are not propagated into app hooks and must be provided explicitly.

`dispose` is registered as an Effect finalizer as soon as the module is acquired,
so even a partially failing `init` is cleaned up. An explicit provider `dispose`
callback takes precedence. Externally owned `useValue` bindings are not disposed.
Resources that outlive startup belong to the application scope, not startup's
temporary lifecycle store.

Core also supports custom hosts without app:

```ts
import { createModuleRuntime } from "@effex/core/runtime";
import { metadata } from "@effex/core/extension";

const runtime = createModuleRuntime();
const definition = runtime.composer.compose(MyModule, metadata.snapshot());
const services = await runtime.resources.open(definition);
try {
  // Use module services, or run lifecycle definitions with runtime.lifecycle.
} finally {
  await services.close();
}
```

The built-in resource runtime also offers `openEffect(definition)` for native
Effect composition. Its returned services still require an explicit `close()`;
custom resource runtimes can continue implementing only `open`.

Core indexes module imports, parent relationships and provider bindings rather
than rescanning the full graph during composition and service resolution.
Shared visibility still intersects every import path, and dynamic registrations
still validate dependencies before committing a provider.
Provider visibility checks intersect the smaller of the visible-module and
provider-owner sets.
Providers are acquired sequentially in dependency order without rebuilding a
merged layer graph. Synchronous acquisition avoids Promise scheduling, and
service resolution reads committed bindings directly.

Default provider bindings and the lifecycle runner are assembled by core.
Application startup/readiness/shutdown policies are supplied by app, not by
modules or the generic module runtime.

## Definition metadata

Decorators and compiler-generated wiring write into core's typed `MetadataRegistry`.
Capabilities define and interpret their own metadata categories.

```ts
import { metadata } from "@effex/core/extension";
import type { MetadataKey } from "@effex/core/extension";

const Description: MetadataKey<string> = Symbol("capability:description");
metadata.set(Description, MyModule, "example");
```

For custom decorators, use the helpers from `@effex/core` or
`@effex/core/extension`:

```ts
import { SetMetadata, GetMetadata, applyDecorators } from "@effex/core";
import type { MetadataKey } from "@effex/core";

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

The implementation of generic decorator composition and target resolution lives
in `@effex/utils`; core re-exports module-facing conveniences. Set/GetMetadata
stay in core because they operate on its registry. Symbol-backed injection and
metadata keys share `createToken<T>` from utils, also re-exported by core:

```ts
import { createToken } from "@effex/utils";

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

`@effex/app` also provides an injectable `MetadataRegistry` per application.
It starts as a shallow copy of the declarations at application creation; writes
to one application's registry do not affect another application or the global
declaration registry. Payloads themselves are not deep-copied. The composition
graph uses its own snapshot, so later registry changes do not reconfigure modules,
providers, middleware or events.

The registry stores declarations and factories, never resolved application service
instances. Scoped Effect acquisition resolves services once, and the runtime
retains committed bindings within one application.
Only modules reachable from the selected root's declarations participate.
The registry does not implicitly include every loaded class.

## Providers

```ts
@UseProvider({ token: Repository, useClass: SqlRepository })
@UseProvider(ReportService)
@UseProvider(Settings, settings)
@UseProvider({
  token: Connection,
  inject: [Settings],
  useFactory: async (settings: SettingsValue) => Connection.open(settings.url),
  dispose: async (connection: Connection) => connection.close(),
})
class PersistenceModule {}
```

Tokens are classes, abstract classes or typed symbols (`InjectionToken<T>`).
Invalid provider token or class binding types are reported as `TypeError`.
`@UseProvider(ReportService)` binds the class to itself. For a different token,
use a descriptor with `useClass`. The previous `service` property remains
available as a deprecated alias for compatibility.
`@UseProvider(token, value)` binds the value as-is, including functions and
`undefined`; it does not call or dispose it. Use a provider descriptor for
class, factory, Effect or disposable bindings. Multiple decorators preserve
source order. Grouped `@UseModule(ProviderModule, { provide: [...] })`
registrations remain supported and are validated together with shorthand
providers.
Providers are eager application singletons. Missing providers, duplicate bindings,
module cycles and provider cycles are rejected before resource acquisition.
Provider tokens are unique within an application, including across module scopes.

### Module visibility and requirements

`@UseModule(A)` makes A and its own providers visible to the importing module
only. It does not expose A's imports transitively or make A visible to siblings.
Modules may declare requirements without importing or registering them:

```ts
@Module({ deps: [DatabaseModule] })
class OrdersModule {}

@UseModule(OrdersModule)
@UseModule(DatabaseModule, { shared: true })
class AppModule {}
```

`shared` makes the imported module visible to the importer's descendants.
`global` instead makes it visible application-wide and may only be set by the
root. For a configurable module, visibility is a separate third argument:
`@UseModule(DatabaseModule, settings, { global: true })`. When a module is
imported along multiple paths, an inherited shared module must be visible along
every path. Direct imports and global modules remain visible independently.

Requirements must refer to accessible registered module classes; they do not
register or import modules. Use `deps: () => [ModuleB]` when references need
to be lazy. Bootstrap validates requirements, module/provider cycles and
provider visibility before acquisition, and initializes requirements first.
Each module class is composed once per application, even when several modules
import it or it is also global. Its `configure` method receives all import
options and must explicitly reject conflicting options when they cannot be
combined; imports do not create isolated instances.
The host's `app.get` remains a privileged application-wide lookup; injected
providers, lifecycle-hook lookups and `DIContainer` resolution are scoped to
their owning modules.

For Effect acquisition, use `useEffect` instead of `useFactory`:

```ts
{
  token: Connection,
  inject: [Settings],
  useEffect: (settings: SettingsValue) =>
    Effect.acquireRelease(
      openConnection(settings),
      (connection) => closeConnection(connection),
    ),
}
```

`useEffect` runs in the provider's application resource scope and can use
`Scope`; supply any other Effect services explicitly. An optional provider
`dispose` can return an Effect. `useFactory` continues to treat an Effect as a
value, so existing bindings do not change meaning. Promise acquisition cannot
be forcibly cancelled; scope cleanup waits for acquisition to settle.

### Dynamic dependency injection

`ProviderModule` registers `DIContainer` by default.
Import it with `@UseModule(ProviderModule)` or use `@UseProvider`, which imports
it automatically. The container can be injected into modules and services:

```ts
import { DIContainer, MetadataRegistry, ProviderModule, UseModule } from "@effex/core";
import { Effect } from "effect";

@UseModule(ProviderModule)
class AppModule {
  constructor(
    readonly container: DIContainer,
    readonly registry: MetadataRegistry,
  ) {}

  init() {
    return Effect.gen({ self: this }, function* () {
      yield* this.container.register({ token: Settings, useValue: settings });
      const value = yield* this.container.resolve(Settings);
      // Use value or the application-local registry.
    });
  }
}
```

`register` and `resolve` return Effects. Dynamic providers use the same binding,
dependency validation, singleton and disposal rules as bootstrap providers, and
are owned by the registering module. Each module receives its own scoped
container view; the host can also inspect registered services through `app.get`.
Registration fails for duplicate tokens,
missing dependencies, failed acquisition or a closed runtime; failed acquisition
is cleaned up and may be retried. Await a registration before registering a
provider that depends on it. Shutdown waits for in-flight acquisitions and
releases dynamically acquired resources.

The container is injectable during static provider construction, but is ready
to resolve or register only after static providers have been acquired. Use it
from module `init` or a later hook, not from a static provider's acquisition.
Dynamic registration adds services only; it does not rerun bootstrap or
automatically wire modules and events.

## Isolated lifecycle execution

`LifecycleRunner`, `LifecycleContext` and `LifecycleStore` are core contracts.
Every execution gets a fresh Effect scope and typed store. All stages in that
execution share the context. Concurrent, nested, repeated and failed executions
do not reuse stores. `run` returns a Promise; `runEffect` executes in the caller's
Effect fiber and context. Custom runners implementing only `run` retain a
Promise-backed `runEffect` adapter.

Startup and shutdown have distinct stores, while sharing application services.
Events receive the same core isolation mechanism. `EventContext<T>` adds the
event field to the core context.

```ts
import type { InjectionToken } from "@effex/core";
import type { EventContext } from "@effex/events";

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
explicitly. There is no AsyncLocalStorage bridge or global current-store fallback.

## Event middleware

```ts
import { OnStage } from "@effex/events";
import type { EventContext } from "@effex/events";

class Authorization {
  @OnStage("guard")
  authorize(context: EventContext<GetUser>) {
    context.store.set(CurrentUser, authorize(context.event));
  }

  @OnStage("filter")
  filter(context: EventContext<GetUser>) {
    context.result = filterPersonalInfo(context.result);
  }
}
```

Handlers use `@On(Event)` and `handle(context)`. `@UseMiddleware` defaults to
the decorated target: a handler or the module that directly registers its
handlers. Module middleware does not extend to imported modules. Global
middleware must be explicitly declared on a module:

```ts
@UseMiddleware(AuditMiddleware, { scope: "global" })
class ObservabilityModule {}

@UseMiddleware(Authorization)
@UseModule(EventModule, {
  lifecycle: { before: ["request", "guard"], after: ["filter", "response"] },
  handlers: [GetUserHandler],
})
class UsersModule {}

@On(GetUser)
@UseMiddleware(HandlerMiddleware)
class GetUserHandler {
  handle(context: EventContext<GetUser>) {
    // Handle the event.
  }
}
```

Import the observability and users modules from the application composition
root.
Handler registrations belong to the module that directly uses `EventModule`;
registering the same handler from different modules is rejected at bootstrap.
Register handlers explicitly in `EventModule` options:

```ts
{
  lifecycle: { before: ["request", "guard"], after: ["filter", "response"] },
  handlers: [GetUserHandler],
}
```

Middleware is registered with `@UseMiddleware`; no class marker is required.
Remove `@Middleware()` and its import when upgrading.
Use method-level `@OnStage` to select phases. Only public instance methods are
accepted. One middleware class can participate
in multiple stages. Stage names follow configured order. Within each before
stage, middleware runs global, module, then handler; within each after stage the
scope order is handler, module, then global. Within a scope, decorators follow
source order and methods follow declaration order. Global declarations from
different modules follow dependency-first module order. Existing grouped
`@UseMiddleware(First, Second)` declarations remain supported.

Middleware and routes are validated and constructed during bootstrap, not per
event. Global and module stage selections are reused across handlers. Bound hook
wrappers are shared only for the same instance and function; attachment scope
does not create a new middleware instance per dispatch.
Non-callable middleware stage implementations fail bootstrap with `TypeError`.
A middleware class cannot be registered both globally and locally for a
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
  return this.users.find(context.event.id);
}

// Or, in an Effect-using interface adapter:
handle(context: EventContext<GetUser>) {
  return Effect.tryPromise(() => this.users.find(context.event.id));
}
```

Provide any Effect-specific services explicitly, or use those already available
in the lifecycle context; Effex constructor bindings are not automatically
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
Effex emits lifecycle, stage and event-dispatch spans without recording results
or original errors; a failed span reports a generic failure. Custom
instrumentation and application logs may still contain sensitive details.

Failure rejects dispatch and skips later stages. After hooks are not finalizers.
Each event has exactly one handler. Applications have separate registrations.
Conflicting lifecycle declarations, duplicate stage names, missing method
declarations and unknown stages fail at startup.

EventModule's conventional stop/drain hooks reject new dispatches and wait for
active ones before dependencies are released. No retry, pub/sub, transport,
timeout or separate HTTP request/response execution model is imposed.

## Compiler integration

```ts
import { defineConfig } from "rolldown";
import { effexCompiler } from "@effex/compiler";

export default defineConfig({
  input: "src/main.ts",
  plugins: effexCompiler({ tsconfig: "tsconfig.json" }),
  external: [/^@effex\/(core|events)(\/|$)/, "effect"],
  output: { dir: "dist", format: "esm", sourcemap: true },
});
```

The compiler analyzes classes decorated with `@Module`, statically referenced root and imported module classes,
`@On` handlers, middleware registered with `@UseMiddleware`, and class providers
in `ProviderModule` declarations and module `static configure` contributions.
It generates lazy token
references and constructor factories, then tsrs lowers TypeScript/decorators.
The plugin must run before transforms erase types.

Constructor tokens must be classes or abstract classes imported as values.
Interfaces, type-only imports, unions, generics, rest parameters, unnamed classes
and inherited constructors require explicit factories or explicit constructors.
Factory/value bindings bypass inference. Ordinary event data constructors are
not treated as services. Runtime graph validation remains authoritative.

`tsrsTransform()` is available for library tests without injection inference.
Published packages ship generated wiring; consumers do not analyze `node_modules`.
Root modules and middleware must be statically identifiable at their registration
sites for constructor inference; dynamically selected classes need explicit
injection metadata or factory bindings.

## Effect hosts

`@effex/app/effect` provides `application(root, options)`, a scoped Effect
acquisition of a started application. Use it as an Effect CLI command body.
Host completion, failure or interruption triggers application shutdown.
Ordinary application APIs remain Promise-based; Effect-facing APIs are opt-in.

HTTP and `@effex/platform-uwebsocket` remain deferred. A future adapter supplies
transport; HTTP requests will enter the same event model.
