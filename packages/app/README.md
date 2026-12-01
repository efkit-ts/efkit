# @effex/app

Modules, decorators, constructor injection and ordinary sync/Promise services
are the application-development API. Effex wires these declarations into Effect
Layers, scopes and lifecycle execution internally.

```ts
const program = createApplication(AppModule, config);
await Effect.runPromise(program);
```

No outer Effect.gen/scoped, manual service lookup, or module run hook is required.
`createApplication` is lazy and reusable. Each execution starts an isolated app,
dispatches capability-contributed work after readiness, and cleans up on success,
failure or interruption.

## Modules and application work

```ts
import { Module, UseModule } from "@effex/core";

@Module()
@UseModule(GreetingModule)
@UseModule(CliModule.configure(() => ({ commands: [GreetCommand] })))
class AppModule {}
```

Every root/imported module requires @Module. Modules declare providers, imports
and handlers. Optional `ModuleLifecycle` hooks manage resources, not application
business work. Static `configure` returns an import descriptor; it does not
plan contributions or acquire resources.

A capability dispatches its handlers. For example, the CLI capability defines
`onApplicationExecute`, which runs its commands after readiness. The handler is
an ordinary DI-managed class:

```ts
class GreetCommand {
  constructor(
    private readonly greetings: GreetingService,
    private readonly logger: LoggingService,
  ) {}

  execute() {
    this.logger.info(this.greetings.execute("Ada"));
  }
}
```

`onApplicationExecute` may return a value, Promise, Effect, sync generator or
async generator, including generators/Effects returned through a Promise.
Each module's hook runs once, sequentially, after all modules are ready, in
module order. Capabilities can start scoped background work without blocking
later hooks. The application supervises that work, remains alive until it
completes, and interrupts it before module shutdown. Startup completes before
the next hook begins; background failures interrupt pending work and are
reported to the host.
Capability authors can use `BackgroundWork` from `@effex/core/extension` inside
a lifecycle hook. Its `start` method takes a scoped acquisition Effect that returns
the lifetime Effect. Acquisition must complete before `start` returns; the
lifetime Effect runs under supervision until it finishes or the app stops.
There is no implicit server, keepAlive switch, or invocation of a module's run
method. A module graph with no execution work starts and then shuts down.

## Generator-style classes

Generator methods are optional class ergonomics, not a different bootstrap API:

```ts
class GreetCommand {
  constructor(private readonly greetings: GreetingService) {}

  *execute() {
    const message = this.greetings.execute("Ada");
    yield* Effect.logInfo(message);
    return;
  }
}

const program = createApplication(AppModule, config);
```

The same adaptation applies to module hooks, event handlers/middleware and
disposal methods, including `async *` methods. Constructor injection and `this`
are preserved. Yielded Effects execute in the caller's fiber/context, without
an internal `Effect.runPromise`. Native Effect methods and ordinary sync/async
methods remain valid alongside generator methods.

Use `yield*` to compose native Effects, registered service keys available in the
execution context, or nested generator methods. Outside framework dispatch,
`invoke(() => instance.execute())` from `@effex/core` supplies the same adapter
as an ordinary composable Effect; manual Effect composition remains available.

Generator `finally` cleanup is attempted on failure and interruption, preserving
execution and cleanup failures. Awaiting a non-cancellable Promise inside an
async generator can delay iterator closing and shutdown until that Promise settles.
Prefer Effect-scoped resources for cleanup guarantees.

## Caller-owned configuration

The second argument is an options object with only:

- `config`: caller-supplied app values.
- `module`: options for the root's static configure contract, if it has one.
- `cli`: run as a command-line process. Modules still configure themselves, but serving work
  (servers, consumers and jobs that run until cancelled, started through `BackgroundWork`) does not
  start, so the process ends when its commands finish.

```ts
const config = {
  config: { name: "greetings", logger: { level: "Info" }, recipient: "Ada" },
};
```

`logger.level` sets Effect's minimum log level. The former top-level `logLevel`
is no longer used; move it into `logger.level`. Other logger settings remain
caller-owned and are interpreted by the selected logger configuration.

An Effect producing those options is also accepted and evaluated inside the
application, allowing hosts to opt into Effect Config or platform-based loading
without changing bootstrap shape. Imported-module options belong to UseModule,
not the bootstrap options.

For example, the caller can load settings using native Effect configuration:

```ts
const options = Effect.gen(function* () {
  return { config: { name: yield* Config.string("APP_NAME") } };
});
const program = createApplication(AppModule, options);
```

`Config` and `Effect` above come from `effect`. Loading failures stay Effect
failures; the application does not introduce a second configuration loader.

App values are never merged with module values, automatically inserted, coerced
or schema-validated. There is no schema/validator service or schema-extension
mechanism. Modules requiring settings document the keys for the caller.
Plain objects/arrays are snapshotted and deeply frozen; opaque class instances
and resource-like values retain identity and should not be used as mutable
settings. Separate hook runs never share mutable plain configuration data.

SettingsService is injectable by class for ordinary code, and by SettingsService.key
for optional native Effects. Its ordinary getters/methods are:

- `app` / `getAppConfig()`: the immutable app snapshot.
- `module` / `getModuleConfig()`: this module's separate registration-options array.

`ConfigService` remains a compatibility export of the same class and service key.
Native programs can consume `ApplicationConfig` directly without this façade.
`ModuleInfo` likewise retains `ModuleContext` as a compatibility name, and
`ApplicationHookContext` extends `ApplicationContext` with init-only declarations.

