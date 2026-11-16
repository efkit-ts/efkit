# Core mechanism guidelines

Inherit [package guidelines](../AGENTS.md) and
[repository guidelines](../../AGENTS.md).

## Ownership

- Own module composition, DI, metadata, resource scopes and isolated lifecycles.
  Keep process exit, transports, servers and application state policy outside core.
- Capabilities use core storage and lifecycle mechanisms, not independent stores.
- Keep `ApplicationContext`, module-facing decorator helpers and contracts here.
  Generic token/decorator utilities belong in utils.

## Modules and visibility

- Native modules compose real `Context.Service` keys and Layers. `moduleLayer`
  must retain Layer outputs, inferred errors/requirements and shared memoization.
- `UseLayer` normalizes provider declarations and native Effect Layers. Retain
  `UseProvider` compatibility. Native service outputs obey module visibility,
  acquire before ordinary providers and share the application memo map.
- Prefer SettingsService, ModuleInfo, ApplicationHookContext, LifecycleState and
  ModuleCoordinator in new public examples; legacy names retain their identities.
- Native lifecycle stages are Effects, with `CurrentLifecycle` supplied per
  stage. `runLifecycle` must preserve original typed errors and full Causes.
- A native module is ready before dependent Layers acquire. Startup stages share
  a temporary Scope; long-lived resources belong to service Layers. Attempt both
  stop/drain finalizers before releasing resources, preserving all defects.
- Keep native logs on Effect's logger, annotated without raw results/errors.
- App settings come only from bootstrap. ConfigService exposes immutable
  snapshots and ordinary synchronous reads, with no writes, schemas or validators.
- Module config views are owner-scoped. Preserve separate repeated import options
  and reject ambiguous shared-owner config reads.
- Class application-layer factories resolve visible declared dependencies before
  installation; unrelated providers must acquire afterward. Installed context
  must reach hooks/finalizers without replacing their lifecycle scope/span.
- Require @Module on every root/imported module. @Module scope global grants
  application-wide visibility and a caller-app-config view; it never merges options.
- Preserve repeated registrations, compose a class once, and pass all options.
  ModuleContext exposes imports per owner/application for optional duplicate checks.
- Modules declare imports/providers/handlers. Optional hooks manage resources,
  not business work. Capabilities may contribute application executions that
  dispatch their handlers after startup and define their work's lifetime.
- Static `configure` contributes definitions and must not acquire resources.
- Compose each module once and supply all its import options together. Reject
  incompatible configurations explicitly.
- Direct imports expose a module and its providers only to the importer, not
  transitively or to siblings.
- Shared imports propagate to descendants only when visible along every parent
  path. Direct and global visibility remain independent; globals require root imports.
- Requirements must name accessible registered modules; they do not import them.
  Preserve lazy `deps: () => [...]` and dependency-first order.

## DI and resources

- Use one Effect-backed binding store with eager application singletons.
  Do not introduce per-module token overrides or a parallel resolver backend.
- Validate missing/duplicate tokens, cycles and ownership before acquisition.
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
- Containers cannot execute resolution/registration during static acquisition;
  use module init or later hooks. Registration does not reconfigure modules/events.
- `useEffect` executes in the application resource scope; `useFactory` may return
  an Effect as a value. Preserve functions and undefined value bindings.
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
  where possible. Do not reinterpret generator/Effect values from `useFactory`.
- Traces must not expose results or original errors. Preserve original failures
  for callers while emitting generic span failures.
