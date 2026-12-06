# Architecture

Efkit is a toolkit for building Effect applications. Developers write modules, decorators, and ordinary TypeScript services. Efkit turns those declarations into Effect Layers, scoped acquisition, and a runnable Effect program. Core never starts a server and never owns process exit.

This page explains the design. Read it before the package reference. The README has the API-level behavior. The AGENTS.md files have the rules.

## Effect owns the runtime

Decorators record declarations at import time. They are application setup, not the execution engine. At runtime the application is an Effect program. Effect owns dependency acquisition, scopes, fibers, interruption, and cleanup.

Cached synchronous reads and Promise adapters are boundary adapters. The runner stays at the host boundary.

## Package layers

The workspace has four dependency bands.

| Band         | Packages                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Role                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Foundations  | @efkit/utils, @efkit/core                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | tokens, decorators, modules, DI, metadata, lifecycle |
| Host         | @efkit/app                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | application creation, startup, shutdown              |
| Capabilities | @efkit/events, @efkit/http, @efkit/file-storage, @efkit/health, @efkit/http-uws, @efkit/messaging-ws, @efkit/rpc, @efkit/rpc-grpc, @efkit/rpc-trpc, @efkit/graphql, @efkit/graphql-yoga, @efkit/graphql-apollo, @efkit/cli, @efkit/schema, @efkit/retry, @efkit/rate-limit, @efkit/cache, @efkit/cache-redis, @efkit/mikro-orm, @efkit/typeorm, @efkit/drizzle, @efkit/messaging, @efkit/messaging-kafka, @efkit/messaging-socketio, @efkit/client, @efkit/client-fetch, @efkit/client-grpc, @efkit/client-kafka, @efkit/tasks, @efkit/tasks-bullmq, @efkit/tasks-agenda, @efkit/logger, @efkit/logger-pino, @efkit/logger-consola | dispatch, transport and database integration         |
| Tooling      | @efkit/compiler, @efkit/oxlint-plugin, @efkit/config, @efkit/schema-cli                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | build, lint, shared profiles, schema generation      |

The dependency rules are:

- core depends on utils.
- Capability packages depend on core and on other capabilities. They never depend on app.
- app depends on core only. Applications compose it with the capabilities they select.
- config is development-only. It stays outside the runtime dependency graph.

The README lists one responsibility per package.

## The declaration to execution pipeline

Six steps turn a decorated module into dispatched work.

1. Decorators attach metadata. `@Module`, `@UseModule`, `@UseLayer`, `@On`, `@Middleware`, and capability decorators call metadata helpers from `@efkit/core`. They store declarations on class and method definitions. Importing a class does not register it globally.
2. The compiler emits class facts. `@efkit/compiler` runs through tsrs. It analyzes `serviceKey` calls before transforms erase types. It writes immutable class-local service-dependency facts with lazy token references and rewrites each covered `serviceKey(Token)` call to pass its receiver. The facts import no runtime helper.
3. Bootstrap prepares defaults and validates the graph. It acquires only configuration and named-init dependencies, then resolves each import factory in its owner's scope.
4. Init hooks receive all module registrations and queue declarations. Core validates the combined provider plan, then acquires remaining resources in the same scope and memo map.
5. Lifecycle hooks run once per module in order. Startup is configure, moduleInit, moduleStart, moduleReady. Shutdown is moduleStop, moduleDrain, moduleDispose, closed.
6. Capabilities dispatch work. After readiness, each module that defines `onApplicationExecute` runs it once, in module order. The CLI capability dispatches its commands through the EventBus there. Hook work determines application lifetime.

## Declarations and metadata

Metadata keys are Symbols. `set` rejects duplicate definitions. `add` records repeatable declarations in order. `snapshot` returns a read-only view captured at application creation. Later decorator calls do not change an earlier snapshot.

Metadata lives on class and method definitions, never on resolved service instances. Core's `DeclarationMetadata` reads class-local declarations through a revision snapshot. The composition graph uses its own snapshot, so later registry changes do not reconfigure modules, providers, middleware, or events.

The key files are:

- `packages/core/src/metadata/declarations.ts` implements the class-local declaration store; `packages/core/src/metadata/metadata.ts` exports its shared `metadata` instance.
- `packages/core/src/services/metadata-registry.ts` is the `MetadataRegistry` base class with per-application reads, writes and snapshots.
- `packages/core/src/decorators/set-metadata.ts` and `packages/core/src/decorators/get-metadata.ts` are the decorator helpers.
- `packages/utils/src/lib/apply-decorators.ts` applies decorators left to right.
- `packages/utils/src/lib/create-token.ts` creates typed Symbol tokens.

## Compile-time wiring

`@efkit/compiler` is a tsdown and Rolldown plugin. `packages/compiler/src/compiler/efkit-compiler.ts` wraps the analysis. `packages/compiler/src/compiler/tsrs-analyzer.ts` reads project class declarations. `packages/compiler/src/compiler/injection-plugin.ts` and `packages/compiler/src/compiler/injection-edits.ts` generate wiring.

The compiler recognizes the canonical `serviceKey` export of `@efkit/core` by symbol, through import aliases, local re-exports and namespace imports. For each class it records the direct tokens read in instance-method bodies and rewrites those calls to pass their receiver: `this` in the method body and arrow functions, or a receiver hoisted to the top of the method body inside nested functions. Static methods, constructors, accessors, field and parameter initializers, class expressions and module-level functions are not rewritten, nor are a provider literal's `use` factory and a generator argument typed `LazyGenerator` or `LazyOptions`. A token must be a module-level class or symbol token of the file or an import binding; anything else becomes a deferred diagnostic in the class fact.

Published packages ship no generated wiring: their sources read `serviceKey` only inside generators and hooks, and the workspace build lowers decorators with `tsrsTransform()`. Consumers do not analyze `node_modules`.

## Application lifetime

`packages/app/src/bootstrap/create-application.ts` returns the complete Effect program. `packages/app/src/bootstrap/create-module-application.ts` is the advanced scoped acquisition API. `packages/app/src/bootstrap/application-layer.ts` returns a Layer. `packages/app/src/bootstrap/create-program.ts` composes direct Effect code. Promise adapters live in `packages/app/src/host.ts`.

Startup runs configure, moduleInit, moduleStart, moduleReady. Shutdown runs moduleStop, moduleDrain, moduleDispose, closed. Dependencies initialize first. Stop and drain run in reverse module order. Cleanup attempts all hooks and finalizers and preserves startup and cleanup failures. Effect owns resource lifetime and interruption.

The lifecycle runner is `EffectLifecycleRunner` in `packages/core/src/services/effect-lifecycle-runner.ts`. `packages/core/src/runtime/compile-lifecycle.ts` compiles a reusable execution from stage names, and `packages/core/src/runtime/run-lifecycle.ts` runs one Effect as a single named stage. Every execution gets a fresh Effect scope and a typed store. Bound functions receive the invocation context directly.

## Dependency injection

`UseLayer` accepts a provider (`{ token, use }`, where `use` is a value, a class or a generator) or a native Layer. `packages/core/src/decorators/use-layer.ts` normalizes them. `packages/core/src/services/effect-di-container.ts` is the `DIContainer` the runtime attaches; `packages/core/src/services/effect-runtime-session.ts` holds and resolves the bindings.

Singleton providers are the default and acquire eagerly; transient providers
build a value on every read. Tokens are classes, abstract classes, typed Symbols, or Effect Context.Service keys. Bootstrap dependencies are checked before their acquisition; class dependencies are checked before ordinary acquisition. A generator's dependencies are discovered while it runs: `packages/core/src/runtime/run-factory.ts` drives the generator, and the acquisition (`createAcquisition` in `packages/core/src/services/effect-runtime-resources.ts`) acquires each provider it reads on demand with the same access and cycle checks. `packages/core/src/providers/plan-providers.ts` plans the bindings. `packages/core/src/providers/validate-layer-binding.ts` validates the native Layer bindings.