Global modules (`@Module({ visibility: "global" })`) receive the same app snapshot in
their module-config view, not a merge of import options. The global declaration
also grants application-wide provider visibility. Shared services with multiple
owning modules fail explicitly if they request an ambiguous local config view.

Modules define their own static `configure` method and return an import descriptor:

```ts
import type { ApplicationHookContext, ModuleConfig, ModuleLifecycle } from "@effex/core";
import { createToken, Module, UseModule } from "@effex/core";

interface Options {
  readonly name: string;
}
const Names = createToken<readonly string[]>("names");

@Module()
class Feature implements ModuleLifecycle<Options> {
  static configure(factory: () => Options) {
    return { module: Feature, factory };
  }

  onStartupInit(config: ModuleConfig<Options>, context: ApplicationHookContext) {
    const names = config.registrations.flatMap(({ options }) => (options ? [options.name] : []));
    context.useLayer(Names, names);
  }
}

@Module()
@UseModule(Feature.configure(() => ({ name: "example" })))
class AppModule {}
```

`Names` is a typed token declared by the application. An import factory is
evaluated once per registration in the importer's DI scope. A lifecycle hook
runs once per module instance per stage with all registrations, including
optionless imports. Root options appear only in the root's config. A singleton
is acquired once even when multiple registrations request the same behavior.
Use `@UseLayer` for dependencies needed by factories or init constructors;
providers queued in init are available only after commit. Config factories must
not depend on module instances. Services shared across importers need a common
visible owner; use importer-owned providers for private resources.

Headless schema and proto inspection resolves zero-dependency factories without
running hooks or acquiring resources. DI-backed factories are rejected; capture
explicit values in a zero-dependency factory for inspection.

The application logs successful initialization at info level and startup
failures at error level, including the failing stage and, for lifecycle hooks,
the module and hook. It does not log settings or the original error; the failure
is still returned to the caller. Configuration failures occur before module logger
installation and use the caller's existing Effect logger.

## Optional duplicate-registration policy

Repeated module imports are allowed; a class is composed/initialized once and
receives all registration options separately. It can combine options, create
named resources, or reject combinations explicitly.

ModuleInfo is injectable during module initialization:

```ts
onStartupInit(_config: ModuleConfig, context: ApplicationHookContext) {
  const module = context.get(ModuleInfo);
  const allImports = module.getRegistrations();
  for (const [importer, imports] of module.getRegistrationScopes()) {
    // This module may reject imports.length > 1 in an importer scope.
  }
}
```

`getRegistrations(target?, importer?)` inspects UseModule registrations for the
current or specified module across the app or within one importer.
`getRegistrationScopes(target?)` groups them by importer. These are inspection
views, not a second registry; changing a returned collection cannot change the
graph. The bootstrap root itself is not a UseModule import.

## Fixed infrastructure and swappable logging providers

All built-in app-service DI bindings are fixed: DIContainer, SettingsService,
ModuleInfo, LoggingService, LifecycleRunner, MetadataRegistry, app settings
and their Effect key aliases. Static or dynamic re-registration fails.
DIContainer can still register ordinary providers, including explicit replacement
of visible user-service bindings with `replace: true`. Already-acquired consumers
retain their instances; owned old resources remain until normal scoped cleanup.

LoggingService is fixed but exposes `swapProvider(effectLoggerOrSet)`. This
changes sinks behind Effect logging, never settings or the service binding.
Ordinary info/warn/error/debug methods are synchronous public API adapters over
Effect logging. They capture the app's logging context; Effect-aware code may
use Effect.log* directly to retain its current fiber annotations.

@effex/logger's LoggerModule/UseLogger reuse that swap mechanism. A custom logger
owns only its backend resources; scoped sources can acquire and flush them.
See [logger usage](../logger/README.md) and the
[CLI example](../../apps/example-cli/src/main.ts).

## Lifecycles, platforms and advanced APIs

Startup stages are `configure`, `moduleInit`, `moduleStart`, and `moduleReady`.
`ModuleLifecycle` exposes `onStartupInit`, `onStartupStart`, and
`onStartupReady`; each stage runs dependency-first. Shutdown runs
`moduleStop`, `moduleDrain`, `moduleDispose`, and `closed`. The corresponding
hooks are `onShutdownStop`, `onShutdownDrain`, and
`onShutdownDispose`. Stop and drain run in reverse dependency order;
disposal follows resource ownership and releases dependents first. Dispose takes
no hook context. Hooks may return values, Promises, Effects or generators.
`CurrentLifecycle` exposes the stage names above.

Bootstrap dependencies are validated and acquired first; init queues declarations,
then the combined plan is validated before ordinary acquisition. Shutdown attempts all
hooks/finalizers, including on partial startup failure; original failures are
preserved and multiple cleanup failures are aggregated.

The application returns a real Effect without calling an internal host runner.
Use a platform runMain to obtain signal handling/error reporting, or runPromise
for a bounded host. runSync works only when acquisition, work and cleanup are
fully synchronous.

`createModuleApplication` remains explicit advanced scoped acquisition for custom
hosts that need an Application object. `applicationLayer` exposes that acquisition
as an Effect Layer. These are not required for normal bootstrap. `createProgram`
composes already-native programs and Layers. Promise adapters remain available
from @effex/app/host; they share concurrent start/shutdown results and cannot
restart after shutdown.
