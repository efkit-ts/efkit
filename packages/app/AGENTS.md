# Application guidelines

Inherit [package guidelines](../AGENTS.md) and
[repository guidelines](../../AGENTS.md).

## Application contract

- createApplication(@Module class, config/options) returns a complete runnable
  Effect. It owns scope, startup, capability execution and cleanup internally.
- No outer Effect.gen/scoped or manual app.get/provide is required for bootstrap.
  Modules declare imports/providers/handlers; never make a module an application
  by invoking business logic from hooks or adding a mandatory run method.
- A module may define `onApplicationExecute`. The app runs it once per module,
  in module order, after readiness, under the `application` lifecycle's
  `execute` stage. Its completion/interruption determines application lifetime.
  No default server, process-exit policy or keepAlive switch.
- createModuleApplication is explicit advanced scoped acquisition. Promise host
  adapters remain in @efkit/app/host. createProgram composes direct Effect code.
- Core owns module definitions, DI, metadata and generic resource/lifecycle
  mechanisms. Capabilities never depend on app.

## Settings and services

- Bootstrap alone supplies immutable settings. No schemas, validators,
  configuration mutation APIs, module defaults or automatic option promotion.
- Local module options remain separate. A module reads host settings and the
  one value its `@Module` identity owns; visibility changes neither.
- Built-in service bindings cannot be replaced. LoggingService provides the
  controlled logging-provider swap API.
- Default logging uses Effect. Plain logging methods are public API boundary
  adapters, not another lifecycle or dependency engine.

## Lifecycle preservation

- Snapshot definitions without acquiring resources; every execution isolates
  runtime state. Root module options appear only in the root hook config.
- Startup phases are configure/init/start/ready. Acquire only preflighted
  bootstrap dependencies before init, and validate the combined provider plan
  before ordinary acquisition, not caller configuration schemas.
- Shutdown phases are stop/drain/dispose/closed. Reverse stop/drain order and
  release dependents before dependencies. Attempt every hook/finalizer, preserve
  one failure and aggregate multiple failures. Roll back partial startup.
- Preserve cancellation, separate startup/shutdown stores, metadata snapshots
  and module visibility. Application resources outlive temporary hook scopes.
- Hooks and disposal support direct, Promise, Effect and sync/async
  generator results. Keep normalization in core's `invoke`; a `use` provider that
  returns an Effect or generator binds it as a value.
  Native execution remains in the caller fiber; no runners inside lifecycle work.
- Advanced get/provide require running state. Promise adapters share concurrent
  starts and shutdown results; stopped applications cannot restart.
