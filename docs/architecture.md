# Architecture

> For contributors changing core, the application host or the event engine. Kind: reference.

Efkit turns decorators, modules and ordinary TypeScript services into scoped Effect execution. This
document describes that mechanism. The [documentation site](https://efkit-ts.github.io/efkit/)
describes the public API, [AGENTS.md](../AGENTS.md) holds the rules,
[packages.md](./packages.md) maps every package and [lifecycles.md](./lifecycles.md) gives each
transport's stage table. Terms follow [GLOSSARY.md](../GLOSSARY.md).

## The model in one page

1. **Declarations.** At import time, decorators record declarations on class and method definitions. `@Module` writes one module definition; `@UseModule` and `@UseLayer` add one declaration each to the class's `imports`. Importing a class registers nothing globally.
2. **Preparation.** `prepareApplication` (packages/core/app/src/bootstrap/prepare-application.ts) takes one snapshot of the declarations and one of the settings, then creates an `ApplicationRuntime` on core's composer, resources and lifecycle runner (`createModuleRuntime`).
3. **Configure.** The composer builds the module graph from the root's imports. When the root declares `@UseConfig`, a throwaway bootstrap acquisition first loads the adapter's values, validates them and derives the settings. A bootstrap acquisition then resolves option generators and acquires only the modules that define `onStartupInit`, with their dependencies.
4. **Init.** Each init hook receives its module's registrations and stages providers with `module.useLayer`. The staged declarations are then sealed, planned, validated and acquired in the application scope with one memo map.
5. **Start and ready.** `onStartupStart` and `onStartupReady` run once per module, in module order. Capabilities start serving work through `BackgroundWork`.
6. **Execute.** After readiness, each module's `onApplicationExecute` runs once, under the `execute` stage of the `application` lifecycle. The work these hooks start decides how long the application lives.
7. **Dispatch.** Each event runs a compiled lifecycle: `before` stages, `handle`, `after` stages, in a fresh scope and store, on the caller's fiber.
8. **Shutdown.** Stop and drain hooks run in reverse module order, the application scope closes and every provider is released. Failures are collected and reported together.

## Package layers

`packages/` has four kinds of folder: `core`, one folder per capability, `extensions` and `ui`. A capability folder is named after its page under Capabilities in the documentation, and the documentation build fails when the two lists differ; `extensions` and `ui` are the documentation's Extensions and UI sections. Applications under `apps/` and `examples/` are outside them. The bands name the role of each package.

| Band         | Folder                            | Packages                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Role                                                                                              |
| ------------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Foundations  | `core`                            | `@efkit/utils`, `@efkit/core`, `@efkit/event-bus`                                                                                                                                                                                                                                                                                                                                                                                                               | tokens, decorators, modules, DI, metadata, lifecycle, standalone event engine                     |
| Host         | `core`                            | `@efkit/app`                                                                                                                                                                                                                                                                                                                                                                                                                                                    | application creation, startup, shutdown                                                           |
| Tooling      | `core`                            | `@efkit/compiler`, `@efkit/oxlint-plugin`, `@efkit/config`                                                                                                                                                                                                                                                                                                                                                                                                      | build, lint and shared profiles                                                                   |
| Capabilities | `core` and the capability folders | `@efkit/events` and the packages of each capability below                                                                                                                                                                                                                                                                                                                                                                                                       | dispatch and transport integration                                                                |
| Extensions   | `extensions`                      | `@efkit/rest`, `@efkit/upload`, `@efkit/change-tracker`, `@efkit/state-machine`, `@efkit/feature`, `@efkit/feature-launchdarkly`, `@efkit/feature-unleash`, `@efkit/mikro-orm`, `@efkit/typeorm`, `@efkit/drizzle`, `@efkit/apidocs`, `@efkit/renderer`, `@efkit/renderer-jsx`, `@efkit/client`, `@efkit/client-fetch`, `@efkit/client-grpc`, `@efkit/client-kafka`, `@efkit/client-mailer`, `@efkit/client-storage`, `@efkit/schema-cli`                       | standalone modules and integrations                                                               |
| UI           | `ui`                              | `@efkit/ui`, `@efkit/ui-platform`, `@efkit/ui-platform-react`, `@efkit/ui-platform-ripple`, `@efkit/ui-react`, `@efkit/ui-ripple`, `@efkit/vite`                                                                                                                                                                                                                                                                                                                | the headless browser features, pages, layouts and slots as handlers, and their component runtimes |
| Applications | `apps/`, `examples/`              | `@efkit/create` (apps/efkit), `@efkit/docs` (apps/docs), `@efkit/benchmark` (apps/benchmark), `@efkit/example-cli` (examples/example-cli), `@efkit/example-grpc` (examples/example-grpc), `@efkit/example-kafka` (examples/example-kafka), `@efkit/example-protocols` (examples/example-protocols), `@efkit/example-uws` (examples/example-uws), `@efkit/example-ui-ripple` (examples/example-ui-ripple), `@efkit/example-ui-react` (examples/example-ui-react) | composition roots that nothing imports                                                            |

| Capability folder | Packages                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| `http`            | `@efkit/http`, `@efkit/http-uws`                                                                 |
| `rpc`             | `@efkit/rpc`, `@efkit/rpc-grpc`, `@efkit/rpc-trpc`, `@efkit/rpc-jsonrpc`                         |
| `graphql`         | `@efkit/graphql`, `@efkit/graphql-yoga`, `@efkit/graphql-apollo`                                 |
| `messaging`       | `@efkit/messaging`, `@efkit/messaging-ws`, `@efkit/messaging-kafka`, `@efkit/messaging-socketio` |
| `schemas`         | `@efkit/schema`                                                                                  |
| `file-storage`    | `@efkit/storage`                                                                                 |
| `resilience`      | `@efkit/retry`, `@efkit/rate-limit`, `@efkit/cache`, `@efkit/cache-redis`                        |
| `tasks`           | `@efkit/tasks`, `@efkit/tasks-bullmq`, `@efkit/tasks-agenda`                                     |
| `observability`   | `@efkit/logger`, `@efkit/logger-pino`, `@efkit/logger-consola`, `@efkit/health`                  |
| `cli`             | `@efkit/cli`                                                                                     |

`@efkit/event-bus` is the standalone, browser-safe event engine. `@efkit/events` is the capability by role that every other capability builds on: it adds `EventModule`, route planning, `Dispatcher` and the CloudEvents codec, consumes `@efkit/event-bus` for its bus, and re-exports the engine and shared event types for compatibility. Both live beside the foundations.

`@efkit/create` is publishable; every other application is private. The dependency rules between the bands are stated once in [AGENTS.md](../AGENTS.md#architecture-and-ownership), and `.dependency-cruiser.mjs` checks them over resolved imports when `pnpm deps` runs. [packages.md](./packages.md) has one entry per package and application, and the [Where to look](./README.md#where-to-look) table of the documentation index lists the files to open for a task.

## Declarations and metadata

Core's metadata keys are symbols made with `createToken`. `coreMetadata` (packages/core/core/src/metadata/metadata-keys.ts) holds `module`, `imports`, `serviceDependencies` and `methodDependencies`. A capability declares its own keys, as `eventMetadata` does in packages/core/event-bus/src/metadata/metadata-keys.ts, and reads them in its init hook. `documentation` (packages/core/core/src/metadata/documentation.ts) holds the declarations more than one package reads: `operation`, `payload` and `responses`. `@efkit/schema` writes them once, and a transport reads its handlers' payload and response through them instead of writing them again under a key of its own. A fact the event name already carries, such as a task name or a procedure's type, is read back from the event and not declared twice.

- `@Module` writes one definition with `SetMetadata`. It accepts `deps`, `visibility: "global"`, `namespace` with `name`, `rootOnly` and `unique`. `createModuleGraph` rejects a second non-shared use of a `unique` module under one importer, naming the module and the importer; uses under different importers and shared uses are not siblings.
- `@UseModule` and `@UseLayer` each add one declaration to the class's `imports` with `metadata.add`. A declaration is an import or a provider (`Declaration`, packages/core/core/src/types/declaration.ts). `@UseModule` requires the imported class to carry `@Module()` and accepts only `{ shared }` as visibility.
- A module that declares `namespace` and `name` has the identity `@<namespace>/<name>` (`moduleIdentity`, packages/core/core/src/composition/module-identity.ts). That identity is also its settings key.

Declarations are stored by `DeclarationMetadata` (packages/core/core/src/metadata/declarations.ts). Its shared instance `metadata` is public from `@efkit/core/extension`. Each target holds a record with a revision number and a `MetadataRegistry` forked at that revision, so a read at an earlier revision still sees the earlier declarations. `MetadataRegistry` (packages/core/core/src/services/metadata-registry.ts) offers `get`, `has`, `set`, `add`, `fork` and `snapshot`:

- `set` throws `Metadata already defined` when the key is present.
- `add` records repeatable declarations in order; its `prepend` argument inserts at the front.
- A fork or a snapshot shares its records with the source. The first write after either copies the shared record; later writes reuse the private copy.
- A repeatable list grows by one node per addition. Its frozen array is built once on first read and reused until the next addition.
- Payloads are stored by reference and are never deep-copied.

`SetMetadata` and `GetMetadata` (packages/core/core/src/decorators/set-metadata.ts, packages/core/core/src/decorators/get-metadata.ts) resolve their target with `resolveDecoratorTarget` (packages/core/utils/src/lib/resolve-decorator-target.ts): the class itself, or the method function a property names, including one on a base prototype. Fields, accessors and missing methods are rejected. `GetMetadata` passes the stored value or `undefined` to its synchronous callback. `applyDecorators` (packages/core/utils/src/lib/apply-decorators.ts) applies decorators left to right and hands a replaced class or method to the next decorator.

A snapshot fixes one revision. `prepareApplication` takes `metadata.snapshot()` before any hook runs; the snapshot becomes `graph.metadata` and the `metadata` of `ApplicationHookContext`. Composition never enumerates imported classes: it follows `imports` from the root module, so only modules reachable from the root take part. Declarations never hold resolved service instances.

The compiler adds one fact per class under the key of `coreMetadata.serviceDependencies`. `createProviderPlan` reads it through `dependencies()` for the class and each base class. The fact names tokens, not registrations: a class becomes a service only when a module declares it.

## Compile-time wiring

`efkitCompiler(options?)` (packages/core/compiler/src/compiler/efkit-compiler.ts) returns two Rolldown plugins that both run before other transforms: `injectionPlugin`, then `tsrsTransform`. Both transform TypeScript files and skip `node_modules` and declaration files. `CompilerOptions` has one field, `tsconfig`.

`injectionPlugin` runs `analyze` (packages/core/compiler/src/compiler/tsrs-analyzer.ts) on its first transform and again when a watched file changes. `analyze` opens the tsconfig project and visits every class declaration that is not `declare`. `serviceAccess` (packages/core/compiler/src/compiler/service-access.ts) finds the `serviceKey` calls of a class:

- The call has one argument, and its callee resolves to the canonical `serviceKey` export of `@efkit/core`. The symbol is compared by identity after following aliases, so import aliases, namespace imports and local re-exports all reach it. A file without an import cannot.
- Rewritten positions are instance-method bodies at any depth. `this` is passed in the method body and in arrow functions. A nested non-arrow function reads a receiver hoisted as a `const` declaration to the top of the method body.
- Not rewritten: static methods, constructors, accessors, field and parameter initializers, nested class declarations and class expressions (they own the calls in their own bodies), module-level functions, a provider literal's `use` factory, and a generator passed where `LazyGenerator` or `LazyOptions` is expected.
- The token is an identifier or `Names.Token` through a namespace import. It must be a class or a symbol token declared at module level in the same file or imported. Anything else, such as an Effect key, a method-local class or a shadowed name, becomes a deferred diagnostic.

`injectionEdits` (packages/core/compiler/src/compiler/injection-edits.ts) emits, per class, a decorator that defines the fact on the class unless the class already has one, the hoisted receiver statements, and the receiver argument of each call. The fact is frozen. Its `dependencies` returns the token references, or throws the diagnostic when the class is planned as a provider. The decorator is placed before the class's own decorators and again after them, so a decorator that replaces the class keeps the fact. It references `globalThis` only and imports no runtime helper.

A class provider can be selected in `onStartupInit` from module options. The compiler attaches the fact to the implementation class when it builds that class's source; provider planning reads the fact when the implementation is selected. The compiler test covers a custom decorator that wraps `@Module()` and a class chosen this way with both Rolldown and tsdown.

`tsrsTransform` (packages/core/compiler/src/compiler/tsrs-transform.ts) lowers TypeScript and decorators through tsrs. The analysis must run first, before types are erased. The root `pnpm build` runs tsdown for JavaScript, and each package's `build:types` script runs tsrs for declarations.

The root tsdown.config.ts builds every entry under `packages/` with `tsrsTransform()` alone, so packages under `packages/` ship no generated wiring: their sources call `serviceKey` only inside `use` generators, which the plugin leaves alone. `@efkit/create` in apps/efkit is publishable and builds with `efkitCompiler()` (apps/efkit/tsdown.config.ts), so it ships generated wiring. The analysis skips `node_modules`, so consumers do not analyze dependencies.

## From declarations to a plan

`DefaultModuleComposer.prepare` (packages/core/core/src/services/default-module-composer.ts) turns the root module and the declaration snapshot into a `StartupDefinition` (packages/core/core/src/types/staged-runtime.ts):

1. **Graph.** `createModuleGraph` (packages/core/core/src/composition/module-graph.ts) walks `@UseModule` imports from the root. It rejects a class without `@Module()`, a module cycle, a root-only module imported from anywhere but the root, and two module classes with one identity. The graph orders modules with dependencies first and records every use with its owner and options. A module can see itself, global modules, imports it inherits through `shared`, and its direct imports. A module named in `deps` must be visible; a requirement adds order, not a registration.
2. **Registrations.** `collectModuleOptions` (packages/core/core/src/composition/module-options.ts) gives each module one entry per `@UseModule` of it, in order, plus the root's own options. A module class is instantiated once per application. A module declared `visibility: "global"`
   keeps its own registration options and application settings like any other module. A plain-object option value is kept as a frozen shallow copy. `ModuleInfo` exposes the registrations: `getRegistrations(module, owner?)` lists them and `getRegistrationScopes(module)` groups them by importer.
3. **Providers.** Providers declared with `@UseLayer` are collected. Each module class becomes an implicit provider bound to itself unless a declaration binds that token.
4. **Fixed bindings.** The private defaults declare `LifecycleRunner`, `DIContainer`, `ModuleEffectContext`, `ApplicationConfig`, `ConfigService`, `ModuleContext`, `LoggingService`, their Effect keys and `References.CurrentLoggers`. The runtime session owns `OperationScope`. These tokens are read-only: declaring or registering one throws `Application service is read-only`, and a native Layer that provides one is rejected.
5. **Planner.** `BootstrapProviderPlanner` (packages/core/core/src/providers/bootstrap-provider-planner.ts) plans only what bootstrap demands: configuration inputs and the dependencies of init modules. It reports a `Provider cycle`, an inaccessible provider, a dependency first declared in init, and a non-singleton read before startup.

`inspectModuleGraph` (packages/core/core/src/runtime/inspect-module-graph.ts) builds the same graph without acquiring anything. With `deferInjected` it accepts an option generator that needs a provider and marks that use deferred.

**Provider plans.** `createProviderPlan` (packages/core/core/src/providers/create-provider-plan.ts) classifies `use` once, validates the provider and lists its dependencies: method-decorator tokens first, then the `serviceKey` tokens, deduplicated. `planProviders` (packages/core/core/src/providers/plan-providers.ts) rejects a `Duplicate provider`, orders native Layer providers first and dependencies before dependents, checks that every owner of a plan can reach each dependency, and rejects a singleton that captures a request or transient value at construction (`assertLifetimeEdge`).

**Access.** `canAccessProvider` (packages/core/core/src/providers/can-access-provider.ts) makes a provider without an owner module readable by everyone. `receivers` grant the use of one binding. Otherwise the reader must see one of the provider's owner modules. Module visibility applies to native Layer services the same way (`layerContext`, packages/core/core/src/providers/layer-context.ts).

**Staging.** `createDeclarationQueue` (packages/core/core/src/composition/declaration-queue.ts) builds the `module` and `app` objects a hook receives. `module.logger` is a child of `LoggingService` annotated with the module name. `useLayer` takes a provider for the calling module, or a provider handed through one of the module's own registrations: it is then owned by that registration's owner, and the calling module may use it as the receiver. Declarations can be staged only inside an active init hook, and a native Layer cannot be handed through a registration.

**Handoff to start.** A capability computes its plan in init and keeps it in a private field until start, as `HttpModule` does with its plan (packages/http/http/src/http.module.ts).

## Application lifetime

`ApplicationRuntime` (packages/core/app/src/services/application-runtime.ts) owns the application's state and runs its two lifecycles.

| Call                                | Result         | Work                                                                                 |
| ----------------------------------- | -------------- | ------------------------------------------------------------------------------------ |
| `createApplication(root, options?)` | `Effect<void>` | Startup, then execute. Completion, failure or interruption releases the application. |

`createApplication` also accepts an Effect that resolves the options. `prepareApplication` snapshots the options once with `snapshotConfig` and rejects a `modules` option with `Declare module imports with @UseModule(), not application options` and each replaced option name with `Unknown application option`. An omitted settings object inherits the ambient `ApplicationConfig`.

A root `@UseConfig` merges settings over those options. `configuredSettings` (packages/core/core/src/services/effect-runtime-resources.ts) finds the `ConfigModule` use in the graph and runs `resolveSettings` (packages/core/core/src/configuration/resolve-settings.ts) in a scope it closes afterwards: it acquires the adapter token through the bootstrap planner, runs `adapter.load()`, decodes the values with the optional schema, then runs the `use` generator. The generator reads `LoadedConfig`, `ApplicationConfig` (the options) and any other singleton pre-init provider; `LoadedConfig.merge` deep-merges its mapped settings with `deepMerge` from `@efkit/utils`. `ConfigService.make` then validates and snapshots the merged settings, so the rest of startup, including the committed definition, sees them. `ConfigModule` is `rootOnly` and `unique`, and has no hooks. A failure of the adapter, the schema or `use` fails the `configure` stage before any module hook runs.

Startup runs the `startup` lifecycle:

| Stage         | Work                                                                                                                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `configure`   | The composer prepares the graph. `EffectRuntimeResources.prepareEffect` opens the bootstrap acquisition, resolves the option generators in graph order, then acquires the modules that define `onStartupInit` with their dependencies. |
| `moduleInit`  | `onStartupInit` runs for each module that defines it. `commitEffect` then seals the queue, plans and validates every staged provider, checks that an acquired bootstrap provider is still the selected one, and acquires the rest.     |
| `moduleStart` | `onStartupStart` once per module, in module order.                                                                                                                                                                                     |
| `moduleReady` | `onStartupReady` once per module, then the log `Application initialized`. The state becomes `running` and `ApplicationReadiness.ready` settles.                                                                                        |

Shutdown runs the `shutdown` lifecycle:

| Stage           | Work                                                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `moduleStop`    | Background work closes. `onShutdownStop` runs for each initialized module, in reverse module order.                                    |
| `moduleDrain`   | `onShutdownDrain` in reverse module order.                                                                                             |
| `moduleDispose` | The application scope closes. Each provider's `dispose` runs, and a module's `onShutdownDispose` runs without arguments.               |
| `closed`        | The state becomes `stopped`. The collected failures are thrown as one error or as an `AggregateError` (`Application shutdown failed`). |

- **Option generators.** A generator runs once per import, in the importer's Effect context. Core acquires each provider it reads on demand, with the same access checks as a declared dependency. A generator must return a synchronous value (`lazy options for <module> must return a synchronous value`). Generators resolve in graph order, so one can read the configuration of a module whose registrations are all resolved; otherwise the read fails with `Module configuration is not resolved during bootstrap`. Generators run in the startup scope, which closes after startup.
- **Hooks.** Each hook receives `(module, app)`. Its result is adapted with `invoke`. Startup and shutdown are separate executions with separate stores.
- **Failures.** A stop or drain failure does not stop the remaining hooks. A startup failure sets the state to `failed`, logs `Application startup failed` with the stage and module, runs the shutdown cleanup, and fails with an `AggregateError` when the report or the cleanup fails too.
- **Shutdown budget.** `app.shutdown.timeout` is one deadline for the stop and drain hooks (packages/core/app/src/services/shutdown-budget.ts). A hook that overruns is cut and later stop and drain hooks are skipped. Disposal runs outside the window.
- **Execute.** `executeEffect` requires the `running` state. For each module that defines `onApplicationExecute`, in module order, it runs the `application` lifecycle with one `execute` stage. `ApplicationBackgroundWork` (packages/core/app/src/services/background-work.ts) then joins the background fibers, so the application lives as long as the work the hooks started.
- **Background work.** `BackgroundWork` (packages/core/core/src/services/background-work.ts) is the service a start hook uses for work that must keep running. `start(acquire)` forks the work in the application's background scope and returns once the work is acquired, not when it ends. A background failure fails the application. With `app.cli.enable` set to `true`, `start` returns without starting, so a command-line process runs no serving work.
- **Native Layers.** `moduleLayer` (packages/core/core/src/runtime/module-layer.ts) runs a native Layer through the `configure`, `acquire`, `init`, `start`, `ready`, `stop` and `drain` stages of its own lifecycle. It reads its settings root from an ambient `ConfigService` or from `ApplicationConfig` in the context.
- **Logging.** `LoggingService` (packages/core/core/src/services/logging-service.ts) routes Effect logs through its providers. `swapProvider` replaces them and returns the previous set; `stageInstall` queues a logger Layer built in a registration owner's scope, which is then installed before ordinary providers acquire. `LoggerModule` (packages/observability/logger/src/logger.module.ts) uses both.

**Settings.** `snapshotConfig` (packages/core/core/src/configuration/snapshot-config.ts) copies plain objects and arrays and freezes them; other values keep their identity. `ConfigService.make` (packages/core/core/src/services/config-service.ts) validates `app.logger.format` and `app.locale`, snapshots the settings and keeps only `app` as the host settings a module sees. In a hook, `app.config` and `SettingsService.app` hold those host settings, and `SettingsService.module` holds the module's own registration options. A module reads its own settings under its identity key with `hasModuleSetting` and `getModuleSetting`. Another module's key, a module without identity and an unsupplied key are each rejected. Module options are separate from settings.

## Dependency injection

**Declaring.** `@UseLayer` accepts a native Layer, a token with a value, a service class, or a provider descriptor. `normalizeLayer` (packages/core/core/src/providers/normalize-layer.ts) turns each into one provider:

- A Layer becomes a provider with a fresh token and a `useLayer` field.
- The second argument is always a value. A class or generator function passed there is bound as that function, through a generator that returns it.
- An Effect service key alone throws `Effect service keys require an explicit provider binding`.
- A service class is bound to itself.

`classifyInput` (packages/core/core/src/runtime/classify-input.ts) decides once what `use` is: a generator function is a factory, a class is a class provider, anything else is a value, functions and Effects included. A factory's result is never classified again. `validateProvider` (packages/core/core/src/providers/validate-provider.ts) requires one binding per provider, a token that is a class, a symbol or an Effect service key, and a known lifetime. A class provider must be constructible without arguments.

**Lifetimes.** `singleton` is the default: the value is acquired with the application. `transient` builds a value on every read, in the caller's scope; a transient with `dispose` must be read inside an Effect scope. `request` resolves once per operation and fails outside one (`has request lifetime and needs an active operation`). Value, Layer and Effect-service-key providers are singletons, and so are module and dynamic providers. A request or transient binding is a `ScopedProvider`: it never enters an Effect context, and `get` rejects it with `has <lifetime> lifetime; read it with yield* serviceKey(...) or DIContainer.resolve`.

**Acquisition.** `createAcquisition` (packages/core/core/src/services/effect-runtime-resources.ts) owns one Effect scope and one memo map per application. Each provider token gets a private `Context` key. `acquire` builds a singleton through `Layer.buildWithMemoMap` and commits the value in the session. A native Layer or a factory builds in a child scope that is registered on the application scope once it completes, so releases run in reverse completion order. `ensure` resolves what a factory reads on demand, with the same access and lifetime checks as a declared dependency. `finish` runs in a fixed order: allocate the plans, acquire the native Layers, check the Layer outputs that other plans depend on (`Missing Layer service`), install the logger Layers, acquire the remaining providers in plan order, enable operations when a request provider exists, and attach the session.

**Factories.** `runFactory` (packages/core/core/src/runtime/run-factory.ts) runs a generator in the caller's fiber and reads each value it yields before the generator continues. A `Context` key is resolved through the host; an Effect or a generator runs in the factory's context; a thenable is awaited. A generator suspended at a failing read is closed. Helper Effects see what the factory already read; a helper that reads an unacquired provider fails with a message that names it.

**Native Layers.** Native Layers acquire before ordinary providers, share the application memo map and own their resources through Effect scopes. The same Layer object shares one acquisition. Two Layer providers that export the same service fail with `Duplicate Layer service`, and a Layer cannot provide a fixed service. A native output is read with `yield* Key` from module code that can see the provider, from a `use` generator, or from a handler during dispatch. A dependency that names a Layer output is checked after native acquisition, before ordinary providers.

**Class services.** A class built by Efkit reads a direct dependency with `yield* serviceKey(Token)`:

1. **Compile time.** `@efkit/compiler` records the class's direct tokens as a fact and rewrites each covered call to `serviceKey(Token, this)`.
2. **Bootstrap.** When the class is planned, `createProviderPlan` adds those tokens to the provider's dependencies. The planner validates them in the owning module before readiness, orders their acquisition, and `construct` binds each value to the new instance once.
3. **Runtime.** For a singleton dependency, `yield*` returns the bound value without yielding or allocating. For a request or transient dependency, the binding yields the resolution Effect for the caller's fiber to run (`bindEffect` in packages/core/core/src/runtime/service-bindings.ts).

`serviceBindings` keys bindings by instance identity. Instances built by a factory, bound as a value or created with `new` are not bound. An unbound call returns the key that `serviceKeys` (packages/core/core/src/runtime/service-keys.ts) minted for the token. Nothing provides these keys through an Effect context: core resolves the token when a factory reads one, and a caller can supply the key with `Effect.provideService`. A cycle among class dependencies fails bootstrap with `Provider cycle`.

**Operations.** `OperationScope` is a fixed service. `EffectOperationScope.run(effect)` (packages/core/core/src/services/effect-operation-scope.ts) opens a scope and a cache for the effect through the `CurrentOperation` fiber reference; an effect already inside an operation runs as given. The scope is enabled when the application has a request provider; before that, `run` returns the effect unchanged. Inside one operation, concurrent first reads of a request provider share one acquisition, a failed acquisition is not cached, and the values release when the operation ends.

**Session.** `createRuntimeSession` (packages/core/core/src/services/effect-runtime-session.ts) holds the committed bindings and moves through the phases `bootstrap`, `declaring`, `committing`, `open` and `closed`. It builds each owner's Effect context from the visible native Layers, the module's settings view, its `ModuleContext` and logging. `RuntimeViews` caches what is derived from committed bindings: the tokens each owner can access, each owner's context, each container's resolved Effects and each owner's handler projection. Every registration and every close invalidates them. A value the caller already provided for a key the owner can read wins over the owner's.

**Dynamic registration.** `DIContainer` (packages/core/core/src/contracts/abstracts/di-container.ts) is a fixed service implemented by `EffectDIContainer` (packages/core/core/src/services/effect-di-container.ts). The session attaches the runtime when the application opens; before that, `register` and `resolve` fail with `DI container is not initialized`. The root module reads the base container and every other owner set gets its own container view with its owners. `register` and `resolve` return Effects. A dynamic provider is a singleton that follows the bootstrap validation, access, lifetime and disposal rules and is owned by the registering module: a read-only token, a duplicate token, a non-singleton lifetime and a closed runtime are rejected, and `replace` requires access to the previous owners and keeps them. A dynamic provider reads dependencies that are already committed. Close waits for registrations in flight. A committed value resolves through one cached success Effect per container; a scoped binding, the container, the settings and the module context are never memoized.

## Scoped execution

`LifecycleRunner` (packages/core/core/src/services/lifecycle-runner.ts) is the contract: `run` returns a Promise, `compile` prepares a reusable execution from a name and stages, and `runEffect` runs one definition in the caller's fiber. A runner that implements only `run` gets a Promise-backed `runEffect`. `EffectLifecycleRunner` (packages/core/core/src/services/effect-lifecycle-runner.ts) implements `run` with `Effect.runPromise` and `compile` with `compileLifecycle`.

`compileLifecycle` (packages/core/core/src/runtime/compile-lifecycle.ts) returns a function that takes a context factory. Each execution creates a fresh `LifecycleStore` through that factory and a fresh scope, runs the stages in order inside one suspended Effect, closes the scope with the exit, and returns `context.result`. A stage is a name, optional `captureResult` and its hooks. Each hook is invoked through `invoke(() => hook(context))`; with `captureResult`, the hook's resolved value becomes `context.result`. Compilation is lazy: the stage and hook Effects are built once, and a route compiles its execution on first dispatch and reuses it.

`prepareStage` (packages/core/core/src/runtime/prepare-stage.ts) gives each stage its `CurrentLifecycle` name and stage and annotates a failure's cause with them. When Debug logging or a tracer observes the stage, it also opens the span `efkit.lifecycle.stage`, sets a stack frame and writes Debug logs for the start and the outcome. A stage without hooks is skipped unless Debug logging or a non-native tracer observes it, which is checked per execution. `runLifecycle(name, stage, effect)` (packages/core/core/src/runtime/run-lifecycle.ts) runs one Effect as a single named stage.

`invoke` (packages/core/core/src/runtime/invoke.ts) normalizes a framework-invoked result inside the current fiber and scope. A value succeeds. A thenable is awaited with `call` (packages/core/core/src/runtime/call.ts), and a thenable that resolves to an Effect is evaluated. An Effect runs as it is. A sync or async generator is stepped: a yielded `Context` key is read from the fiber context, and a yielded Effect, Promise or generator runs in the same scope. A generator that has not completed is closed on exit, so its `finally` blocks run. `invoke(thunk, onSuccess)` maps the resolved value once.

`LifecycleStore` (packages/core/core/src/services/lifecycle-store.ts) is a typed map with `has`, `get` and `set`. `get` throws `Missing lifecycle-store value` for an absent key; a stored `undefined` is valid; stored objects are not cloned. Concurrent, nested, repeated and failed executions never share a store or a scope. Startup and shutdown have separate stores and share the application services.

Effect context is fiber-local. Code that leaves the fiber receives the context explicitly: adapters capture their Effect context when they start and provide it again in host callbacks, and
async application helpers receive the context or the store explicitly.

**Where the framework runs Effects.** Framework-invoked results are adapted in the caller's fiber; the framework starts a runner only at these boundaries:

- Promise APIs: `EventBus.dispatch`, `LifecycleRunner.run`, `EffectRuntimeResources.open`, the `close` method of `RuntimeServices`, and `retry` for Promise work (packages/resilience/retry/src/runtime/retry.ts) use `Effect.runPromise`.
- The synchronous log methods of `LoggingService` (`info`, `warn`, `error`, `debug`) write one log Effect with `Effect.runSync`.
- Host callbacks outside the Effect runtime: the gRPC adapter uses `Effect.runCallbackWith`; `HostCalls` (packages/rpc/rpc/src/services/host-calls.ts), the Kafka and Socket.IO adapters, the persistent task adapters (`dispatchToBackend`) and their failure reports use `Effect.runPromise` with the captured context.

The rule for module authors is in [AGENTS.md](../AGENTS.md#architecture-and-ownership).

## Events and middleware

`@efkit/event-bus` owns the standalone engine: `EventBus` (packages/core/event-bus/src/services/event-bus.ts), matching and ordering, lifecycle execution, middleware hooks, error routes, execution budgets, drain/close, and the shared decorators and event types. `createBus(lifecycle, options)` (packages/core/event-bus/src/events/create-bus.ts) builds a standalone bus from decorated handler, middleware and error-handler classes without `EventModule`, an application or a module graph; each bus owns the instances it creates. `createLifecycleRunner()` (packages/core/event-bus/src/services/create-lifecycle-runner.ts) supplies its runner. `@efkit/ui` exports `createEventBus(lifecycle, options)`, which delegates to `createBus`.

`EventModule` (packages/core/events/src/event.module.ts) is the one module every capability registers handlers through. In `onStartupInit` it reads the `events` settings and calls `configureEvents` (packages/core/events/src/events/configure-events.ts), which builds the bus plan:

- **Handlers and lifecycles.** `registeredHandlers` maps each handler to the module that registered it. `eventLifecycles` (packages/core/events/src/events/lifecycles.ts) resolves each handler's lifecycle: the one its registration names, else the fallback declared by a registration without `handlers`.
- **Error routes.** `errorRoutes` (packages/core/events/src/events/error-routes-plan.ts) collects each module's `errorHandlers` in array order.
- **Middleware scopes.** The app-wide `events.middleware` list belongs to `EventModule`; the `middleware` option of a registration belongs to its owner; `@UseMiddleware` attaches to one handler.
- **Route descriptors.** `routeDescriptors` (packages/core/events/src/events/route-descriptors.ts) selects, per handler, the middleware hooks of each stage. The scope order is in [Lifecycles](./lifecycles.md#middleware-scopes-and-order). Stage selections for the app-wide list and for each module are computed once per lifecycle and reused by every handler.

`EventModule` stages every class the plan needs with `module.useLayer`: its own app-wide middleware directly, everything else through the registration that declared it. It then stages the `EventBus` provider. In `onStartupStart` it logs the handler count. In `onShutdownStop` it stops the bus and in `onShutdownDrain` it drains it.

`buildEventBus` (packages/core/event-bus/src/events/build-event-bus.ts) binds each handler's `handle` and each stage hook to its service instance once. A hook wrapper is shared for the same instance, method and parameters; an attachment does not create a middleware instance per dispatch. `prepare-event-bus.ts` (packages/core/event-bus/src/events/prepare-event-bus.ts) exposes the same constructor as one parameterized seam for the builder.

`UseDispatcher` registers local handlers and schema validation with `EventModule`.
`DispatcherModule` collects those handler identities and the application metadata
snapshot, and indexes the handlers by the exact event name they declare;
`Dispatcher` uses the resulting plan to dispatch manually through `EventBus`, given
a handler class or a declared event name. Validation runs in the selected
lifecycle's `validate` stage. `UseDispatcher` takes a handler class marked `@Action(Message)`, which declares the
event named by the message class's tag and records the class as the schema, or a
`{ handler, schema }` pair. UI actions are `@Action` handlers, which `@efkit/ui-platform`
re-exports, and a compiled server function dispatches them manually (see [Manual dispatch](../apps/docs/src/content/docs/fundamentals/events.md#manual-dispatch)).

**Selection.** `@On(name)` records one declaration: a unique symbol key, a matcher and an order. A handler without a declaration is keyed by its class. Group selection checks priority tiers from highest to lowest. Within a tier, symbol identity and exact names are indexed lookups, and patterns use a compiled trie per namespace. [Event routing](./lifecycles.md#event) describes precedence and ambiguous matches.

**Dispatch.** `#runRoute` checks that the bus is open, builds the dispatch's CloudEvent, registers the dispatch as pending, creates the context, projects it for the owner, applies the deadline and, for a top-level dispatch, runs it as one operation. `context.event` is a `DispatchEvent` (packages/core/event-bus/src/events/dispatch-event.ts) with a new `id`, the clock's `time`, the routed identity as `subject` and a derived `type`; `correlationid` comes from the dispatch options, the received event or the parent context, and is the event's own `id` for the first event of a chain, so one chain shares one `correlationid`; `causationid` is the parent's `id` unless the options name one, `source` from the module's name (`events` when none; a received event keeps its own) and `context.module` from the options only. The dispatch `source` option is the transport and becomes the namespace of `type`. A received event keeps its own identity. A dispatch nested in a lifecycle inherits the parent context through its prototype and gets its own `event` and `parent`; a pattern match adds frozen `params`. `dispatch` returns a Promise, `dispatchEffect` runs in the caller's context, and `prepareContextDispatch` and `prepareMessageDispatch` return a prepared dispatch for transports.

**Boundary envelope.** Messaging and WebSocket events cross the boundary as [CloudEvents](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md) 1.0 envelopes. `CloudEventCodec` (packages/core/events/src/events/cloud-event-codec.ts) encodes and decodes them in the structured or the binary encoding, and each boundary decodes once, then dispatches with the internal names: the wire `type` `<prefix>.<namespace>.<event>` becomes the handler's `<namespace>:<event>`, `source`, `correlationid` and `causationid` populate the context's `event` (which keeps the received `id`, `type` and `time`), and `data` becomes `input`. The prefix is `com.` plus `app.name` (`com.efkit` when unset). The bus and its compiled dispatch path never see the envelope.

**Stop and drain.** After `stop`, a dispatch fails with `EventBus is shut down`. `drain` waits for pending dispatches and rejects with an `AggregateError` when one failed. A completion Promise is created only when a drain has to wait.

[lifecycles.md](./lifecycles.md) documents stages, middleware order, error handlers, execution budgets and each transport.

## UI dialogs and page services

`@efkit/ui` provides browser Layer services for dialog, auth, HTTP, WebSocket and SSE. Dialog
exposes a fixed `Context.Service` token with a static `DialogService.layer()`.
`createOidcClient`, `createHttpClient`, `createWsClient` and `createSseClient` register layer
definitions and return distinct tokens with `.layer`. Browser environment creation snapshots those
definitions and builds separate instances per environment; explicit browser services override
registered clients, and each environment disposes its own acquisitions.

- **Stores and resolution.** A feature's state lives in a store provided in the layer. The auth,
  WebSocket and SSE hooks resolve each store through its service token; HTTP keeps its store
  private with `Layer.provide`. Users resolve services with `useService(token)` or `yield* token`;
  `dialogOf(store)` binds the dialog facade for plain code. Runtime packages mirror the core
  entrypoints (`./dialog`, `./form`, `./store`, `./services`, `./oidc-client`, `./ws`, `./sse`),
  while their root barrels re-export non-optional features. `ReactBrowser.layer`,
  `RippleBrowser.layer` and `LitBrowser.layer` merge the application's `services`; the application
  provides `DialogService.layer()` there for dialogs, and `DialogHost` renders the first waiting
  dialog in a portal. The same synchronous resolution backs `useService` for any page service.
- **Forms.** `createForm(schema, options?)` returns a token that keeps one active `Form` while each
  instance takes its own `initialValues`. Field validation composes with Effect `Validation`, and
  `parse()` runs the schema through Standard Schema v1, yielding the decoded output or failing with
  `FormInvalid`. `useForm`, `useFormContext` and `useField` in the runtime packages subscribe
  components without a provider; `useEffectCallback` runs local Effect work in the page environment.
  The general `@efkit/ui` store modules also export `storageStore` and `StateStore` for Web Storage
  adapters.
- **OIDC.** `@efkit/ui/oidc-client` wraps `oidc-client-ts` in `createOidcClient(options?)`: it
  discovers metadata or validates supplied configuration, keeps only a token-free projected user in
  state, renews `accessToken()` on demand, validates callback URLs and `returnTo`, and is bridged by
  `useAuth(token)` in the runtime packages; root UI entrypoints do not load auth.
- **HTTP.** `@efkit/ui/http` exposes `createHttpClient`; its `HttpService` layer runs typed and raw
  requests through Effect `HttpClient`/`FetchHttpClient` and a per-client hidden EventBus lifecycle
  (`auth`, `envelope`, `handle`, `response`, `result`) with generic header providers, parser and
  status ownership, and client-owned transport cleanup.
- **WebSocket.** `@efkit/ui/ws` exposes `createWsClient`; each layer provides a `WsClient` that owns
  one Effect `Socket` connection to a `@efkit/messaging-ws` endpoint. It speaks CloudEvents JSON
  frames, reconnects with a fresh socket and resubscribed exact event names, maintains its own
  `WsState`, emits local `connected` and `disconnected` events, uses
  `{ efkit: "ws", action: "ping" | "pong" }` heartbeat control frames and emits incoming events
  through its channel. Runtime `useWs` follows state and controls, `createChannelHook(token.channel)`
  subscribes to events, and `useWsEvent` is a shorthand; hooks run sync, async, generator or Effect
  handlers in the page environment. `@efkit/messaging-ws` keeps each connection's subscription
  patterns in a shared hub, answers control ping frames with pong, and `WsAdapter.publish` fans a
  CloudEvent out to matching connections, adding matched pattern parameters to the event payload.
- **SSE.** `@efkit/ui/sse` exposes `createSseClient`, scoping a native `EventSource` per client and
  emitting named events through its channel; `useSse` follows status and controls,
  `createChannelHook(token.channel)` subscribes to events, and `useSseEvent` is a shorthand.

## Capability pattern

A capability is one package with the same four parts:

1. **Declarations.** Decorators built on `On`, `SetMetadata` or `createDecorator` (packages/core/core/src/decorators/create-decorator.ts) write metadata at import time. `createDecorator` takes a definition with a `name`, an `input` order (`statics-first` or `options-first`), optional `defaults` and `check`, and `decorate`, which receives the options as a `Lazy` and returns decorators. `check` runs at decoration for a value and at bootstrap for a generator.
2. **A lifecycle constant** that names the stages, such as `HttpRequestLifecycle`.
3. **A module** with `deps: [EventModule]`. Its init hook reads `module.uses`, builds a plan and stages the classes the plan needs. Its start hook starts serving work through `BackgroundWork`, gated on `ApplicationReadiness.ready`. Work that must wait for every module to be ready starts in `onApplicationExecute` instead.
4. **Registration handoff.** A capability cannot read its importer's providers. `module.useLayer(class, registration)` builds a class in the registration owner's scope and hands the built instance to the capability.

| Capability | Decorator                                                             | Lifecycle                                    | Starts work in                                               |
| ---------- | --------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------ |
| HTTP       | `UseHttp`                                                             | `HttpRequestLifecycle`                       | `HttpModule.onStartupStart`                                  |
| RPC        | `UseRpc`; `UseGrpc`, `UseTrpc`, `UseJsonRpc` and `UseGraphql` call it | `RpcLifecycle`                               | `RpcModule.onStartupStart`                                   |
| CLI        | `UseCli`                                                              | `CliInvocationLifecycle`, `CommandLifecycle` | `CliModule.onApplicationExecute`                             |
| Messaging  | `UseMessaging`; `UseWS` calls it                                      | `MessageLifecycle`                           | `MessagingModule.onStartupStart`                             |
| Tasks      | `UseTasks`                                                            | `TaskLifecycle`                              | `TaskModule.onStartupStart`                                  |
| Client     | `UseClient`                                                           | `ClientLifecycle`                            | None: `middleware` is optional and registers no serving work |

**Adapters.** A module that drives an external client takes an `adapter` token in its options (`Adapter`, packages/core/core/src/types/adapter.ts). A transport's shorthand returns an `AdapterDefinition`: a token and its provider. In its init hook the module calls `resolveAdapter(module, use)` (packages/core/core/src/providers/resolve-adapter.ts), which stages a provider that reads the adapter in the using module's scope and returns a fresh token the module reads with `module.get`. A use without an adapter throws `must select an adapter for <module>`. The steps for writing a capability are in [module-authoring.md](./module-authoring.md).

## Alias names

Each row is one binding exported under a second name. An alias resolves to the same value or type as its source binding.

| Alias                     | Source binding                                                      | Kind                                                    | Entrypoints                                                   |
| ------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------- |
| `SettingsService`         | `ConfigService`                                                     | class                                                   | `@efkit/core`, `@efkit/core/runtime`                          |
| `createModuleCoordinator` | `createModuleRuntime`                                               | function                                                | `@efkit/core`, `@efkit/core/runtime`                          |
| `ModuleInfo`              | `ModuleContext` (packages/core/core/src/services/module-context.ts) | class                                                   | `@efkit/core`, `@efkit/core/runtime`                          |
| `ModuleCoordinator`       | `ModuleRuntime`                                                     | type alias                                              | `@efkit/core`, `@efkit/core/contracts`, `@efkit/core/runtime` |
| `LifecycleState`          | `LifecycleStore`                                                    | type in `@efkit/core`, class in `@efkit/core/contracts` | `@efkit/core`, `@efkit/core/contracts`                        |
| `EventDispatcher`         | `EventBus`                                                          | class                                                   | `@efkit/events`                                               |
| `EventStore`              | `LifecycleStore`                                                    | type                                                    | `@efkit/events`                                               |
| `DispatchState`           | `LifecycleState`                                                    | type                                                    | `@efkit/events`                                               |
| `RequestLifecycle`        | `HttpRequestLifecycle`                                              | constant                                                | `@efkit/http`                                                 |
| `Model`                   | `Class` from `effect/Schema`                                        | function                                                | `@efkit/schema`                                               |
| `decode`                  | `decodeUnknownEffect` from `effect/Schema`                          | function                                                | `@efkit/schema`                                               |
| `featureKey`              | `serviceKey` (packages/core/core/src/runtime/service-key.ts)        | function                                                | `@efkit/feature`                                              |

`ModuleCoordinator` is declared as a type alias of `ModuleRuntime`. `ModuleContext` is exported from `@efkit/core` and `@efkit/core/contracts` as a type only: the interface a hook receives. The class, whose `key` is its Effect key, is exported as `ModuleInfo`. `ApplicationHookContext` is not an alias: it extends `ApplicationContext` (packages/core/core/src/types/core.ts:190). `LifecycleState` is a type in `@efkit/core` and the class itself in `@efkit/core/contracts`.

## Design invariants

- Effect owns scopes, interruption and cleanup.
- Module code cannot change settings: `moduleLayer` and `LoggerModule` reject an `applicationConfig` option, and a native Layer cannot provide a fixed service.
- An application captures declarations once. Decorator calls after preparation do not change `graph.metadata`, and staged declarations are committed once.
- A token has one binding per application.
- A class fact is immutable and defined once per class.
- Managed keys do not cross module boundaries. The session projects each handler's context to the services its owner can read and removes the others.
- What is cached is derived from committed bindings and rebuilt after every registration. A scoped binding is never memoized.
- Cleanup completes before a failure is reported: a dispatch closes its scope before its error handlers run, and shutdown collects failures until `closed`.
- An error handler cannot replace the original failure. A failed error handler keeps both causes.
- Hook work decides the application's lifetime. Nothing else keeps an application alive.

The rules for contributors, including the file, export and boundary rules, are in [AGENTS.md](../AGENTS.md#source-rules) and the [package guidelines](../packages/AGENTS.md). The scoped files under [Scoped guidance](../AGENTS.md#scoped-guidance) state each package's invariants as rules.
