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

- Modules are ordinary classes; `@Module` declares requirements, not module identity.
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
  Tokens are classes/abstract classes/typed symbols; malformed token/class types
  use `TypeError`.
- Host reads are application-wide; injected dependencies, hook lookups and
  container views enforce owning-module permissions.
- Dynamic registrations follow the same ownership/validation rules. Dependencies
  must be committed, failures must roll back, retries must work, and shutdown
  waits for in-flight acquisitions.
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
- `SetMetadata` and `GetMetadata` use core's registry. `GetMetadata` callbacks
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
- Traces must not expose results or original errors. Preserve original failures
  for callers while emitting generic span failures.
