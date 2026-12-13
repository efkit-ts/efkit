# Core mechanism guidelines

Inherit [package guidelines](../../AGENTS.md) and
[repository guidelines](../../../AGENTS.md).

## Ownership

- Own module composition, DI, metadata, resource scopes and isolated lifecycles.
  Keep transports outside core.
- Keep `ApplicationContext`, module-facing decorator helpers and contracts here.
  Generic token/decorator utilities belong in utils.

## Modules and visibility

- Native modules compose real `Context.Service` keys and Layers. `moduleLayer`
  must retain Layer outputs, inferred errors/requirements and shared memoization.
- `UseLayer` normalizes provider declarations and native Effect Layers.
  Native service outputs obey module visibility,
  acquire before ordinary providers and share the application memo map.
- Prefer SettingsService, ModuleInfo, ApplicationHookContext, LifecycleState and
  ModuleCoordinator in new public examples; legacy names retain their identities.
- Native lifecycle stages are Effects, with `CurrentLifecycle` supplied per
  stage. `runLifecycle` must preserve original typed errors and full Causes.
- A native module is ready before dependent Layers acquire. Startup stages share
  a temporary Scope; long-lived resources belong to service Layers. Attempt both
  stop/drain finalizers before releasing resources, preserving all defects.
- Keep native logs on Effect's logger, annotated without raw results/errors.
- App settings come from bootstrap: the application options, or the settings a
  root `@UseConfig` merges over them before the snapshot is fixed. ConfigService
  exposes immutable snapshots and ordinary synchronous reads, with no writes,
  schemas or validators of its own.
- `@UseConfig` declares `ConfigModule`, which has no hooks. Bootstrap resolves it
  in a throwaway acquisition before `ConfigService` exists, with singleton
  providers only. Any adapter, schema or `use` failure fails startup.
- Module config views are owner-scoped. Preserve separate repeated import options
  and reject ambiguous shared-owner config reads.
- Class application-layer factories resolve visible declared dependencies before
  installation; unrelated providers must acquire afterward. Installed context
  must reach hooks/finalizers without replacing their lifecycle scope/span.
- Require @Module on every root/imported module. @Module visibility global grants
  application-wide visibility; it never merges options. @Module namespace and name
  give the identity that keys a module's application settings, and only an `efkit`
  namespace yields an unqualified key. A module reads only its own key.
- @Module rootOnly admits only the application root as an importer. Reject any
  other importer in the module graph before init, naming both modules.
- @Module unique admits one non-shared use per importer, whatever its options.
  Reject a second sibling use in the module graph before init; shared uses and
  uses under different importers are exempt. Mark a module unique only when
  its decorators never compose it twice under one importer.
- Preserve repeated registrations, compose a class once, and pass all options.
  ModuleContext exposes imports per owner/application for optional duplicate checks.
- Modules declare imports/providers/handlers. Optional hooks manage resources,
  not business work. A capability may define `onApplicationExecute` to dispatch
  its handlers after readiness and define its work's lifetime.
- Static `configure` takes `LazyOptions` and returns an import descriptor. A value
  is used as it is; a generator runs once per registration in the importer's scope
  before init and must return synchronously.
- Invoke each module hook once with its ordered registrations. Queue provider
  declarations during init and reject incompatible configurations explicitly.
- Direct imports expose a module and its providers only to the importer, not
  transitively, to siblings, or back to an importer, including its direct parent.
  A class named in a module's registration options is built in that module's
  scope and handed to the capability with `context.useLayer(Class, registration)`;
  the registration must be one of the caller's own `config.registrations`.
- Shared imports propagate to descendants only when visible along every parent
  path. Direct and global visibility remain independent; application-wide
  visibility comes only from a module's own `@Module({ visibility: "global" })`,
  whichever module imports it.
- Requirements must name accessible registered modules; they do not import them.
  Preserve lazy `deps: () => [...]` and dependency-first order.

## DI and resources

- Use one Effect-backed binding store. Singletons are eager and the default;
  request and transient providers commit a scoped binding that resolves per
  operation or per read and never enters an Effect context.
  Do not introduce per-module token overrides or a parallel resolver backend.
- A class's compiled `serviceKey` facts are provider dependencies: `createProviderPlan`
  reads them from the class and its bases, appends them after method-decorator
  tokens, and binds each value to the new instance at construction.
  Instances from `use` generators, values or plain `new` are not bound; their calls
  read the Effect context.
- Class bindings construct with zero arguments. Use a `use` generator when
  construction requires dependencies.
- Validate bootstrap dependencies before acquiring them and validate the
  combined plan before ordinary acquisition.
  Tokens are classes/abstract classes/typed symbols/Effect keys; malformed token/class types
  use `TypeError`.
- Host reads are application-wide; injected dependencies, hook lookups and
  container views enforce owning-module permissions.
- Dynamic registrations follow the same ownership/validation rules. Dependencies
  must be committed, failures must roll back, retries must work, and shutdown
  waits for in-flight acquisitions.
- All built-in app-service bindings are fixed, including ConfigService, logging,
  ModuleContext, DIContainer, lifecycle and metadata. Reject static and dynamic
  replacement, including Effect key aliases. LoggingService alone exposes a
  provider-swap operation; decorators must reuse it, not replace the DI binding.
- Containers cannot execute resolution/registration before DI commit; use
  module start or later hooks. Registration does not reconfigure modules/events.
- A `use` generator runs in the provider's resource scope; its result is never
  reinterpreted, so an Effect or a generator function returned from it binds as a
  value. Preserve functions and undefined value bindings.
- Explicit disposal wins; externally owned values are not disposed. Preserve
  reverse dependency cleanup, interruption behavior and failure aggregation.

## Metadata and lifecycle isolation

- Store metadata on class/method definitions, not resolved service instances.
- Preserve standard/manual decorator equivalence, prototype lookup and rejection
  of fields/accessors/missing methods. Do not invoke property getters for target resolution.
- `SetMetadata` and `GetMetadata` use core's class-local declaration storage.
  Application registries read revision snapshots without enrolling imported
  classes globally. `GetMetadata` callbacks
  are synchronous and receive undefined when a definition is absent.
- Preserve left-to-right decorator replacement forwarding and original errors.
- `set` rejects duplicates; `add` preserves append/prepend order. Returned
  repeatable arrays are frozen. Forks/snapshots remain isolated through copy-on-write.
- Payloads/resource values retain identity and are not deep-cloned.
- Every lifecycle execution gets a fresh context/store and Effect scope.
  Concurrent, nested, repeated and failed executions must not reuse stores.
- Presence and undefined values are distinct. Singleton fields are not event-local state.
- Native execution stays in the caller fiber/context. Promise continuations need
  explicit context/store arguments; do not add AsyncLocalStorage or a global fallback.
- Normalize framework-invoked value, Promise, Effect and sync/async generator
  results through `invoke`. Close suspended generators on failure/interruption,
  preserve both execution and cleanup failures, and retain synchronous execution
  where possible. Do not reinterpret generator or Effect values a provider returns.
- Traces must not expose results or original errors. Preserve original failures
  for callers while emitting generic span failures.
