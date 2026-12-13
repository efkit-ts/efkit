# @efkit/app

[![npm](https://img.shields.io/npm/v/@efkit/app/alpha)](https://www.npmjs.com/package/@efkit/app)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/core/app)

Modules, decorators, service keys and ordinary sync/Promise services
are the application-development API. Efkit wires these declarations into Effect
Layers, scopes and lifecycle execution internally.

```ts
const program = createApplication(AppModule, settings);
await Effect.runPromise(program);
```

`createApplication` is lazy and reusable. Each execution starts an isolated app,
dispatches capability-contributed work after readiness, and cleans up on success,
failure or interruption.

## Modules and application work

```ts
import { Module, UseModule } from "@efkit/core";

@Module()
@UseModule(GreetingModule)
@UseModule(CliModule.configure({ commands: [GreetCommand] }))
class AppModule {}
```

Every root/imported module requires @Module. Modules declare providers, imports
and handlers. Optional `ModuleLifecycle` hooks manage resources, not application
business work. Static `configure` returns an import descriptor; it does not
plan contributions or acquire resources.

`@UseModule(Module, { shared: true })` keeps the imported module visible to the
importer's descendants. Application-wide visibility is the module's own
declaration, `@Module({ visibility: "global" })`: whichever module imports it,
every module sees it and its providers. Visibility never changes registration;
one module instance receives every import's options.

A capability dispatches its handlers. For example, the CLI capability defines
`onApplicationExecute`, which runs its commands after readiness. The handler is
an ordinary DI-managed class:

```ts
import { serviceKey } from "@efkit/core";

class GreetCommand {
  *execute() {
    const greetings = yield* serviceKey(GreetingService);
    const logger = yield* serviceKey(LoggingService);
    logger.info(greetings.execute("Ada"));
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
Capability authors can use `BackgroundWork` from `@efkit/core/extension` inside
a lifecycle hook. Its `start` method takes a scoped acquisition Effect that returns
the lifetime Effect. Acquisition must complete before `start` returns; the
lifetime Effect runs under supervision until it finishes or the app stops.
A module graph with no execution work starts and then shuts down.

## Generator-style classes

Generator methods are optional:

```ts
import { serviceKey } from "@efkit/core";

class GreetCommand {
  *execute() {
    const greetings = yield* serviceKey(GreetingService);
    const message = greetings.execute("Ada");
    yield* Effect.logInfo(message);
    return;
  }
}

const program = createApplication(AppModule, settings);
```

The same adaptation applies to module hooks, event handlers/middleware and
disposal methods, including `async *` methods. Yielded Effects execute in the caller's fiber/context, without
an internal `Effect.runPromise`. Native Effect methods and ordinary sync/async
methods remain valid alongside generator methods.

Use `yield*` to compose native Effects, registered service keys available in the
execution context, or nested generator methods. Outside framework dispatch,
`invoke(() => instance.execute())` from `@efkit/core` supplies the same adapter
as an ordinary composable Effect; manual Effect composition remains available.

Generator `finally` cleanup is attempted on failure and interruption, preserving
execution and cleanup failures. Awaiting a non-cancellable Promise inside an
async generator can delay iterator closing and shutdown until that Promise settles.
Prefer Effect-scoped resources for cleanup guarantees.

## Application settings

The second argument is one closed settings object: host settings live under
`app`, and each module-owned setting lives under the key of the module that
declares it.

```ts
import { createApplication } from "@efkit/app";

const settings = {
  app: {
    name: "greetings",
    environment: "production",
    logger: { level: "Info" },
    cli: { enable: false },
  },
  "@app/greeting": { prefix: "Hello", suffix: "!", recipient: "Ada" },
  "@acme/audit": { timeout: 500 },
};

const program = createApplication(AppModule, settings); // an Effect
```

| Setting                       | Declared in   | Effect                                                                                                                                                                                                                                                      |
| ----------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.name`, `app.environment` | `@efkit/core` | Label the application and its logs.                                                                                                                                                                                                                         |
| `app.logger.level`            | `@efkit/core` | Sets Effect's minimum log level.                                                                                                                                                                                                                            |
| `app.logger.format`           | `@efkit/core` | `"pretty"`, `"json"` or `"logfmt"` selects Effect's console logger: `Logger.consolePretty()`, `Logger.consoleJson` or `Logger.consoleLogFmt`. Without it Effect's default logger stays.                                                                     |
| `app.cli.enable`              | `@efkit/app`  | Runs the application as a command-line process. Modules still configure themselves, but serving work (servers, consumers and jobs that run until cancelled, started through `BackgroundWork`) does not start, so the process ends when its commands finish. |
| `app.shutdown.timeout`        | `@efkit/app`  | Bounds the modules' stop and drain hooks of one shutdown with any `Duration` input. Dispose and resource finalizers are never cut.                                                                                                                          |
| `app.timezone`                | `@efkit/core` | The named IANA zone every cron schedule of `UseTasks` uses when it names none. It does not change the process timezone; a bad value fails startup when `TaskModule` is installed.                                                                           |
| `app.locale`                  | `@efkit/core` | The application's locale: a language subtag (`en`) or a language-region tag (`en-US`). Modules read it from host settings; any other shape fails bootstrap.                                                                                                 |

A `UseLogger` adapter replaces the format logger as it replaces the default
logger, or merges with it when `mergeWithExisting` is set. An unknown format
fails bootstrap.

When `app.shutdown.timeout` elapses, the running interruptible hook is
interrupted, every remaining stop and drain hook is skipped and one warning is
logged; shutdown then disposes as usual and is not a failure. A synchronous
hook cannot be interrupted, so the deadline is checked again before the next
hook starts. Without the setting, or with `Infinity`, shutdown is unbounded. A
value that is not a non-negative duration fails bootstrap.

Omitted settings inherit the ambient Effect `ApplicationConfig`
snapshot; a supplied object, even `{}`, replaces it, and nothing is merged:

```ts
// Inherits what the host provided through ApplicationConfig.
createApplication(AppModule);
// Replaces the ambient snapshot with exactly these settings.
createApplication(AppModule, {});
```

An Effect producing the settings is also accepted and evaluated inside the
application, so a host can load them with Effect `Config` without changing the
bootstrap shape. Loading failures stay Effect failures.

```ts
const program = createApplication(
  AppModule,
  Effect.map(settingsFromEnvironment, (loaded) => ({ app: { name: loaded.name } })),
);
```

Plain objects and arrays are snapshotted and deeply frozen once, before any
execution; opaque class instances and resource-like values keep their identity.
Separate executions never share mutable plain settings data.

### Loading settings with `@UseConfig`

`@UseConfig` on the root module loads settings at startup and merges them over
the options `createApplication` received:

```ts
import { ApplicationConfig, Module, LoadedConfig, UseConfig, serviceKey } from "@efkit/core";

@Module()
@UseConfig({
  *use() {
    const config = yield* serviceKey(LoadedConfig);
    const app = yield* serviceKey(ApplicationConfig);

    return config.merge(app, (env: Record<string, string | undefined>) => ({
      app: { environment: env.APP_ENV },
    }));
  },
})
class AppModule {}

createApplication(AppModule, { app: { name: "orders" } });
```

Omit `adapter` for the builtin `DotenvConfigAdapter` (the process environment over
`.env.{NODE_ENV}.local`, `.env.local`, `.env.{NODE_ENV}` and `.env`, highest priority
first, read through an ambient Effect `FileSystem` when the host provides one),
or select a `ConfigAdapter` class, an adapter definition or a token. An optional
`schema` validates the loaded values before `use` runs. The merge is a deep merge:
the options are the defaults, mapped keys replace them, and omitted or `undefined`
keys keep them. An adapter, schema, merge-validation or `use` failure fails
startup before any module hook runs. The declaration is root-only and unique.

### Module-owned settings

A module that reads application settings declares its identity and the shape
of its value:

```ts
import type { ModuleContext } from "@efkit/core";
import { Module, SettingsService, serviceKey, UseLayer } from "@efkit/core";

interface GreetingSettings {
  readonly prefix?: string;
  readonly suffix?: string;
}

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly "@app/greeting": GreetingSettings;
  }
}

@Module({ namespace: "app", name: "greeting" })
export class GreetingModule {
  onStartupInit(module: ModuleContext) {
    const settings = module.hasModuleSetting("@app/greeting")
      ? module.getModuleSetting("@app/greeting")
      : {};
  }
}
```

A package declares its own key the same way: `@efkit/events` owns `events`,
whose `timeout` is described under
[Execution budgets](https://github.com/efkit-ts/efkit/blob/main/apps/docs/src/content/docs/fundamentals/events.md#execution-budgets).

```ts
createApplication(AppModule, { events: { timeout: "30 seconds" } });
```

`@Module({ namespace, name })` gives the identity `@<namespace>/<name>`, which
is the settings key. **Only Efkit uses unqualified settings keys**: a module
with `namespace: "efkit"` is keyed by its `name` alone, so every other package
and application writes its full key. Identity is not inferred from a class
name. Two different module classes that claim one identity fail bootstrap with
`Module identity "@acme/audit" is declared by both AuditA and AuditB`; one
class may be imported repeatedly and reads the same value through each
registration.

A module reads only its own value, whichever other keys the application
supplied:

```ts
const settings = yield * serviceKey(SettingsService);
if (settings.hasModuleSetting("@app/greeting")) {
  prefix = settings.getModuleSetting("@app/greeting").prefix;
}
```

The key selects the typed shape and the runtime checks that the reading module
owns it: another module's key, or a module without an identity, throws a
`TypeError`. A caller may omit a module's settings; `hasModuleSetting(key)` is
then `false`, and `getModuleSetting(key)` throws a `TypeError` naming the key.
A supplied `{}` counts as present. Both readers also exist on the `module`
argument of a lifecycle hook.

### What a module sees

Host settings are shared; module settings are not. In a lifecycle hook,
`app.config`, `SettingsService.app`, `snapshot`, `getAppConfig()` and the
`ApplicationConfig` reference expose host settings only, as `{ app: ... }`.
The host can supply the complete settings through `ApplicationConfig`.

SettingsService is injectable by class for ordinary code, and by
SettingsService.key for optional native Effects. Its ordinary getters/methods
are:

- `app` / `getAppConfig()`: the immutable host settings.
- `module` / `getModuleConfig()`: this module's separate registration-options
  array.
- `hasModuleSetting(key)` / `getModuleSetting(key)`: this module's own
  application settings.

`ConfigService` remains a compatibility export of the same class and service
key. `ModuleInfo` likewise retains `ModuleContext` as a compatibility name, and
`ApplicationHookContext` extends `ApplicationContext` with init-only
declarations. A class shared by several modules has an ambiguous owner and
fails explicitly if it requests a module view.

Registration options are separate from settings: they belong to `UseModule`.

Modules define their own static `configure` method and return an import descriptor:

```ts
import type { ApplicationHookContext, ModuleConfig, ModuleLifecycle } from "@efkit/core";
import { createToken, Module, UseModule } from "@efkit/core";

interface Options {
  readonly name: string;
}
const Names = createToken<readonly string[]>("names");

@Module()
class Feature implements ModuleLifecycle<Options> {
  static configure(options: LazyOptions<Options>) {
    return { module: Feature, options };
  }

  onStartupInit(config: ModuleConfig<Options>, context: ApplicationHookContext) {
    const names = config.registrations.flatMap(({ options }) => (options ? [options.name] : []));
    context.useLayer(Names, names);
  }
}

@Module()
@UseModule(Feature.configure({ name: "example" }))
class AppModule {}
```

`Names` is a typed token declared by the application. An import factory is
evaluated once per registration in the importer's DI scope. A lifecycle hook
runs once per module instance per stage with all registrations, including
optionless imports. A singleton is acquired once even when multiple registrations request the same behavior.
Use `@UseLayer` for dependencies needed by factories or init modules;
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

@efkit/logger's LoggerModule/UseLogger reuse that swap mechanism. A custom logger
owns only its backend resources; scoped sources can acquire and flush them.
`LoggerModule` is root-only (`@Module({ rootOnly: true })`): apply `UseLogger`
on the application root. A module that owns a logger backend builds the adapter
and exposes its token for the root to install.
See [logger usage](../../observability/logger/README.md) and the
[CLI example](../../../examples/example-cli/src/main.ts).

## Lifecycles, platforms and advanced APIs

Startup stages are `configure`, `moduleInit`, `moduleStart`, and `moduleReady`.
`ModuleLifecycle` exposes `onStartupInit`, `onStartupStart`, and
`onStartupReady`; each stage runs dependency-first. Shutdown runs
`moduleStop`, `moduleDrain`, `moduleDispose`, and `closed`. The corresponding
hooks are `onShutdownStop`, `onShutdownDrain`, and
`onShutdownDispose`. `app.shutdown.timeout` bounds the stop and drain hooks,
never finalizers. Stop and drain run in reverse dependency order;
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