A class built by Efkit may read its direct dependencies with `yield* serviceKey(Token)`. Class providers construct with zero arguments; a `use` generator reads its dependencies with `yield* serviceKey(Token)` or `yield* Key` and constructs classes that require arguments. `createProviderPlan` appends the class's `serviceKey` tokens after method-decorator tokens, deduplicating shared dependencies. It binds each resolved value to the new instance in a core-private store keyed by instance identity. `serviceKey(Token, receiver)` is the compiler-emitted form: for a bound instance it returns a reusable iterable whose `yield*` completes synchronously; otherwise it returns the unbound key, which reads the Effect context. Instances from factories, values or plain `new` are not bound.

`DIContainer` is a fixed app service. Init uses `module.useLayer` to queue providers; dynamic registration and resolution are available after commit. Dynamic providers follow the same validation, singleton, and disposal rules. `packages/core/src/contracts/abstracts/di-container.ts` declares the contract.

## Lifecycle isolation

Every execution gets a fresh scope and store. `LifecycleRunner` is the contract. `packages/core/src/services/lifecycle-runner.ts` declares it. `packages/core/src/services/lifecycle-store.ts` is the typed store. `packages/core/src/services/effect-lifecycle-runner.ts` is the Effect implementation.

`invoke` in `packages/core/src/runtime/invoke.ts` normalizes framework-invoked results. Hooks and handlers may return values, Promises, Effects, sync generators, or async generators. The framework adapts the result within the current Effect fiber and scope.

Effect Context is fiber-local. Promise continuations receive the context or store explicitly.

## Events and middleware

`packages/events/src/services/event-bus.ts` owns dispatch. When request providers are registered, each top-level dispatch runs as one DI operation and nested dispatches share it. `@On` declares a name or pattern, and `EventModule` registers handlers. Named dispatch selects one handler at the highest matching `priority`. At equal priority, exact names beat patterns and more specific patterns win. A missing or ambiguous match fails dispatch. A route runs in the Effect context of the module that owns it: `ModuleEffectContext` (core) adds the Effect-key providers and native Layer services the owner can see and removes the managed keys it cannot; owners that see none dispatch without projection.

An event lifecycle has `before` and `after` stages. The runner executes before, handle, after. A failure stops the sequence. Middleware attaches with `@UseMiddleware` and selects stages with `@OnStage`. Scope order for before is app-wide, module, handler. For after it is handler, module, app-wide.

Capabilities build on this one execution engine. HTTP, gRPC, CLI, WebSocket, messaging, and tasks all declare lifecycle constants and register handlers through `EventModule`. Wire decoding and reply encoding are transport boundaries, not lifecycle stages.

`packages/events/src/event.module.ts` registers handlers. `packages/events/src/events/configure-events.ts` builds the bus plan. `packages/events/src/events/prepare-event-bus.ts` is the parameterized seam for isolated tests. `packages/events/src/events/message-lifecycle.ts` is the generic message lifecycle.

The per-transport stage tables are in [request-lifecycles](./request-lifecycles.md).

## Capability pattern

Each capability package owns its metadata category and its interpretation. It declares decorators that write metadata and a module that reads it during init. It registers handlers through `EventModule` and, when it needs to run work after readiness, defines `onApplicationExecute`. An init hook reads its own `module.uses` and builds each class a registration names in that registration owner's scope with `module.useLayer(Class, registration)`. A capability never resolves an importer's services itself.

A capability never owns process exit and never starts a default server. The application host chooses the transport and composes the capability module.

## Vocabulary

New examples prefer the alias names. Both names resolve to the same binding.

| Source binding      | Alias                   |
| ------------------- | ----------------------- |
| ConfigService       | SettingsService         |
| LifecycleStore      | LifecycleState          |
| EventBus            | EventDispatcher         |
| LifecycleStore      | EventStore              |
| LifecycleState      | DispatchState           |
| createModuleRuntime | createModuleCoordinator |

## Invariants

- One value export per implementation file.
- Cross-package imports use declared public exports only.
- Boundaries apply to type-only imports, re-exports, aliases, and dynamic imports.
- Core never owns process exit, a server, or an exit policy.
- Effect owns scopes, interruption, and cleanup.
- Application settings are immutable snapshots supplied only by bootstrap.
- Metadata snapshots do not change after application creation.
- Each event resolves to at most one handler per dispatch.
- The same handler cannot belong to different modules.
