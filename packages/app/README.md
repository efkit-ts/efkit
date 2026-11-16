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
@UseModule(CliModule, { commands: [GreetCommand] })
class AppModule {}
```

Every root/imported module requires @Module. Modules declare providers, imports
and handlers. Optional configure/init/start/ready/stop/drain/dispose hooks handle
definitions and resource lifecycle, not application business work.

A capability dispatches its handlers. For example, the CLI capability declares
`executions: [{ inject: [GreetCommand], execute: command => command.execute() }]`
in its static module contribution. The handler is an ordinary DI-managed class:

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

Execution callbacks may return a value, Promise, Effect, sync generator or async
generator, including generators/Effects returned through a Promise.
They run sequentially after all modules are ready. Work completion ends the app;
a long-lived capability contributes work that stays pending until stopped or
interrupted. Its scoped providers release listeners/connections on shutdown.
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
- `module`: options for the root's typed static configure contract, if it has one.

```ts
const config = {
  config: { name: "greetings", logLevel: "Info", recipient: "Ada" },
};
```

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
settings. Separate executions never share mutable plain configuration data.

SettingsService is injectable by class for ordinary code, and by SettingsService.key
for optional native Effects. Its ordinary getters/methods are:

- `app` / `getAppConfig()`: the immutable app snapshot.
- `module` / `getModuleConfig()`: this module's separate registration-options array.

`ConfigService` remains a compatibility export of the same class and service key.
Native programs can consume `ApplicationConfig` directly without this façade.
`ModuleInfo` likewise retains `ModuleContext` as a compatibility name, and
`ApplicationHookContext` retains the `ApplicationContext` type.

Global modules (`@Module({ visibility: "global" })`) receive the same app snapshot in
their module-config view, not a merge of import options. The global declaration
also grants application-wide provider visibility. Shared services with multiple
owning modules fail explicitly if they request an ambiguous local config view.

## Optional duplicate-registration policy

Repeated module imports are allowed; a class is composed/initialized once and
receives all registration options separately. It can combine options, create
named resources, or reject combinations explicitly.

ModuleInfo is injectable during module initialization:

```ts
init(context: ApplicationHookContext) {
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
[CLI example](../../examples/cli/src/main.ts).

## Lifecycles, platforms and advanced APIs

Startup order is configure/init/start/ready. Graph and dependency checks happen
before acquisition; dependencies initialize first. Shutdown is stop/drain/
dispose/closed. Stop/drain reverse module order; all hooks/finalizers are attempted,
including on partial startup failure. Preserve original failures and aggregate
multiple cleanup failures.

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
